// The model treats both ends of the guide as image prompts.
import { CanvasSink } from '../vendor/mediabunny.min.mjs';
import { editKind, destination, moveOffset, unpackBox } from './repair-packet.js';
import { trackSubject, lostSubject } from './repair-tracking.js';

function difference(a, b) {
  let sum = 0, changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    const distance = (Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2])) / 3;
    sum += distance;
    if (distance > 24) changed++;
  }
  return changed > a.length / 4 * 0.35 ? sum * 4 / a.length : 0;
}

// Detect isolated, widespread discontinuities. Test the neighboring pictures
// across the gap as well, so a one-frame flash doesn't count as a new shot.
export function removalRange(samples, at) {
  const jumps = samples.map((s,i) => i ? difference(samples[i-1].pixels,s.pixels) : 0);
  let first = 0, end = samples.length;
  for (let i = 1; i < samples.length; i++) {
    if (jumps[i] < 30) continue;
    const left = Math.max(0,i-3), right = Math.min(samples.length-1,i+2);
    const local = jumps.slice(left+1,right+1).sort((a,b) => a-b);
    const typical = local[Math.floor((local.length - 1) / 2)];
    if (jumps[i] < typical * 2.5 || difference(samples[left].pixels,samples[right].pixels) < 24) continue;
    if (i <= at) first = i;
    else { end = i; break; }
  }
  return [first,end];
}

const tooLong = () => Object.assign(new Error('repair_duration'), { code:'repair_duration' });

// Scan from the mark in small windows. Decode thumbnails only as far as
// necessary to find both cuts. A flash cannot create a one-picture shot.
async function scanShot(track, begin, end, time, signal) {
  const sink = new CanvasSink(track,{width:48,height:36,fit:'fill',poolSize:2});
  async function read(a,b) {
    const list = [];
    for await (const frame of sink.canvases(a,b)) {
      signal?.throwIfAborted();
      if (frame.timestamp < a || frame.timestamp >= b) continue;
      const pixels = frame.canvas.getContext('2d').getImageData(0,0,48,36).data;
      list.push({ time:frame.timestamp, pixels });
      if (list.length>2200) throw tooLong();
    }
    return list;
  }
  let a = Math.max(begin,time-2.3), b = Math.min(end,time+2.3);
  let list = await read(a,b);
  for (;;) {
    signal?.throwIfAborted();
    const mark = list.findLastIndex(f=>f.time<=time+1e-6);
    if (mark<0) throw lostSubject();
    const [lo,hi] = removalRange(list,mark);
    // The pinned RIFE worker returns at most 66 x 8 distinct source ticks.
    // Decline before a job is created instead of slicing or charging twice.
    if (hi-lo>528) throw tooLong();
    const left = lo===0 && a>begin, right = hi===list.length && b<end;
    if (!left && !right) {
      return { pts:list.slice(lo,hi).map(s=>s.time), stop:list[hi]?.time ?? end, mark:mark-lo };
    }
    const span = Math.min(8,b-a);
    if (left) {
      const next = Math.max(begin,a-span);
      list = (await read(next,a)).concat(list);
      a = next;
    }
    if (right) {
      const next = Math.min(end,b+span);
      list.push(...await read(b,next));
      b = next;
    }
  }
}

async function follow(track, pts, mark, box, signal, width, height) {
  // At most 48 MB of RGBA thumbnails for both directions. The original
  // resolution video is never retained here. One sample per source frame
  // also avoids losing a fast object between the 30 fps guide pictures.
  const scale = Math.min(1,320/Math.max(width,height),Math.sqrt(12000000/(pts.length*width*height)));
  const w = Math.max(1,Math.round(width*scale)), h = Math.max(1,Math.round(height*scale));
  const sink = new CanvasSink(track,{width:w,height:h,fit:'fill',poolSize:2});
  const frames = [];
  for await (const frame of sink.canvasesAtTimestamps(pts.map(t=>t+1e-6))) {
    signal?.throwIfAborted();
    if (!frame || Math.abs(frame.timestamp-pts[frames.length])>2e-6) throw lostSubject();
    frames.push(frame.canvas.getContext('2d').getImageData(0,0,w,h).data);
  }
  if (frames.length!==pts.length) throw lostSubject();
  return trackSubject(frames,w,h,mark,box,signal);
}

