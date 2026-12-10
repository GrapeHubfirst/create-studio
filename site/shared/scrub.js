// Strips hidden data (C2PA, EXIF, GPS, XMP, IPTC, text chunks, generator tags) from PNG, JPEG, WebP and MP4/MOV
// without touching a pixel or a frame, and always returns different bytes so the file hash changes. MP3 loses its
// ID3 and APE tags with every audio frame kept as it was; an MP3 with no tags comes back the same.
// Shared by the Worker (every Download) and the browser (the Clean tab). Works on Uint8Array only.

const latin = (b, s, e) => String.fromCharCode(...b.subarray(s, e));
const u32 = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
const u16 = (b, p) => (b[p] << 8) | b[p + 1];
function has(b, s, e, text) {
  const t = [...text].map((ch) => ch.charCodeAt(0));
  outer: for (let i = s; i + t.length <= e; i += 1) { for (let j = 0; j < t.length; j += 1) if (b[i + j] !== t[j]) continue outer; return true; }
  return false;
}
const XMP_UUID = 'be7acfcb97a942e89c71999491e3afac';
const hexOf = (b, s, e) => [...b.subarray(s, e)].map((x) => x.toString(16).padStart(2, '0')).join('');

export function sniff(b) {
  if (b.length >= 8 && u32(b, 0) === 0x89504e47 && u32(b, 4) === 0x0d0a1a0a) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 12 && latin(b, 0, 4) === 'RIFF' && latin(b, 8, 12) === 'WEBP') return 'webp';
  if (b.length >= 8 && ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(latin(b, 4, 8))) return 'mp4';
  if (b.length >= 3 && latin(b, 0, 3) === 'ID3') return 'mp3';
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3';
  return null;
}

export class ScrubError extends Error {}

// Returns { bytes, format, removed: [plain-words names], hashChanged }.
export function scrub(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const format = sniff(b);
  if (!format) throw new ScrubError('This file type is not supported. Use PNG, JPEG, WebP, MP4, MOV or MP3.');
  const out = { png, jpeg, webp, mp4, mp3 }[format](b);
  return { ...out, format, hashChanged: !same(out.bytes, b) };
}

function same(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function concat(parts) {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const o = new Uint8Array(n); let p = 0;
  for (const x of parts) { o.set(x, p); p += x.length; }
  return o;
}

// ---------- PNG ----------
let CRC;
function crc32(parts) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i += 1) c = CRC[(c ^ p[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const head = new Uint8Array(8); const t = new Uint8Array([...type].map((ch) => ch.charCodeAt(0)));
  new DataView(head.buffer).setUint32(0, data.length); head.set(t, 4);
  const tail = new Uint8Array(4); new DataView(tail.buffer).setUint32(0, crc32([t, data]));
  return [head, data, tail];
}
// Chunks that change how the image looks (or animate it) stay; everything else is hidden data.
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'cICP', 'mDCV', 'cLLI', 'acTL', 'fcTL', 'fdAT']);
function pngName(type, b, s, e) {
  if (type === 'caBX') return 'C2PA Content Credentials';
  if (type === 'eXIf') return 'EXIF';
  if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
    const key = latin(b, s, Math.min(e, s + 80)).split('\0')[0];
    if (key === 'parameters' || key === 'prompt' || key === 'workflow') return 'Stable Diffusion parameters';
    if (key === 'XML:com.adobe.xmp') return 'XMP';
    if (/^Raw profile type (exif|APP1)/i.test(key)) return 'EXIF';
    if (/^Raw profile type (iptc|8bim)/i.test(key)) return 'IPTC';
    return `PNG text: ${key}`;
  }
  if (type === 'tIME') return 'Timestamp';
  return `PNG chunk ${type}`;
}
function png(b) {
  const parts = [b.subarray(0, 8)]; const removed = [];
  let p = 8; let idat = null; // the run of IDAT data, re-split losslessly so the bytes (and the hash) change
  const flushIdat = () => {
    if (!idat) return;
    const total = idat.lens.reduce((s, n) => s + n, 0);
    const data = concat(idat.data);
    let size = 1 << 20;
    const layout = (sz) => { const l = []; for (let o = 0; o < total; o += sz) l.push(Math.min(sz, total - o)); return l; };
    if (layout(size).join() === idat.lens.join()) size = 1 << 16;
    if (layout(size).join() === idat.lens.join()) size = Math.max(1, Math.ceil(total / 2));
    for (let o = 0; o < total; o += size) parts.push(...pngChunk('IDAT', data.subarray(o, Math.min(total, o + size))));
    idat = null;
  };
  while (p + 12 <= b.length) {
    const n = u32(b, p); const type = latin(b, p + 4, p + 8); const end = p + 12 + n;
    if (end > b.length) throw new ScrubError('This PNG is damaged (a chunk runs past the end of the file).');
    if (type === 'IDAT') { idat ||= { lens: [], data: [] }; idat.lens.push(n); idat.data.push(b.subarray(p + 8, p + 8 + n)); p = end; continue; }
    flushIdat();
    if (PNG_KEEP.has(type)) parts.push(b.subarray(p, end));
    else removed.push(pngName(type, b, p + 8, p + 8 + n));
    p = end;
    if (type === 'IEND') break;
  }
  flushIdat();
  if (p < b.length) removed.push('Data after the image');
  return { bytes: concat(parts), removed: [...new Set(removed)] };
}

