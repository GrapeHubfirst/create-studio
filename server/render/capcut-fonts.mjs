// Finds the caption fonts CapCut has downloaded on this machine (its font picker saves each one under
// %LOCALAPPDATA%\CapCut\User Data\Cache\effect\<id>\<md5>\<file>) and points font-table.json at every one whose name
// matches one of live's 50 fonts. Run: node server/render/capcut-fonts.mjs   (re-run after downloading more in CapCut)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fontNames } from './fontnames.mjs';
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.join(HERE, '..', '..');
const CAPCUT = path.join(process.env.LOCALAPPDATA || 'C:/Users/YOUR_USER/AppData/Local', 'CapCut', 'User Data');
const { FONTS } = await import(pathToFileURL(path.join(ROOT, 'site', 'shared', 'fonts.js')).href);
const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const want = new Map(FONTS.map((f) => [key(f.family), f]));
for (const f of FONTS) want.set(key(f.file.replace(/\.(ttf|otf)$/i, '')), f);
const found = [];
const walk = (d, depth = 0) => { if (depth > 4 || !fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, depth + 1); else if (/\.(ttf|otf)$/i.test(e.name)) found.push(p); } };
walk(path.join(CAPCUT, 'Cache', 'effect')); walk(path.join(CAPCUT, 'Resources', 'Font'));
const tablePath = path.join(HERE, 'font-table.json'); const table = JSON.parse(fs.readFileSync(tablePath, 'utf8'));
const hits = [];
// every candidate per live font, best first: a file whose full name is exactly the font's name beats one that only shares the family
const best = new Map();
for (const file of found) {
  let n; try { n = fontNames(file); } catch { continue; }
  const f = [n.family, n.full, n.typo, path.basename(file).replace(/\.(ttf|otf)$/i, '')].map(key).map((k) => want.get(k)).find(Boolean);
  if (!f) continue;
  if (/-Bold\.(ttf|otf)$/i.test(file) && !/bold/i.test(f.family)) continue; // CapCut Sans Bold is not a live font
  const score = (key(n.full) === key(f.family) ? 4 : 0) + (key(n.sub) === 'regular' || key(n.sub) === key(f.family.split(' ').pop()) ? 2 : 0) + (/^font\.(ttf|otf)$/i.test(path.basename(file)) ? 0 : 1);
  const cur = best.get(f.family);
  if (!cur || score > cur.score) best.set(f.family, { file, f, score });
}
for (const [family, { file, f }] of best) {
  const cur = table[family] || {};
  const norm = file.split(path.sep).join('/');
  if (cur.src === norm) { hits.push(`${family}: already`); continue; }
  const fallback = cur.src ? cur.fallback : { id: cur.id, weight: cur.weight, style: cur.style, caps: cur.caps, scale: cur.scale };
  // the real file: no capitals forcing and no size scale (those were only for the stand-in)
  table[family] = { src: norm, file: f.file, caps: false, scale: 1.0, fallback };
  hits.push(`${family}: ${path.basename(file)}`);
}
fs.writeFileSync(tablePath, JSON.stringify(table, null, 1));
const have = FONTS.filter((f) => table[f.family]?.src).map((f) => f.family);
console.log(hits.join('\n') || 'no new CapCut fonts');
console.log(`\nreal files: ${have.length}/50`);
console.log('still stand-ins (proprietary): ' + FONTS.filter((f) => !table[f.family]?.src && !/^(Alfa|Amatic|Anton|Bangers|Coiny|Corben|DynaPuff|Inter|Italianno|Montserrat|Noto|Oswald|Playfair|Poppins|Public|Rubik|Sigmar|Source|Metropolis)/.test(f.family)).map((f) => f.family).join(', '));
