// The note travels inside the body, never in the URL or the HTTP headers.
// One fixed prefix lets the Worker stream a large MP4 without multipart parsing.
export const repairPrefix = 16384;
export const maxRepairBytes = 40_000_000;

// A sustained change and an isolated fault need different masks. Keep this
// parser shared so a browser cannot select a workflow, frame count or price.
export function editKind(text) {
  const s = (text || '').trim().toLowerCase()
    .replace(/^(?:(?:can|could|would) you |please |i (?:want|need) (?:you to )?)+/g,'').trim();
  if (/\b(?:glitch\w*|flicker\w*|flash\w*|phantom|momentar\w*|brief\w*|disappear\w*|extra frame\w*|pops? (?:up|in|out)|one frame|single frame|artifact\w*)\b/.test(s)) return '';
  if (/^(?:change|replace|transform|switch|edit|swap|turn|make|update|redesign)\s+(?:the |this |entire |whole |current |full )*(?:background|backdrop|setting|scene|environment|location|sky|room)\b/.test(s)) return 'scene';
  if (/^(?:remove|erase|delete|get rid of|take out|paint out|cut out)\s+\S/.test(s)) return 'remove';
  if (/^(?:add|insert|place|put|include|introduce|create)\s+\S/.test(s)) return 'insert';
  if (/^(?:move|shift|reposition|slide|center|centre|relocate)\s+\S/.test(s)) return 'move';
  if (/^(?:replace|swap|change|recolou?r|turn|make|transform|resize|enlarge|shrink|adjust|blur)\s+\S/.test(s)) return 'replace';
  return '';
}

export const objectRemoval = text => editKind(text) === 'remove';

// One normalized subject box per guide picture. A quantized path fits in the
// existing note prefix. Never transmit a canvas, source timeline or file path.
export function packBox({x,y,width,height}) {
  const q = a => Math.max(0,Math.min(10000,Math.round(a*10000)));
  return [q(x),q(y),q(x+width),q(y+height)];
}

export function unpackBox([x,y,r,b]) {
  return {x:x/10000,y:y/10000,width:(r-x)/10000,height:(b-y)/10000};
}

// Move by the same displacement throughout the shot. Bound the destination
// at the frame edge. Only the source and destination need to be composited.
export function moveOffset(text, box) {
  const s = text.toLowerCase();
  const right = /\bright\b/.test(s), left = /\bleft\b/.test(s);
  const up = /\b(?:up|upwards?|higher|top)\b/.test(s), down = /\b(?:down|downwards?|lower|bottom)\b/.test(s);
  const amount = /\b(\d{1,3}(?:\.\d+)?)\s*%/.exec(s);
  const fraction = amount ? Math.min(.95,Number(amount[1])/100) : null;
  const distance = size => fraction ?? size * (/\b(?:little|slight\w*|bit)\b/.test(s) ? .2 : .5);
  const horizontal = left || right ? (right ? 1 : -1)*distance(box.width) : 0;
  const vertical = up || down ? (down ? 1 : -1)*distance(box.height) : 0;
  if (!horizontal && !vertical && /\bcent(?:er|re)\b/.test(s)) return [.5-box.x-box.width/2,.5-box.y-box.height/2];
  return [horizontal,vertical];
}

export function destination(box, offset) {
  return {...box, x:Math.max(0,Math.min(1-box.width,box.x+offset[0])),
    y:Math.max(0,Math.min(1-box.height,box.y+offset[1]))};
}

// Give the detector enough pixels, even for a very small mark on a 4K original.
// The final compositor always clips back to the customer's actual box.
export function trackingBox(box, width, height) {
  const w = Math.min(1,Math.max(box.width,9 / width));
  const h = Math.min(1,Math.max(box.height,9 / height));
  return {
    x:Math.max(0,Math.min(1-w,box.x-(w-box.width)/2)),
    y:Math.max(0,Math.min(1-h,box.y-(h-box.height)/2)),
    width:w, height:h,
  };
}

export function repairPacket(file, { width, height, rifeRate, motion }, note, at, confirmedRd = 0) {
  const prefix = new Uint8Array(repairPrefix).fill(32);
  prefix.set(new TextEncoder().encode(JSON.stringify({ note, width, height, at, confirmedRd, rifeRate, motion })));
  return new Blob([prefix, file], { type: 'application/octet-stream' });
}