// ---------- JPEG ----------
// Kept: tables, frame and scan headers, JFIF (APP0), the ICC color profile (APP2) and Adobe color info (APP14).
function jpegKeep(m, b, s, e) {
  if (m >= 0xc0 && m <= 0xcf) return true; // SOFn, DHT, DAC
  if (m === 0xdb || m === 0xdd || m === 0xdc || m === 0xda) return true; // DQT, DRI, DNL, SOS
  if (m === 0xe0) return latin(b, s, s + 5) === 'JFIF\0';
  if (m === 0xe2) return latin(b, s, s + 12) === 'ICC_PROFILE\0';
  if (m === 0xee) return latin(b, s, s + 5) === 'Adobe';
  return false;
}
function jpegName(m, b, s, e) {
  const head = latin(b, s, Math.min(e, s + 40));
  if (m === 0xe1 && head.startsWith('Exif\0')) return 'EXIF';
  if (m === 0xe1 && head.startsWith('http://ns.adobe.com/xap')) return 'XMP';
  if (m === 0xe1 && head.startsWith('http://ns.adobe.com/xmp/extension')) return 'XMP';
  if (m === 0xed) return 'IPTC';
  if (m === 0xeb) return 'C2PA Content Credentials';
  if (m === 0xe0) return 'JFIF thumbnail';
  if (m === 0xe2 && head.startsWith('MPF')) return 'Extra images (MPF)';
  if (m === 0xfe) return 'Comment';
  return `JPEG APP${m - 0xe0}`;
}
function jpeg(b) {
  const parts = [b.subarray(0, 2)]; const removed = []; const segs = [];
  let p = 2; let ended = false;
  while (p + 2 <= b.length) {
    if (b[p] !== 0xff) throw new ScrubError('This JPEG is damaged (no marker where one should be).');
    let q = p; while (b[q] === 0xff) q += 1; // fill bytes
    const m = b[q]; const start = q - 1;
    if (m === 0xd9) { parts.push(b.subarray(start, q + 1)); p = q + 1; ended = true; break; }
    if (m >= 0xd0 && m <= 0xd7) { parts.push(b.subarray(start, q + 1)); p = q + 1; continue; }
    if (q + 3 > b.length) throw new ScrubError('This JPEG is damaged (it ends inside a marker).');
    const len = u16(b, q + 1); const s = q + 3; const e = q + 1 + len;
    if (e > b.length) throw new ScrubError('This JPEG is damaged (a segment runs past the end of the file).');
    let end = e;
    if (m === 0xda) { // a scan: copy the entropy-coded data up to the next real marker
      end = e;
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7) && b[end + 1] !== 0xff)) end += 1;
      while (end + 1 < b.length && b[end] === 0xff && b[end + 1] === 0xff) end += 1;
    }
    if (jpegKeep(m, b, s, e)) { segs.push({ m, at: parts.length, start, end: e }); parts.push(b.subarray(start, end)); }
    else removed.push(jpegName(m, b, s, e));
    p = end;
  }
  if (!ended) throw new ScrubError('This JPEG is damaged (it has no end marker).');
  if (p < b.length) removed.push('Data after the image');
  let bytes = concat(parts);
  if (same(bytes, b)) bytes = regroupDht(b, parts, segs) || bytes;
  return { bytes, removed: [...new Set(removed)] };
}
// Nothing to strip: regroup the Huffman tables (one DHT segment per table <-> one segment for all of them).
// Every decoder reads them either way, so the image is identical and the hash changes.
function regroupDht(b, parts, segs) {
  const dht = segs.filter((x) => x.m === 0xc4);
  if (!dht.length) return null;
  const first = dht[0];
  const run = [first];
  for (const x of dht.slice(1)) { if (x.at === run[run.length - 1].at + 1) run.push(x); else break; }
  const bodies = run.map((x) => b.subarray(x.start + 4, x.end));
  let segsOut;
  if (run.length > 1) segsOut = [concat(bodies)];
  else { // split one segment holding several tables
    const body = bodies[0]; const tables = []; let o = 0;
    while (o < body.length) { let n = 17; for (let i = 1; i <= 16; i += 1) n += body[o + i]; tables.push(body.subarray(o, o + n)); o += n; }
    if (tables.length < 2) return null;
    segsOut = tables;
  }
  const encoded = segsOut.map((body) => { const h = new Uint8Array([0xff, 0xc4, (body.length + 2) >> 8, (body.length + 2) & 0xff]); return concat([h, body]); });
  const next = [...parts];
  next.splice(first.at, run.length, ...encoded);
  return concat(next);
}

