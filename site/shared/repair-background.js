// For an object crossing a stationary background, the best evidence for what
// was behind it can be other, unobstructed frames of this exact same shot.
// Use only observed source pixels. Never sample inside the tracked object,
// cross a cut, or substitute the rough guide that conditions the model.
import { CanvasSink } from '../vendor/mediabunny.min.mjs';

export async function exposedBackground(track, segment, sourceWidth, sourceHeight, signal) {
  const {placement, start} = segment;
  if (placement?.kind!=='remove' || placement.times.length<9) return null;
  const {boxes,times} = placement;
  const width = sourceWidth, height = sourceHeight;
  const selected = Array.from({length:Math.min(21,times.length)},(_,i)=>
    Math.round((times.length-1)*i/(Math.min(21,times.length)-1)));
  const rects = selected.map(i=>{
    const [x,y,r,b] = boxes[i];
    const pad = Math.max(2,Math.ceil(Math.min(width,height)*.005));
    return [Math.floor(x*width/10000)-pad,Math.floor(y*height/10000)-pad,
      Math.ceil(r*width/10000)+pad,Math.ceil(b*height/10000)+pad];
  });
  const col = i=>rects.map(r=>r[i]);
  // If a common portion never becomes visible, the model must fill the gap.
  if (Math.max(...col(0))<Math.min(...col(2)) && Math.max(...col(1))<Math.min(...col(3))) return null;
  // Cover the full path, including extrema between sampled pictures.
  const x0=Math.floor(Math.min(...boxes.map(b=>b[0]))*width/10000);
  const y0=Math.floor(Math.min(...boxes.map(b=>b[1]))*height/10000);
  const w=Math.ceil(Math.max(...boxes.map(b=>b[2]))*width/10000)-x0;
  const h=Math.ceil(Math.max(...boxes.map(b=>b[3]))*height/10000)-y0;
  const n=w*h;
  if (n<=0 || n>2100000) return null;
  const plate=document.createElement('canvas');
  plate.width=width; plate.height=height;
  const ctx=plate.getContext('2d');
  if (!ctx) return null;
  const result=ctx.createImageData(w,h), rgba=result.data;
  const sums=new Uint16Array(n*3), counts=new Uint8Array(n), different=new Uint8Array(n);
  let changed=0, frameIndex=0;
  const sink = new CanvasSink(track,{width,height,fit:'fill',poolSize:1});
  for await (const frame of sink.canvasesAtTimestamps(selected.map(i=>start+times[i]+1e-6))) {
    signal?.throwIfAborted();
    if (!frame || Math.abs(frame.timestamp-start-times[selected[frameIndex]])>2e-6) return null;
    const [l,t,r,b]=rects[frameIndex++];
    const data=frame.canvas.getContext('2d').getImageData(x0,y0,w,h).data;
    for (let y=0, i=0; y<h; y++) {
      for (let x=0; x<w; x++, i++) {
        if (x+x0>=l && x+x0<r && y+y0>=t && y+y0<b) continue;
        const k=i*4, c=i*3;
        if (counts[i] && !different[i]) {
          const delta=Math.abs(data[k]-sums[c]/counts[i])+Math.abs(data[k+1]-sums[c+1]/counts[i])+
            Math.abs(data[k+2]-sums[c+2]/counts[i]);
          if (delta>27) {
            different[i]=1;
            // A moving camera, changing light or another moving object
            // makes this shortcut unsafe. Keep the single H3 result.
            if (++changed>n*.005) return null;
          }
        }
        sums[c]+=data[k]; sums[c+1]+=data[k+1]; sums[c+2]+=data[k+2];
        counts[i]++;
      }
    }
  }
  for (let i=0; i<n; i++) {
    // No extrapolation at all. Every pixel must be observed at least three
    // times with the marked object sufficiently far away.
    if (counts[i]<3) return null;
    for (let c=0; c<3; c++) rgba[i*4+c]=sums[i*3+c]/counts[i];
    rgba[i*4+3]=255;
  }
  ctx.putImageData(result,x0,y0);
  return plate;
}