export async function planShot(track, note, begin, end, time, start, width, height, signal) {
  const kind = editKind(note.note) || 'remove';
  const {pts,stop,mark} = await scanShot(track,begin,end,time,signal);
  const n = pts.length;
  const stretch = stop - pts[0] > 2.2+1e-6;
  // Fit the full shot onto exactly one guide. Keep normal speed when it
  // already fits. Long shots map by display index, including VFR originals.
  start = stretch ? pts[0] : Math.max(begin,Math.min(pts[0],Math.max(start,stop-2.2)));
  const realMark = Math.max(0,Math.min(time-start,stop-start-2e-6));
  const key = Math.max(0,Math.min(65,Math.round(stretch ? mark*65/Math.max(1,n-1) : realMark*30)));
  const frames = Array.from({length:66},(_,i)=>{
    if (i===key) return mark;
    if (stretch) return Math.round(i*(n-1)/65);
    return Math.max(0,pts.findLastIndex(t=>t<=start+i/30+1e-6));
  });
  const follows = ['remove','move','replace'].includes(kind);
  const boxes = follows ? await follow(track,pts,mark,note.box,signal,width,height) : null;
  const offset = kind==='move' ? moveOffset(note.note,note.box) : null;
  const subject = boxes ? frames.map(i=>boxes[i]) : null;
  const motion = {v:1, ...(subject ? {boxes:subject} : {})};
  // Keep the exact output frame path in the browser. Only 66 small guide
  // coordinates leave the device. Restoring an old job needs no new tracking.
  const placement = {kind, stretch, offset, times:pts.map(t=>t-start), boxes};
  let guide;
  if (kind==='remove' || kind==='move') {
    const clear = removalGuide(width,height);
    guide = (original,index) => {
      const box = unpackBox(subject[index]);
      const surface = clear(original,box);
      if (offset) {
        const to = destination(box,offset);
        const w = box.width*width, h = box.height*height;
        surface.getContext('2d').drawImage(original,box.x*width,box.y*height,w,h,to.x*width,to.y*height,w,h);
      }
      return surface;
    };
  }
  return {start,mark:realMark,proxyMark:key/30,times:frames.map(i=>pts[i]+1e-6),shot:[pts[0]-start,stop-start],
    motion,placement,guide,rate:stretch ? 30*Math.ceil(n/66) : null};
}

// Extrapolate a rough background from outside the box for the H3 guide.
// This image is never pasted onto the customer's original. The clean guide
// also prevents the two image anchors from reintroducing a persistent prop.
function removalGuide(width, height) {
  const surface = document.createElement('canvas');
  surface.width = width;
  surface.height = height;
  const ctx = surface.getContext('2d',{alpha:false});
  const plate = document.createElement('canvas'), border = document.createElement('canvas');
  const fill = plate.getContext('2d'), rim = border.getContext('2d',{willReadFrequently:true});
  let weights, rgb, previous;
  return (original,box) => {
    const x0 = Math.max(0,Math.floor(box.x * width)), x1 = Math.min(width,Math.ceil((box.x + box.width) * width));
    const y0 = Math.max(0,Math.floor(box.y * height)), y1 = Math.min(height,Math.ceil((box.y + box.height) * height));
    const w = x1-x0, h = y1-y0;
    if (!ctx || w <= 0 || h <= 0 || (w === width && h === height)) throw lostSubject();
    const nx = Math.min(w,128), ny = Math.min(h,128);
    const stride = 4*(nx+2);
    const key = [w,h,!x0,x1===width,!y0,y1===height].join('/');
    if (key!==previous) {
      if (!weights || plate.width!==nx || plate.height!==ny) {
        plate.width=nx; plate.height=ny;
        border.width=nx+2; border.height=ny+2;
        weights = new Float32Array(nx*ny*4);
        rgb = fill.createImageData(nx,ny);
      }
      previous=key;
      for (let j=0; j<ny; j++) {
        for (let i=0; i<nx; i++) {
          const x = (i+.5)*w/nx, y = (j+.5)*h/ny;
          const k = 4*(j*nx+i);
          const l=x0 ? 1/(x*x) : 0, r=x1<width ? 1/((w-x)**2) : 0;
          const t=y0 ? 1/(y*y) : 0, b=y1<height ? 1/((h-y)**2) : 0;
          const total=l+r+t+b;
          weights[k]=l/total; weights[k+1]=r/total; weights[k+2]=t/total; weights[k+3]=b/total;
        }
      }
    }
    ctx.drawImage(original,0,0);
    if (x0) rim.drawImage(original,Math.max(0,x0-4),y0,Math.min(x0,4),h,0,1,1,ny);
    if (x1<width) rim.drawImage(original,x1,y0,Math.min(width-x1,4),h,nx+1,1,1,ny);
    if (y0) rim.drawImage(original,x0,Math.max(0,y0-4),w,Math.min(y0,4),1,0,nx,1);
    if (y1<height) rim.drawImage(original,x0,y1,w,Math.min(height-y1,4),1,ny+1,nx,1);
    const pixels = rim.getImageData(0,0,nx+2,ny+2).data;
    for (let j=0; j<ny; j++) {
      const left = (j+1)*stride, right = left + stride - 4;
      for (let i=0; i<nx; i++) {
        const top = (i+1)*4, bottom = top + (ny+1)*stride;
        const k = 4*(j*nx+i);
        for (let c=0; c<3; c++) rgb.data[k+c] = pixels[left+c]*weights[k]+pixels[right+c]*weights[k+1]+
          pixels[top+c]*weights[k+2]+pixels[bottom+c]*weights[k+3];
        rgb.data[k+3] = 255;
      }
    }
    fill.putImageData(rgb,0,0);
    ctx.drawImage(plate,x0,y0,w,h);
    return surface;
  };
}