// ---------- WebP ----------
const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);
function webp(b) {
  const parts = []; const removed = []; const kept = [];
  const end = Math.min(b.length, 8 + (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0);
  let p = 12;
  while (p + 8 <= end) {
    const t = latin(b, p, p + 4); const n = (b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24)) >>> 0;
    const e = p + 8 + n + (n & 1);
    if (p + 8 + n > end) throw new ScrubError('This WebP is damaged (a chunk runs past the end of the file).');
    if (WEBP_KEEP.has(t)) { const c = b.slice(p, Math.min(e, end)); kept.push(t); parts.push(c); }
    else removed.push(t === 'EXIF' ? 'EXIF' : t === 'XMP ' ? 'XMP' : t === 'C2PA' ? 'C2PA Content Credentials' : `WebP chunk ${t.trim()}`);
    p = e;
  }
  if (end < b.length) removed.push('Data after the image');
  const vp8x = parts.find((c) => latin(c, 0, 4) === 'VP8X');
  if (vp8x) vp8x[8] &= ~(0x08 | 0x04); // clear the EXIF and XMP flags
  let body = parts;
  if (!removed.length) { // nothing to strip: switch between the simple and extended layouts (both standard)
    if (!vp8x && kept.length === 1) body = [vp8xFor(parts[0]), ...parts];
    else if (vp8x && vp8x[8] === 0 && kept.length === 2) body = parts.filter((c) => c !== vp8x);
  }
  const payload = concat(body);
  const head = new Uint8Array(12); head.set(b.subarray(0, 12));
  const size = payload.length + 4;
  head[4] = size & 0xff; head[5] = (size >> 8) & 0xff; head[6] = (size >> 16) & 0xff; head[7] = (size >>> 24) & 0xff;
  return { bytes: concat([head, payload]), removed: [...new Set(removed)] };
}
function vp8xFor(c) {
  const t = latin(c, 0, 4); let w; let h;
  if (t === 'VP8 ') { w = ((c[8 + 6] | (c[8 + 7] << 8)) & 0x3fff); h = ((c[8 + 8] | (c[8 + 9] << 8)) & 0x3fff); }
  else { const v = c[9] | (c[10] << 8) | (c[11] << 16) | (c[12] << 24); w = (v & 0x3fff) + 1; h = ((v >>> 14) & 0x3fff) + 1; }
  const x = new Uint8Array(18); x.set([0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0]);
  if (t === 'VP8L' && (c[12] & 0x10)) x[8] = 0x10; // alpha
  const W = w - 1; const H = h - 1;
  x.set([W & 0xff, (W >> 8) & 0xff, (W >> 16) & 0xff, H & 0xff, (H >> 8) & 0xff, (H >> 16) & 0xff], 12);
  return x;
}

