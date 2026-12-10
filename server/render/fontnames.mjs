// Reads a TrueType/OpenType font's name table: family (1), subfamily (2), full name (4), typographic family (16).
import fs from 'node:fs';
export function fontNames(file) {
  const b = fs.readFileSync(file);
  const n = b.readUInt16BE(4); let off = 0;
  for (let i = 0; i < n; i++) { const r = 12 + i * 16; if (b.toString('ascii', r, r + 4) === 'name') { off = b.readUInt32BE(r + 8); break; } }
  if (!off) return {};
  const count = b.readUInt16BE(off + 2); const str = off + b.readUInt16BE(off + 4); const out = {};
  for (let i = 0; i < count; i++) {
    const r = off + 6 + i * 12; const plat = b.readUInt16BE(r); const id = b.readUInt16BE(r + 6); const len = b.readUInt16BE(r + 8); const o = b.readUInt16BE(r + 10);
    if (![1, 2, 4, 16, 17].includes(id) || out[id]) continue;
    const raw = b.subarray(str + o, str + o + len);
    out[id] = plat === 3 || plat === 0 ? Buffer.from(raw).swap16().toString('utf16le') : raw.toString('latin1');
  }
  return { family: out[1], sub: out[2], full: out[4], typo: out[16] };
}
