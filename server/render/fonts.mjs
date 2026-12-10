// The caption and text fonts. Live's render image has CapCut's 50 fonts (site/shared/fonts.js). font-table.json says,
// for each, which open font file the clone draws it with: the same family where it is open (Fontsource), else the
// nearest open face, with its weight, italic, capitals and a size scale fitted to live's renders (verify/font-cal.py).
import fs from 'node:fs';
import path from 'node:path';
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
export const FONT_DIR = path.join(HERE, 'fonts', 'live');
const CACHE = path.join(HERE, 'fonts', 'cand');
export const TABLE = JSON.parse(fs.readFileSync(path.join(HERE, 'font-table.json'), 'utf8'));
// An entry with `src` is a font file already on this machine (CapCut's own CapCut Sans, from the user's CapCut install);
// if it is missing, its `fallback` open face is used instead.
const usable = (t) => !t.src || fs.existsSync(t.src);
const pick = (t) => (usable(t) ? t : { ...t, ...t.fallback, src: undefined, file: undefined });
export const fileOf = (t0) => { const t = pick(t0); return t.file || `${t.id}-${t.weight}-${t.style}.ttf`; };
const url = (t) => `https://cdn.jsdelivr.net/fontsource/fonts/${t.id}@latest/latin-${t.weight}-${t.style}.ttf`;
export async function ensureFonts(log = () => {}) {
  fs.mkdirSync(FONT_DIR, { recursive: true });
  for (const t0 of Object.values(TABLE)) {
    const t = pick(t0);
    const out = path.join(FONT_DIR, fileOf(t0));
    if (fs.existsSync(out) && fs.statSync(out).size > 1000) continue;
    if (t.src) { fs.copyFileSync(t.src, out); log(`font ${t.file}: from CapCut`); continue; }
    const cached = path.join(CACHE, fileOf(t));
    if (fs.existsSync(cached) && fs.statSync(cached).size > 1000) { fs.copyFileSync(cached, out); continue; }
    try { const r = await fetch(url(t)); if (!r.ok) { log(`font ${t.id}: ${r.status}`); continue; } fs.writeFileSync(out, Buffer.from(await r.arrayBuffer())); log(`font ${t.id}: ok`); }
    catch (e) { log(`font ${t.id}: ${e.message}`); }
  }
}