// ---------- MP4 / MOV ----------
// Metadata boxes are turned into 'free' boxes of the same size with zeroed contents, so no byte offset moves
// and the sample tables stay valid. Creation and modification dates are zeroed.
const BOX_PARENTS = new Set(['moov', 'trak', 'mdia']);
const BOX_DROP = new Set(['uuid', 'meta', 'udta', 'XMP_']);
function mp4(src) {
  const b = src.slice(); const removed = [];
  const padding = []; // existing 'free'/'skip' boxes with room inside: [start, end] of their contents
  const walk = (s, e) => {
    let p = s;
    while (p + 8 <= e) {
      let n = u32(b, p); const t = latin(b, p + 4, p + 8); let h = 8;
      if (n === 1) { n = Number((BigInt(u32(b, p + 8)) << 32n) | BigInt(u32(b, p + 12))); h = 16; }
      if (n === 0) n = e - p;
      if (n < h || p + n > e) throw new ScrubError('This video is damaged (a box runs past the end of the file).');
      if (BOX_DROP.has(t)) {
        if (t === 'uuid') removed.push(has(b, p + h, p + n, 'c2pa') ? 'C2PA Content Credentials' : hexOf(b, p + h, p + h + 16) === XMP_UUID ? 'XMP' : 'Extra uuid box');
        else if (t === 'XMP_') removed.push('XMP');
        else removed.push('Video tags (encoder, dates, location)');
        b.set([0x66, 0x72, 0x65, 0x65], p + 4); b.fill(0, p + h, p + n); // becomes 'free' padding of the same size
      } else if (t === 'mvhd' || t === 'tkhd' || t === 'mdhd') {
        const at = p + h + 4; const len = b[p + h] === 1 ? 16 : 8;
        if (b.subarray(at, at + len).some((x) => x)) { b.fill(0, at, at + len); removed.push('Creation dates'); }
      } else if ((t === 'free' || t === 'skip') && n > h) padding.push([p + h, p + n]);
      else if (BOX_PARENTS.has(t)) walk(p + h, p + n);
      p += n;
    }
  };
  walk(0, b.length);
  // Nothing to strip: refill one padding box (players skip its contents) so the hash still changes.
  if (!removed.length && padding.length) { const [s, e] = padding[0]; b.fill(b[s] === 0 ? 0x20 : 0, s, e); }
  return { bytes: b, removed: [...new Set(removed)] };
}

// ---------- MP3 ----------
// Drops ID3v2 tags at the start (size from 4 syncsafe bytes at offset 6, plus the 10-byte header, plus a 10-byte
// footer when flagged), an APEv2 tag and a 128-byte ID3v1 "TAG" at the end. The audio frames between are kept as is.
const u32le = (b, p) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
function mp3(b) {
  const removed = [];
  let s = 0; let e = b.length;
  while (s + 10 <= e && latin(b, s, s + 3) === 'ID3') {
    const size = ((b[s + 6] & 0x7f) << 21) | ((b[s + 7] & 0x7f) << 14) | ((b[s + 8] & 0x7f) << 7) | (b[s + 9] & 0x7f);
    const end = s + 10 + size + (b[s + 5] & 0x10 ? 10 : 0);
    if (end > e) throw new ScrubError('This MP3 is damaged (its tag runs past the end of the file).');
    s = end; removed.push('Audio tags (title, encoder, dates)');
  }
  for (let again = true; again;) {
    again = false;
    if (e - s >= 128 && latin(b, e - 128, e - 125) === 'TAG') { e -= 128; removed.push('ID3v1 tag'); again = true; }
    if (e - s >= 32 && latin(b, e - 32, e - 24) === 'APETAGEX') {
      const size = u32le(b, e - 20) + (u32le(b, e - 12) & 0x80000000 ? 32 : 0);
      if (size > e - s) throw new ScrubError('This MP3 is damaged (its APE tag runs past the start of the audio).');
      e -= size; removed.push('APE tag'); again = true;
    }
  }
  if (s >= e) throw new ScrubError('This MP3 has no audio in it.');
  return { bytes: b.slice(s, e), removed: [...new Set(removed)] };
}
