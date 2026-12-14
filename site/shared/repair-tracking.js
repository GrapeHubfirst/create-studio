// Local bidirectional template tracker. Pixel data only lives in this pass.
// Anchor appearance prevents drift. The last good frame handles smaller changes
// in pose, light and scale. No web requests, weights or server-side inference.
import { packBox } from './repair-packet.js';

export const lostSubject = () => Object.assign(new Error('repair_tracking'), { code:'repair_tracking' });
const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
const abs = Math.abs;

function pixels(box, width, height) {
  const w = box.width*width, h = box.height*height;
  return { x:box.x*width+w/2, y:box.y*height+h/2, w, h };
}

function encoded({x,y,w,h},width,height) {
  return packBox({x:(x-w/2)/width,y:(y-h/2)/height,width:w/width,height:h/height});
}

// Favor contrast inside the mark. This gives the rim of a transparent object
// more influence than the larger, nearly identical background behind it.
function landmarks(data, width, height, box) {
  const sites = [];
  const columns = clamp(Math.round(box.w),6,16);
  const rows = clamp(Math.round(box.h),6,16);
  for (let j=0; j<rows; j++) for (let i=0; i<columns; i++) {
    const u = (i+.5)/columns-.5, v = (j+.5)/rows-.5;
    const x = clamp(Math.floor(box.x+u*box.w),0,width-1);
    const y = clamp(Math.floor(box.y+v*box.h),0,height-1);
    const k = 4*(y*width+x);
    let contrast = 0;
    const dx = Math.min(x,width-x-1,Math.max(1,Math.round(box.w/columns)))*4;
    const dy = Math.min(y,height-y-1,Math.max(1,Math.round(box.h/rows)))*4*width;
    for (let c=0; c<3; c++) {
      const p = data[k+c];
      contrast += abs(p-data[k+c-dx])+abs(p-data[k+c+dx])+abs(p-data[k+c-dy])+abs(p-data[k+c+dy]);
    }
    // Keep some flat patches for large solid objects. Sample the true center
    // of the chosen pixel so a zero-motion match is exact at every scale.
    sites.push({u:(x+.5-box.x)/box.w, v:(y+.5-box.y)/box.h, k,
      weight:(1+Math.min(6,contrast/85))*(1-.8*(u*u+v*v))});
  }
  return sites;
}

function match(sites, anchor, prev, data, width, height, seed, old, vx, vy) {
  const px = old.x+vx, py = old.y+vy;
  let best = { cost:Infinity };
  let total = 0;
  for (const point of sites) {
    total += point.weight;
    const x = clamp(Math.floor(old.x+point.u*old.w),0,width-1);
    const y = clamp(Math.floor(old.y+point.v*old.h),0,height-1);
    point.prev = 4*(y*width+x);
  }
  function candidate(x,y,scale) {
    const w = old.w*scale, h = old.h*scale;
    if (w < seed.w*.55 || w > seed.w*1.8 || x < 0 || x > width || y < 0 || y > height) return;
    const penalty = .25*(abs(x-px)+abs(y-py)) + .12*(abs(x-old.x)+abs(y-old.y)) + 15*abs(scale-1);
    if (penalty >= best.cost) return;
    let sum = 0, seen = 0, inconsistent = 0;
    for (let i=0; i<sites.length; i++) {
      const s = sites[i];
      const xx = Math.floor(x+s.u*w), yy = Math.floor(y+s.v*h);
      if (xx<0 || yy<0 || xx>=width || yy>=height) continue;
      const k = (yy*width+xx)*4;
      const a = s.k, b = s.prev;
      const initial = abs(data[k]-anchor[a])+abs(data[k+1]-anchor[a+1])+abs(data[k+2]-anchor[a+2]);
      const recent = abs(data[k]-prev[b])+abs(data[k+1]-prev[b+1])+abs(data[k+2]-prev[b+2]);
      const d = .45*Math.min(initial,285)+.55*Math.min(recent,285);
      if (d>145) inconsistent+=s.weight;
      seen += s.weight;
      sum += s.weight*d;
      if (sum >= (best.cost-penalty)*total*3) return;
    }
    if (seen < total*.55) return;
    const error = sum/(3*seen);
    const cost = error + penalty + (1-seen/total)*3;
    if (cost<best.cost) best = {x,y,w,h,cost,error, bad:inconsistent/seen};
  }
  candidate(old.x,old.y,1);
  if (best.cost < .48) return best;
  const cx = old.x+Math.round(vx), cy = old.y+Math.round(vy);
  candidate(cx,cy,1);
  // Coarse search around predicted motion followed by one-pixel refinement.
  const radius = clamp(Math.ceil(Math.min(old.w,old.h)*.26),6,18);
  const stride = Math.max(2,Math.ceil(radius/4));
  for (let j=-4; j<=4; j++) for(let i=-4; i<=4; i++) candidate(cx+i*stride,cy+j*stride,1);
  if (!Number.isFinite(best.cost)) throw lostSubject();
  const coarse = best;
  for (let j=1-stride; j<stride; j++) for (let i=1-stride; i<stride; i++) candidate(coarse.x+i,coarse.y+j,1);
  if (best.error > 1.1) {
    const near = best, size = Math.max(old.w,old.h);
    const step = clamp(1.75/size,.012,.055);
    for (const zoom of [1-step,1+step,1-step*2,1+step*2]) {
      for (let j=-1; j<=1; j++) for(let i=-1;i<=1;i++) candidate(near.x+i,near.y+j,zoom);
    }
  }
  return best;
}

export function trackSubject(frames, width, height, mark, box, signal) {
  if (!frames[mark] || frames.some(f=>f.length!==width*height*4)) throw lostSubject();
  const seed = pixels(box,width,height);
  const anchor = frames[mark], sites = landmarks(anchor,width,height,seed);
  const boxes = new Array(frames.length);
  boxes[mark] = packBox(box);
  for (const step of [-1,1]) {
    let prev = anchor, old = seed, vx = 0, vy = 0;
    for (let i=mark+step; i>=0 && i<frames.length; i+=step) {
      signal?.throwIfAborted();
      const next = match(sites,anchor,prev,frames[i],width,height,seed,old,vx,vy);
      // Fail before upload on occlusion or a lost subject. Never use another
      // generation to search for it or expand the mask to the entire shot.
      if (next.error > 46 || next.bad > .55) throw lostSubject();
      const rect = encoded(next,width,height);
      if (rect[2]<=rect[0] || rect[3]<=rect[1]) throw lostSubject();
      boxes[i] = rect;
      vx = .65*(next.x-old.x)+.35*vx;
      vy = .65*(next.y-old.y)+.35*vy;
      old = next;
      prev = frames[i];
    }
  }
  return boxes;
}
