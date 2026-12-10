// The clone's ad renderer (live renders on its own render boxes; this does the same job with ffmpeg + libass).
// Input: one ad and the shared settings exactly as live's checkSpec (site/shared/edit-spec.js) returns them, and the
// project's bin. Output: the finished MP4, its stems (main / music / sounds) for the quick editor and adjust_ad, a
// poster, a thumbnail strip, waveform peaks and the timeline layers, plus notes when a caption doesn't match its script.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fontNames } from './fontnames.mjs';
import { TABLE as FONT_TABLE, FONT_DIR, ensureFonts, fileOf } from './fonts.mjs';

export const W = 1080; export const H = 1920; export const FPS = 30;
const STEMS = ['main', 'music', 'sounds'];

const ff = (args, cwd) => new Promise((resolve, reject) => execFile('ffmpeg', ['-v', 'error', '-y', ...args], { cwd, timeout: 30 * 60000, maxBuffer: 64 * 1024 * 1024 }, (e, so, se) => (e ? reject(new Error(String(se || e.message).trim().split('\n').slice(-3).join(' ').slice(0, 500))) : resolve())));
export const probe = (file) => new Promise((resolve) => execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file], { timeout: 60000 }, (e, out) => {
  if (e) return resolve(null);
  const j = JSON.parse(out); const v = (j.streams || []).find((s) => s.codec_type === 'video'); const a = (j.streams || []).some((s) => s.codec_type === 'audio');
  resolve({ duration: Number(j.format?.duration) || 0, width: v?.width || 0, height: v?.height || 0, hasAudio: a });
}));

// A font's heights from its tables: libass draws a Fontsize as the font's OS/2 win height (winAscent + winDescent),
// so an em of N pixels needs Fontsize N * win / upm. Measured against live's renders: Montserrat's 58 matches to 2%.
function metrics(file) {
  try {
    const b = fs.readFileSync(file); const n = b.readUInt16BE(4); const t = {};
    for (let i = 0; i < n; i++) { const r = 12 + i * 16; t[b.toString('ascii', r, r + 4)] = b.readUInt32BE(r + 8); }
    const upm = b.readUInt16BE(t.head + 18); const o = t['OS/2'];
    const win = (b.readUInt16BE(o + 74) + b.readUInt16BE(o + 76)) / upm;
    return { win: win > 0.8 && win < 2.5 ? win : 1.2 };
  } catch { return { win: 1.2 }; }
}
// Per-font corrections to the em, when a font's open copy draws a different size than live's: none needed so far.
// (Live's "Metropolis Medium" is drawn as Metropolis Bold: measured on its hook, Bold at the look's size matches to 2 px.)
// ---- fonts: live's family → the open file the clone draws it with (font-table.json), named in the ASS file by the
// file's full name so two weights of one family never mix ----
let fontIndex = null;
async function fontsReady() {
  if (fontIndex) return fontIndex;
  await ensureFonts();
  fontIndex = {};
  for (const [family, t] of Object.entries(FONT_TABLE)) {
    const file = path.join(FONT_DIR, fileOf(t)); if (!fs.existsSync(file)) continue;
    const n = fontNames(file);
    fontIndex[family] = { name: n.full || n.family, file, win: metrics(file).win, em: t.scale || 1, caps: Boolean(t.caps) };
  }
  return fontIndex;
}
const assFontFor = (family) => fontIndex[family] || fontIndex['Poppins'] || { name: 'Arial', win: 1.2, em: 1, caps: false };

// ---- words and scripts ----
const norm = (w) => String(w).toLowerCase().normalize('NFKD').replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');
const tokens = (text) => String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter((t) => norm(t));
const bare = (w) => String(w).replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '');

// Lines up the script's words with the heard words (an LCS on the normalised words), as live does: a caption shows
// the script's word and spelling where the two line up, a heard word the script doesn't have keeps its caption as
// heard (live: "is not in the script and was kept"), and a script word that was never heard takes a time between its
// neighbours. Returns the caption words in time order, the swaps (heard → script) and the runs of unscripted words.
export function alignScript(heard, script, caption_fix) {
  const fixWord = (w) => { const k = Object.keys(caption_fix || {}).find((h) => norm(h) === norm(w)); return k ? caption_fix[k] : w; };
  if (!script) return { words: heard.map((x) => ({ ...x, w: fixWord(x.w) })), missing: [], differ: [], extra: [] };
  const sc = tokens(script); const a = sc.map(norm); const b = heard.map((x) => norm(fixWord(x.w)));
  const n = a.length; const m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const at = new Array(n).fill(null); let i = 0; let j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { at[i] = j; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  const placed = []; const missing = []; const differ = []; const used = new Set();
  for (let k = 0; k < n; k++) {
    if (at[k] != null) { used.add(at[k]); placed.push({ w: sc[k], s: heard[at[k]].s, e: heard[at[k]].e, punct: heard[at[k]].w, hi: at[k] }); continue; }
    const prev = [...at.slice(0, k)].reverse().find((x) => x != null); const next = at.slice(k + 1).find((x) => x != null);
    const lo = prev == null ? -1 : prev; const hi = next == null ? m : next;
    // exactly one heard word between the neighbours' matches: the script's word replaces it ("low" → "Lull")
    if (hi - lo === 2 && !used.has(lo + 1)) { const h = heard[lo + 1]; used.add(lo + 1); placed.push({ w: sc[k], s: h.s, e: h.e, punct: h.w, hi: lo + 1 }); differ.push([bare(h.w), bare(sc[k])]); continue; }
    const s = lo >= 0 ? heard[lo].e : (heard[0]?.s ?? 0); const e = hi < m ? heard[hi].s : s + 0.3;
    placed.push({ w: sc[k], s, e: Math.max(s + 0.12, e), guessed: true }); missing.push(sc[k]);
  }
  for (let k = 0; k < placed.length;) {
    if (!placed[k].guessed) { k++; continue; }
    let z = k; while (z < placed.length && placed[z].guessed) z++;
    const s = placed[k].s; const e = Math.max(placed[z - 1].e, s + 0.2 * (z - k)); const step = (e - s) / (z - k);
    for (let q = k; q < z; q++) { placed[q].s = s + step * (q - k); placed[q].e = placed[q].s + step; }
    k = z;
  }
  // heard words the script doesn't have stay, as heard; consecutive ones form one run for the notes
  const extra = []; let run = null;
  heard.forEach((h, hi) => {
    if (used.has(hi)) { run = null; return; }
    placed.push({ w: fixWord(h.w), s: h.s, e: h.e, punct: h.w, unscripted: true, hi });
    if (run && run.last === hi - 1) { run.words.push(h.w); run.last = hi; } else { run = { words: [h.w], last: hi }; extra.push(run); }
  });
  placed.sort((x, y) => x.s - y.s || (x.hi ?? 0) - (y.hi ?? 0));
  return { words: placed, missing, differ, extra: extra.map((r) => r.words) };
}

// The spoken parts of a clip: words closer than 0.35 s are one run; each run keeps a little air on both sides.
function speechSpans(words, dur) {
  if (!words.length) return [[0, dur]];
  const spans = []; let cur = null;
  for (const x of words) {
    if (cur && x.s - cur[1] <= 0.35) cur[1] = x.e;
    else { cur = [x.s, x.e]; spans.push(cur); }
  }
  return spans.map(([s, e]) => [Math.max(0, s - 0.08), Math.min(dur, e + 0.14)]);
}
// Live cuts a talking clip on its sound, not on word times (measured on its renders of talk1 and T1): every silence
// (under -30 dB) longer than 0.35 s is cut down to 0.25 s (0.1 s after the last sound, 0.15 s before the next), the
// clip starts 0.05 s before its first sound and ends 0.1 s after its last.
const silences = (file) => new Promise((resolve) => execFile('ffmpeg', ['-v', 'info', '-i', file, '-vn', '-af', 'silencedetect=noise=-30dB:d=0.2', '-f', 'null', '-'],
  { timeout: 120000, maxBuffer: 8 * 1024 * 1024 }, (e, _out, err) => {
    const out = []; let st = null;
    for (const line of String(err || '').split(/\r?\n/)) {
      const a = line.match(/silence_start: ([0-9.]+)/); if (a) st = Number(a[1]);
      const b = line.match(/silence_end: ([0-9.]+)/); if (b && st != null) { out.push([st, Number(b[1])]); st = null; }
    }
    if (st != null) out.push([st, Infinity]);
    resolve(out);
  }));
async function soundSpans(file, dur, words) {
  const sil = (await silences(file)).map(([a, b]) => [Math.max(0, a), Math.min(dur, b)]);
  if (!sil.length && !words.length) return [[0, dur]];
  let start = 0; let end = dur;
  const lead = sil.find(([a]) => a <= 0.01); if (lead) start = Math.max(0, lead[1] - 0.05);
  const tail = sil.find(([, b]) => b >= dur - 0.01); if (tail && tail[0] > start) end = Math.min(dur, tail[0] + 0.1);
  const spans = []; let cur = start;
  for (const [a, b] of sil) {
    if (a <= start || b >= end || b - a <= 0.35) continue;
    spans.push([cur, a + 0.1]); cur = b - 0.15;
  }
  spans.push([cur, end]);
  return spans.filter(([a, b]) => b - a > 0.05);
}
const subtractCuts = (spans, cuts) => {
  let out = spans;
  for (const c of cuts) out = out.flatMap(([s, e]) => (c.to <= s || c.from >= e ? [[s, e]] : [[s, Math.max(s, c.from)], [Math.min(e, c.to), e]]).filter(([a, b]) => b - a > 0.05));
  return out;
};

// ---- ASS (captions) ----
const assTime = (t) => { t = Math.max(0, t); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); const s = (t % 60).toFixed(2).padStart(5, '0'); return `${h}:${String(m).padStart(2, '0')}:${s}`; };
const assColor = (hex, alpha = 0) => { const c = String(hex || '#FFFFFF').replace('#', ''); return `&H${Math.round(alpha * 255).toString(16).padStart(2, '0').toUpperCase()}${c.slice(4, 6)}${c.slice(2, 4)}${c.slice(0, 2)}`.toUpperCase(); };
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\n/g, '\\N');
function styleLine(name, look) {
  const f = assFontFor(look.font);
  const outline = look.outline;
  const size = Math.round(look.size * (f.em || 1) * (f.win || 1.2));
  return `Style: ${name},${f.name},${size},${assColor(look.color)},${assColor(look.highlight || look.color)},${assColor(outline?.color || '#000000')},&H80000000,0,0,0,0,100,100,0,0,1,${outline?.width ?? 0},${look.shadow || 0},5,60,60,60,1`;
}
function lookTags(look, { x, y, dy = 0 }) {
  let t = `\\an5\\pos(${Math.round(W * x)},${Math.round(H * y + dy)})`;
  if (look.pop) t += '\\fscx82\\fscy82\\t(0,90,\\fscx100\\fscy100)';
  return t;
}
const hex2 = (a) => Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0').toUpperCase();
// A rounded rectangle as an ASS drawing, top-left at (x, y).
function roundRect(x, y, w, h, r, color, opacity, s, e, layer) {
  r = Math.max(0, Math.min(r, w / 2, h / 2)); const k = r * 0.4477; const n = (v) => Math.round(v * 10) / 10;
  const d = `m ${n(r)} 0 l ${n(w - r)} 0 b ${n(w - k)} 0 ${n(w)} ${n(k)} ${n(w)} ${n(r)} l ${n(w)} ${n(h - r)} b ${n(w)} ${n(h - k)} ${n(w - k)} ${n(h)} ${n(w - r)} ${n(h)} l ${n(r)} ${n(h)} b ${n(k)} ${n(h)} 0 ${n(h - k)} 0 ${n(h - r)} l 0 ${n(r)} b 0 ${n(k)} ${n(k)} 0 ${n(r)} 0`;
  return { s, e, layer, style: 'Cap', text: `{\\an7\\pos(${n(x)},${n(y)})\\p1\\bord0\\shad0\\blur0.6\\1c${assColor(color)}\\1a&H${hex2(1 - (opacity ?? 1))}&}${d}{\\p0}` };
}
// capitals when the look asks, or when live's font only has capitals (its stand-in is drawn in capitals too)
const upper = (look, s) => (look.uppercase || assFontFor(look.font).caps ? String(s).toUpperCase() : s);

// Caption chunks, as close to live's as its renders show: up to `look.words` words, where a word of 2 letters or
// fewer counts half ("IS COME OVER TO", "THE LULL SLEEP SPRAY"); a chunk ends at punctuation (the script's or what was
// heard: "MY FILES," / "SO IN THIS CASE,"), at a part's end, and at a pause over 0.7 s.
// every word counts as one (live, clean_subtitle at 4: "to do is come", "So in this case")
const weight = () => 1;
// A long unscripted run in a note is cut at a word to fit 100 characters (live: "...to hold to take a..." for a
// talking clip, the same cut without the dots for a voiceover).
function clip100(words, dots) {
  words = words.map((w) => String(w).replace(/,/g, '')); // live's notes carry no commas ("hold to take a")
  const full = words.join(' '); if (full.length <= 100) return full;
  const room = dots ? 97 : 100; let out = '';
  for (const w of words) { const n = out ? `${out} ${w}` : w; if (n.length > room) break; out = n; }
  return dots ? `${out}...` : out;
}

function captionEvents(words, look, end, quiet = []) {
  // A silence of 0.2 s or more in the ad's own sound is a break (live's recogniser hears the pause). Each silence breaks
  // once: after a word with a comma or full stop within 0.5 s of it, else at the word gap nearest it (whisper often
  // stretches the next word over the pause, so word times alone put it in the wrong place).
  const breakBefore = new Set();
  for (const [a, b] of quiet) {
    const m = (a + b) / 2; let best = -1; let bestD = Infinity;
    for (let i = 1; i < words.length; i++) {
      const p = words[i - 1]; const x = words[i];
      const punct = /[,.;:!?]$/.test(p.w) || /[,.;:!?]$/.test(p.punct || '');
      const d = punct && Math.abs(p.e - a) <= 0.5 ? -1 : Math.abs((p.e + x.s) / 2 - m);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best > 0 && (bestD < 0 || bestD <= 0.4)) breakBefore.add(best);
  }
  const hush = (p, x) => breakBefore.has(words.indexOf(x));
  const per = look.words || 3; const ev = []; const layer = [];
  const chunks = []; let cur = []; let count = 0;
  for (const x of words) {
    const prev = cur[cur.length - 1];
    // live breaks at a sentence's end and at a pause, but not at a comma said without a pause ("Okay, so this")
    const gap = prev ? x.s - prev.e : 0; const end = prev && (/[.!?]$/.test(prev.w) || /[.!?]$/.test(prev.punct || ''));
    const comma = prev && (/[,;:]$/.test(prev.w) || /[,;:]$/.test(prev.punct || '')) && gap > 0.15;
    const stop = prev && (x.part !== prev.part || end || comma || gap > 0.7 || hush(prev, x) || count + weight(x.w) > per);
    if (cur.length && stop) { chunks.push(cur); cur = []; count = 0; }
    cur.push(x); count += weight(x.w);
  }
  if (cur.length) chunks.push(cur);
  // a phrase's last word never stands alone: it joins the chunk before it (live, 4 a time: "drag in a product image")
  for (let ci = chunks.length - 1; ci >= 1; ci--) {
    const c = chunks[ci]; const p = chunks[ci - 1]; const last = p[p.length - 1];
    if (per > 1 && c.length === 1 && c[0].part === last.part && !/[.!?]$/.test(last.w) && !/[.!?]$/.test(last.punct || '') && !((/[,;:]$/.test(last.w) || /[,;:]$/.test(last.punct || '')) && c[0].s - last.e > 0.15) && c[0].s - last.e <= 0.7 && !hush(last, c[0])) { p.push(c[0]); chunks.splice(ci, 1); }
  }
  // live shows captions without commas and full stops
  const show = (x) => String(x.w).replace(/[,.;:]+$/, '');
  // Where the words sit: live centres the capitals a little above y (9.5 px at size 58, yellow_word); a boxed look's
  // words sit in a box centred just below y (white pill at 0.72, size 54: box centre 1387, words 1380).
  const boxed = Boolean(look.box);
  const yy = look.y ?? 0.7;
  // Measured on all 8 looks: capitals sit 0.16 x the size above y (yellow_word), mixed case is centred on y (clean
  // subtitle, soft shadow, karaoke, word pill), one word at a time sits 0.385 x the size above y (one_word).
  const caps = look.uppercase || assFontFor(look.font).caps;
  const cx = W * (look.x ?? 0.5); const ty = H * yy + (boxed ? 0.01 : (look.words === 1 ? -0.385 : caps ? -0.16 : 0)) * look.size;
  ev.chunks = [];
  for (const [ci, chunk] of chunks.entries()) {
    const nextS = chunks[ci + 1]?.[0].s ?? end;
    const until = Math.min(nextS, chunk[chunk.length - 1].e + 0.6);
    const words = chunk.map((x) => upper(look, show(x)));
    layer.push({ s: chunk[0].s, e: until, text: chunk.map(show).join(' ') });
    const subs = chunk.map((cw, k) => ({ k, s: k === 0 ? chunk[0].s : cw.s, e: k === chunk.length - 1 ? until : chunk[k + 1].s }));
    ev.chunks.push({ s: chunk[0].s, e: until, words, subs, cx, ty });
    const base = lookTags(look, { x: look.x ?? 0.5, y: yy, dy: ty - H * yy });
    // The soft shadow is its own blurred layer under sharp words (live's letters stay crisp; libass blurs the letters
    // themselves when the blur is on the words' own event).
    if (look.soft_shadow) {
      const sh = look.soft_shadow; const a = `&H${hex2(1 - sh.opacity)}&`;
      const tags = lookTags({ ...look, pop: look.pop }, { x: look.x ?? 0.5, y: yy, dy: ty - H * yy + sh.offset });
      ev.push({ s: chunk[0].s, e: until, layer: 0, style: 'Cap', text: `{${tags}\\bord${sh.spread}\\blur${(sh.blur / 2).toFixed(1)}\\shad0\\1c&H000000&\\3c&H000000&\\1a${a}\\3a${a}}${esc(words.join(' '))}` });
    }
    const hl = look.highlight || look.highlight_box?.color || look.fill;
    if (!hl) { ev.push({ s: chunk[0].s, e: until, layer: 2, style: 'Cap', text: `{${base}}${esc(words.join(' '))}` }); continue; }
    for (const { k, s, e } of subs) {
      const text = words.map((w0, q) => {
        const word = esc(w0);
        if (q === k && look.highlight) return `{\\c${assColor(look.highlight)}}${word}{\\c${assColor(look.color)}}`;
        if (q === k && look.highlight_box) return `{\\c${assColor(look.highlight_box.text)}}${word}{\\c${assColor(look.color)}}`;
        if (q > k && look.fill) return `{\\alpha&H${hex2(1 - look.fill.upcoming)}&}${word}{\\alpha&H00&}`;
        return word;
      }).join(' ');
      ev.push({ s, e, layer: 2, style: 'Cap', text: `{${base}}${text}` });
    }
  }
  ev.layer = layer;
  return ev;
}

// The boxes of boxed looks and the word pill's box behind the spoken word, as rounded shapes under the words.
// Measured on live: a pill is 1.315 x the size tall with 0.37 x the size each side, centred 0.095 x the size below y.
async function captionBoxes(ev, look) {
  if (!look.box && !look.highlight_box) return [];
  const f = assFontFor(look.font); const em = look.size * (f.em || 1);
  const texts = [];
  for (const c of ev.chunks) { texts.push(c.words.join(' ')); if (look.highlight_box) c.words.forEach((_, k) => { texts.push(c.words.slice(0, k).join(' ') + (k ? ' ' : '')); texts.push(c.words[k]); }); }
  const [widths] = await measureText([{ font: f.file, em, texts }]);
  let i = 0; const out = [];
  for (const c of ev.chunks) {
    const total = widths[i++];
    if (look.box) {
      const h = 1.315 * look.size; const pad = 0.37 * look.size; const cy = H * (look.y ?? 0.7) + 0.095 * look.size;
      out.push(roundRect(c.cx - total / 2 - pad, cy - h / 2, total + 2 * pad, h, look.radius ?? 18, look.box.color, look.box.opacity ?? 1, c.s, c.e, 1));
    }
    if (look.highlight_box) {
      const parts = c.words.map(() => { const pre = widths[i++]; const ww = widths[i++]; return { pre, ww }; });
      for (const sub of c.subs) {
        const { pre, ww } = parts[sub.k];
        const h = 1.23 * look.size; const pad = 0.2 * look.size; const x0 = c.cx - total / 2 + pre;
        out.push(roundRect(x0 - pad, c.ty - h / 2 + 0.04 * look.size, ww + 2 * pad, h, look.radius ?? 14, look.highlight_box.color, 1, sub.s, sub.e, 1));
      }
    }
  }
  return out;
}

// ---- cards: hook text and text stickers, drawn by cards.py with a rounded box per line (live's look) ----
const PY = [process.env.CS_PYTHON, path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '.venv', 'Scripts', 'python.exe'), 'C:/Users/YOUR_USER/AppData/Local/hermes/hermes-agent/venv/Scripts/python.exe'].find((p) => p && fs.existsSync(p)) || 'python';
const HERE_R = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
function measureText(measure) {
  return new Promise((resolve, reject) => {
    const p = execFile(PY, [path.join(HERE_R, 'cards.py')], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 }, (e, out, err) => (e ? reject(new Error(`measure: ${String(err || e.message).slice(-300)}`)) : resolve(JSON.parse(out))));
    p.stdin.end(JSON.stringify({ measure }));
  });
}
function drawCards(cards) {
  if (!cards.length) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    const p = execFile(PY, [path.join(HERE_R, 'cards.py')], { timeout: 120000, maxBuffer: 16 * 1024 * 1024 }, (e, out, err) => (e ? reject(new Error(`cards: ${String(err || e.message).slice(-300)}`)) : resolve(JSON.parse(out))));
    p.stdin.end(JSON.stringify({ cards }));
  });
}
// A look as a card. Measured on live's renders (verify/looks): the box is 1.375 x the look's size tall whatever the
// font, its sides 0.44 x the size from the words, lines 1.10 x the size apart (boxes of a wrapped hook overlap), and
// the words get a synthetic bold of 0.04 x the size (libass bolding the font, 1 px a side at size 50).
function cardFor(look, text, out) {
  const f = assFontFor(look.font);
  return { out, text, font: f.file, em: look.size * (f.em || 1), color: look.color, uppercase: look.uppercase || f.caps, x: look.x ?? 0.5, y: look.y ?? 0.5,
    width: look.width ?? 0.89, box: look.box || null, outline: look.outline || null, pad_x: look.size * 0.44, box_h: look.size * 1.375,
    line_step: look.size * 1.10, radius: look.size * 0.3, faux: look.size * 0.04 };
}

// ---- the render ----
export function createRenderer({ S, stt, log = console.log }) {
  const work = (id) => { const d = path.join(S.FILES, 'render', id); fs.mkdirSync(d, { recursive: true }); return d; };

  async function words(asset) {
    if (asset.transcript?.words) return asset.transcript.words;
    const r = await stt.transcribe(S.filePath(asset.url));
    asset.transcript = r.ok ? { words: r.words, duration: r.duration } : null; S.save();
    if (!r.ok) throw new Error(`"${asset.name}" could not be transcribed: ${r.error}`);
    return r.words;
  }

  // One normalised piece: 1080x1920 at 30 fps with a stereo track, cut, sped up, zoomed and flashed as asked.
  async function piece(dir, i, { file, kind, from = 0, to = null, speed = 1, punch = false, flash = false, mute = false, hold = null }) {
    const out = path.join(dir, `p${String(i).padStart(4, '0')}.mp4`);
    const vf = [`scale=${W}:${H}:force_original_aspect_ratio=increase`, `crop=${W}:${H}`];
    if (punch) vf.push(`scale=${Math.round(W * 1.15)}:${Math.round(H * 1.15)}`, `crop=${W}:${H}`);
    vf.push(`fps=${FPS}`, 'setsar=1');
    if (speed !== 1) vf.push(`setpts=PTS/${speed}`);
    const len = (to - from) / speed;
    if (hold) vf.push(`tpad=stop_mode=clone:stop_duration=${hold.toFixed(3)}`);
    if (flash) vf.push('fade=t=in:st=0:d=0.18:color=white');
    vf.push('format=yuv420p');
    const args = kind === 'image' ? ['-loop', '1', '-t', len.toFixed(3), '-i', file] : ['-ss', from.toFixed(3), '-t', (to - from).toFixed(3), '-i', file];
    const p = kind === 'image' ? null : await probe(file);
    const silent = mute || kind === 'image' || !p?.hasAudio;
    if (silent) args.push('-f', 'lavfi', '-t', (len + (hold || 0)).toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
    const af = silent ? '[1:a]anull[a]' : `[0:a]aresample=48000,aformat=channel_layouts=stereo${speed !== 1 ? `,atempo=${speed}` : ''}${hold ? `,apad=pad_dur=${hold.toFixed(3)}` : ''}[a]`;
    await ff([...args, '-filter_complex', `[0:v]${vf.join(',')}[v];${af}`, '-map', '[v]', '-map', '[a]', '-t', (len + (hold || 0)).toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', out]);
    return out;
  }
  const concat = async (dir, files, out) => {
    const list = path.join(dir, `${path.basename(out)}.txt`);
    fs.writeFileSync(list, files.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'));
    await ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out]);
    return out;
  };

  // A moment on the finished ad → seconds.
  function momentAt(m, cap, total, partStarts) {
    if (!m) return null;
    if (m.at_s != null) return Math.min(total, m.at_s);
    if (m.from_end_s != null) return Math.max(0, total - m.from_end_s);
    const want = tokens(m.after_words).map(norm);
    const pool = m.part != null ? cap.filter((x) => x.part === m.part) : cap;
    let seen = 0;
    for (let i = 0; i + want.length <= pool.length; i++) {
      // live starts the moment as the phrase begins (measured: an overlay "after brand details" appears with "brand")
      if (want.every((w, k) => norm(pool[i + k].w) === w)) { seen++; if (seen === (m.occurrence || 1)) return pool[i].s; }
    }
    throw new Error(`"${m.after_words}" is never said${m.occurrence > 1 ? ` ${m.occurrence} times` : ''} in this ad`);
  }

  async function render({ id, ad, shared, bin }) {
    await fontsReady();
    const dir = work(id);
    const asset = (name) => bin.find((b) => b.name.toLowerCase() === String(name).toLowerCase());
    const pieces = []; const cap = []; const clips = []; const notes = []; const partStarts = [];
    let t = 0;

    if (!ad.master) {
      // Speech-led: each part's talking clips, cut on their words.
      for (const [pi, part] of ad.parts.entries()) {
        partStarts.push(t);
        const partHeard = [];
        let k = 0;
        const clipWords = [];
        for (const name of part.clips) { const a = asset(name); clipWords.push({ a, wds: await words(a) }); }
        for (const [ci, { a, wds: allW }] of clipWords.entries()) {
          const file = S.filePath(a.url); const p = await probe(file);
          const dur = p.duration;
          const wds = allW;
          let spans = part.cut === false ? [[0, dur]] : part.cut === 'edges' ? (wds.length ? [[Math.max(0, wds[0].s - 0.35), Math.min(dur, wds[wds.length - 1].e + 0.9)]] : [[0, dur]]) : await soundSpans(file, dur, wds);
          spans = subtractCuts(spans, (shared.cuts || []).filter((c) => c.clip.toLowerCase() === a.name.toLowerCase()));
          // auto: live plays a cut talking clip at 1.05 (every word of talk1 and T1 lands at its source time / 1.05)
          const speed = part.speed === 'auto' ? (part.cut === true && wds.length ? 1.05 : 1) : Number(part.speed);
          // each heard word goes to the kept piece it overlaps most, clamped into it (a word whisper stretched over a
          // cut pause would otherwise fall in no piece and vanish from the captions)
          const home = allW.map((x) => { let bi = -1; let bo = 0; spans.forEach(([s0, e0], si) => { const o = Math.min(e0, x.e) - Math.max(s0, x.s); if (o > bo) { bo = o; bi = si; } }); return bi; });
          for (const [si, [s, e]] of spans.entries()) {
            const f = await piece(dir, pieces.length, { file, kind: 'video', from: s, to: e, speed, punch: part.punch && k % 2 === 1, flash: part.flash && k === 0 });
            pieces.push(f);
            allW.forEach((x, wi) => { if (home[wi] !== si) return; const xs = Math.max(s, x.s); const xe = Math.max(xs + 0.05, Math.min(e, x.e)); partHeard.push({ w: x.w, s: t + (xs - s) / speed, e: t + (xe - s) / speed }); });
            clips.push({ name: a.name, s: t, e: t + (e - s) / speed });
            t += (e - s) / speed; k++;
          }
        }
        const al = alignScript(partHeard, part.script, shared.caption_fix);
        // live's notes: with two or more parts the first is the hook; a lone part is "Part 1"
        const label = pi === 0 && ad.parts.length > 1 ? 'Hook' : `Part ${pi + 1}`;
        for (const run of al.extra) notes.push(`${label}: "${clip100(run, true)}" is not in the script and was kept. If it is a line the AI added, tell the user; only they decide to cut it`);
        if (al.differ.length) notes.push(`${label}: captions set to the script's words: ${al.differ.map(([h, w]) => `"${h}" to "${w}"`).join(', ')}`);
        if (al.missing.length) notes.push(`${label}: "${al.missing.join(' ')}" is in the script but was not heard, so its caption is timed between its neighbours`);
        for (const x of al.words) cap.push({ ...x, part: pi });
      }
    } else {
      // Audio-led: the master sets the length; the shots are laid over it, each until the next.
      const m = asset(ad.master.asset); const file = S.filePath(m.url); const p = await probe(file);
      const wds = await words(m);
      let spans = [[0, p.duration]];
      if (ad.master.kind === 'voiceover' && ad.master.trim !== false && wds.length) {
        // pauses over 0.35 s are tightened to 0.2 s (live's voiceover ad came out tighter than 0.45 → 0.25)
        spans = []; let s = Math.max(0, wds[0].s - 0.08);
        for (let i = 1; i < wds.length; i++) if (wds[i].s - wds[i - 1].e > 0.35) { spans.push([s, wds[i - 1].e + 0.1]); s = wds[i].s - 0.1; }
        spans.push([s, Math.min(p.duration, wds[wds.length - 1].e + 0.4)]);
      }
      const parts = []; const heard = [];
      const homeM = wds.map((x) => { let bi = -1; let bo = 0; spans.forEach(([s0, e0], si) => { const o = Math.min(e0, x.e) - Math.max(s0, x.s); if (o > bo) { bo = o; bi = si; } }); return bi; });
      for (const [si, [s, e]] of spans.entries()) {
        const out = path.join(dir, `m${parts.length}.wav`);
        await ff(['-ss', s.toFixed(3), '-t', (e - s).toFixed(3), '-i', file, '-vn', '-ac', '2', '-ar', '48000', out]);
        wds.forEach((x, wi) => { if (homeM[wi] !== si) return; const xs = Math.max(s, x.s); const xe = Math.max(xs + 0.05, Math.min(e, x.e)); heard.push({ w: x.w, s: t + (xs - s), e: t + (xe - s) }); });
        parts.push(out); t += e - s;
      }
      const masterWav = path.join(dir, 'master.wav');
      await ff([...parts.flatMap((f) => ['-i', f]), '-filter_complex', `${parts.map((_, i) => `[${i}:a]`).join('')}concat=n=${parts.length}:v=0:a=1,volume=${ad.master.volume_db}dB[a]`, '-map', '[a]', masterWav]);
      const al = alignScript(heard, ad.master.script, shared.caption_fix);
      const label = ad.master.kind === 'song' ? 'Song' : 'Voiceover';
      if (al.differ.length) notes.push(`${label}: captions set to the script's words: ${al.differ.map(([h, w]) => `"${h}" to "${w}"`).join(', ')}`);
      for (const run of al.extra) notes.push(`${label}: "${clip100(run.map(bare), false)}" is not in the script, so its caption shows what was heard`);
      if (al.missing.length) notes.push(`${label}: "${al.missing.join(' ')}" is in the script but was not heard, so its caption is timed between its neighbours`);
      for (const x of al.words) cap.push({ ...x, part: 0 });
      partStarts.push(0);
      const total = t;
      const starts = ad.shots.map((sh) => momentAt(sh.start, cap, total, partStarts));
      for (const [i, sh] of ad.shots.entries()) {
        const s = starts[i]; const e = i + 1 < starts.length ? starts[i + 1] : total;
        if (e - s < 0.05) continue;
        const a = asset(sh.clip); const file = S.filePath(a.url);
        const len = e - s;
        let to = sh.from_s + len; let hold = null;
        if (a.kind === 'video') { const pp = await probe(file); if (to > pp.duration) { hold = to - pp.duration; to = pp.duration; } }
        pieces.push(await piece(dir, pieces.length, { file, kind: a.kind, from: sh.from_s, to: a.kind === 'image' ? sh.from_s + len : to, punch: sh.punch, flash: sh.flash, mute: true, hold }));
        clips.push({ name: a.name, s, e });
      }
      pieces.masterWav = masterWav;
    }

    const total = t;
    const base = await concat(dir, pieces, path.join(dir, 'base.mp4'));
    // ---- stems ----
    const stems = {};
    stems.main = path.join(dir, 'main.wav');
    if (pieces.masterWav) fs.copyFileSync(pieces.masterWav, stems.main);
    else await ff(['-i', base, '-vn', '-ac', '2', '-ar', '48000', stems.main]);
    if (shared.music) {
      const mf = S.filePath(asset(shared.music.asset).url);
      stems.music = path.join(dir, 'music.wav');
      await ff(['-stream_loop', '-1', '-i', mf, '-t', total.toFixed(3), '-af', `volume=${shared.music.volume_db}dB,afade=t=out:st=${Math.max(0, total - 1.5).toFixed(2)}:d=1.5`, '-ac', '2', '-ar', '48000', stems.music]);
    }
    const soundLayers = [];
    if (ad.sounds.length) {
      stems.sounds = path.join(dir, 'sounds.wav');
      const ins = []; const fl = [];
      ad.sounds.forEach((x, i) => {
        const at = momentAt(x.start, cap, total, partStarts);
        ins.push('-i', S.filePath(asset(x.asset).url));
        fl.push(`[${i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${x.volume_db}dB,adelay=${Math.round(at * 1000)}|${Math.round(at * 1000)}[s${i}]`);
        soundLayers.push({ name: x.asset, s: at, e: Math.min(total, at + 2) });
      });
      await ff(['-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo', ...ins, '-filter_complex', `${fl.join(';')};[0:a]${ad.sounds.map((_, i) => `[s${i}]`).join('')}amix=inputs=${ad.sounds.length + 1}:normalize=0:duration=first[a]`, '-map', '[a]', stems.sounds]);
    }

    // ---- picture: grade, overlays, then the text layer (captions, hook, texts) ----
    const grade = ad.grade ?? shared.grade ?? true;
    const ins = ['-i', base]; const fl = []; let cur = '[0:v]'; let n = 1;
    // Live's realism grade, fitted on its graded and ungraded renders of the same frames (verify/t1): a colour matrix
    // (less saturation and contrast, lifted blacks, softer highlights, warmer) and a slight softening.
    const gradeF = 'format=rgba,colorchannelmixer=rr=0.6022:rg=0.1655:rb=0.0507:ra=0.0616:gr=0.0457:gg=0.7371:gb=0.0351:ga=0.0663:br=0.0119:bg=0.3183:bb=0.4913:ba=0.0534,format=yuv420p,gblur=sigma=0.65';
    const overlayLayers = [];
    const below = ad.overlays.filter((o) => !o.above_grade); const above = ad.overlays.filter((o) => o.above_grade);
    const addOverlays = (list) => {
      for (const o of list) {
        const s = momentAt(o.start, cap, total, partStarts); const e = o.until ? momentAt(o.until, cap, total, partStarts) : Math.min(total, s + o.duration_s);
        const file = S.filePath(asset(o.asset).url);
        if (o.kind === 'image') ins.push('-loop', '1', '-t', total.toFixed(3), '-i', file); else ins.push('-stream_loop', '-1', '-i', file);
        const lbl = `ov${n}`;
        if (o.fit === 'full') fl.push(`[${n}:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setpts=PTS-STARTPTS+${s.toFixed(3)}/TB[${lbl}]`);
        else fl.push(`[${n}:v]scale=${Math.round(W * o.width)}:-2,setpts=PTS-STARTPTS+${s.toFixed(3)}/TB[${lbl}]`);
        const pos = o.fit === 'full' ? '0:0' : `${Math.round(W * o.x)}-w/2:${Math.round(H * o.y)}-h/2`;
        fl.push(`${cur}[${lbl}]overlay=${pos}:enable='between(t,${s.toFixed(3)},${e.toFixed(3)})':eof_action=pass[v${n}]`);
        cur = `[v${n}]`; n++;
        overlayLayers.push({ name: o.asset, s, e });
      }
    };
    addOverlays(below);
    if (grade) { fl.push(`${cur}${gradeF}[vg]`); cur = '[vg]'; }
    addOverlays(above);

    const events = []; const capLayer = []; const textLayer = [];
    const styles = [];
    if (shared.captions) {
      styles.push(styleLine('Cap', shared.captions));
      const quiet = (await silences(stems.main)).filter(([a, b]) => b - a >= 0.2);
      const ce = captionEvents(cap, shared.captions, total, quiet);
      for (const e of ce) events.push(e);
      events.push(...await captionBoxes(ce, shared.captions));
      capLayer.push(...ce.layer);
    }
    const cards = [];
    if (ad.hook_text) {
      const until = ad.hook_until ? momentAt(ad.hook_until, cap, total, partStarts) : (partStarts[1] ?? Math.min(total, 3));
      cards.push({ ...cardFor(shared.hook_look, ad.hook_text, path.join(dir, 'card-hook.png')), s: 0, e: until });
      textLayer.push({ s: 0, e: until, text: ad.hook_text });
    }
    ad.texts.forEach((tx, i) => {
      const s = momentAt(tx.start, cap, total, partStarts); const e = tx.until ? momentAt(tx.until, cap, total, partStarts) : Math.min(total, s + tx.duration_s);
      cards.push({ ...cardFor(tx.look, tx.text, path.join(dir, `card-${i}.png`)), s, e });
      textLayer.push({ s, e, text: tx.text });
    });
    await drawCards(cards.map(({ s, e, ...c }) => c));
    for (const c of cards) {
      ins.push('-loop', '1', '-t', total.toFixed(3), '-i', c.out);
      fl.push(`${cur}[${n}:v]overlay=0:0:enable='between(t,${c.s.toFixed(3)},${c.e.toFixed(3)})'[v${n}]`);
      cur = `[v${n}]`; n++;
    }
    let vfinal = cur;
    if (events.length) {
      const ass = ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
        '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
        ...styles, '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
        ...events.map((e) => `Dialogue: ${e.layer ?? (e.style === 'Cap' ? 2 : 3)},${assTime(e.s)},${assTime(e.e)},${e.style},,0,0,0,,${e.text}`)].join('\n');
      fs.writeFileSync(path.join(dir, 'text.ass'), ass);
      const rel = (p) => path.relative(dir, p).replace(/\\/g, '/');
      fl.push(`${cur}ass=text.ass:fontsdir=${rel(FONT_DIR)}[vt]`); vfinal = '[vt]';
    }
    if (!fl.length) fl.push('[0:v]null[vt]'), (vfinal = '[vt]');
    const video = path.join(dir, 'video.mp4');
    await ff([...ins, '-filter_complex', fl.join(';'), '-map', vfinal, '-t', total.toFixed(3), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-an', video], dir);

    // ---- mix and mux ----
    const out = path.join(dir, 'ad.mp4');
    await mux(video, stems, out, total);
    const meta = await finishFiles(dir, out, stems, total);
    return { file: out, video, stems, duration: total, notes: notes.length ? notes.join(String.fromCharCode(10)) : null, layers: { duration_s: total, clips, main: { label: ad.master ? (ad.master.kind === 'song' ? 'Song' : 'Voiceover') : 'Voice', name: ad.master?.asset || null }, music: shared.music ? [{ name: shared.music.asset, s: 0, e: total }] : [], sounds: soundLayers, captions: capLayer, texts: textLayer, overlays: overlayLayers, ...meta } };
  }

  // The ad's sound: the stems mixed (with per-stem gain and spans for adjust_ad).
  async function mux(video, stems, out, total, gains = {}) {
    const names = STEMS.filter((k) => stems[k] && fs.existsSync(stems[k]));
    const ins = names.flatMap((k) => ['-i', stems[k]]);
    const fl = names.map((k, i) => `[${i + 1}:a]${volumeFilter(gains[k])}aresample=48000[${k}]`);
    fl.push(`${names.map((k) => `[${k}]`).join('')}amix=inputs=${names.length}:normalize=0:duration=longest${volumeFilter(gains.all, true)}[a]`);
    await ff(['-i', video, ...ins, '-filter_complex', fl.join(';'), '-map', '0:v', '-map', '[a]', '-t', total.toFixed(3), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]);
  }
  // [{db, from_s, to_s}] → volume filters (a span uses enable=between)
  const volumeFilter = (list, lead = false) => {
    const f = (list || []).map((g) => `volume=${g.db}dB${g.from_s != null ? `:enable='between(t,${g.from_s},${g.to_s ?? 99999})'` : ''}`).join(',');
    return f ? (lead ? `,${f}` : `${f},`) : '';
  };

  // Poster, thumbnail strip and waveform peaks (20 per second, 0-255 on a square-root scale) for the quick editor.
  async function finishFiles(dir, out, stems, total) {
    const poster = path.join(dir, 'poster.jpg');
    await ff(['-ss', Math.min(0.5, total / 2).toFixed(2), '-i', out, '-frames:v', '1', '-vf', 'scale=540:-2', '-q:v', '4', poster]);
    const every = Math.max(1, Math.round(total / 60)); const count = Math.max(1, Math.ceil(total / every)); const cols = Math.min(10, count); const rows = Math.ceil(count / cols);
    const strip = path.join(dir, 'strip.jpg');
    await ff(['-i', out, '-vf', `fps=1/${every},scale=90:160,tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '5', strip]);
    const peaks = {};
    for (const k of STEMS) if (stems[k]) peaks[k] = await peaksOf(stems[k], total);
    return { peaks, peaks_per_s: 20, strip: { cols, w: 90, h: 160, count, every_s: every } };
  }
  const peaksOf = (wav, total) => new Promise((resolve) => execFile('ffmpeg', ['-v', 'error', '-i', wav, '-ac', '1', '-ar', '2000', '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }, (e, so) => {
    if (e) return resolve(null);
    const per = 100; const n = Math.ceil(so.length / 2 / per); const outB = Buffer.alloc(n);
    for (let i = 0; i < n; i++) { let m = 0; for (let j = 0; j < per; j++) { const o = (i * per + j) * 2; if (o + 1 < so.length) m = Math.max(m, Math.abs(so.readInt16LE(o))); } outB[i] = Math.min(255, Math.round(Math.sqrt(m / 32768) * 255)); }
    resolve(outB.toString('base64'));
  }));

  // adjust_ad: volume changes remix the stems; cuts take spans out of the picture and every stem.
  async function adjust({ id, prev, ops }) {
    const dir = work(id);
    let video = prev.video; let stems = { ...prev.stems }; let total = prev.duration;
    const cuts = ops.filter((o) => o.type === 'cut').sort((a, b) => a.from_s - b.from_s);
    if (cuts.length) {
      const keep = []; let s = 0;
      for (const c of cuts) { if (c.from_s > s) keep.push([s, c.from_s]); s = Math.max(s, c.to_s); }
      if (s < total) keep.push([s, total]);
      const sel = keep.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join('+');
      const nv = path.join(dir, 'video.mp4');
      await ff(['-i', video, '-vf', `select='${sel}',setpts=N/FRAME_RATE/TB`, '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', nv]);
      video = nv;
      for (const k of STEMS) if (stems[k]) { const o = path.join(dir, `${k}.wav`); await ff(['-i', stems[k], '-af', `aselect='${sel}',asetpts=N/SR/TB`, o]); stems[k] = o; }
      total = keep.reduce((t2, [a, b]) => t2 + (b - a), 0);
    } else {
      for (const k of STEMS) if (stems[k]) { const o = path.join(dir, `${k}.wav`); fs.copyFileSync(stems[k], o); stems[k] = o; }
      const v = path.join(dir, 'video.mp4'); fs.copyFileSync(video, v); video = v;
    }
    const gains = {};
    for (const o of ops.filter((x) => x.type === 'volume')) (gains[o.target || 'all'] ||= []).push(o);
    // a stem's own volume is baked into its file, so the next adjust starts from what the person heard
    for (const k of STEMS) if (stems[k] && gains[k]) { const o = path.join(dir, `${k}.v.wav`); await ff(['-i', stems[k], '-af', volumeFilter(gains[k]).replace(/,$/, ''), o]); stems[k] = o; delete gains[k]; }
    if (gains.all) for (const k of STEMS) if (stems[k]) { const o = path.join(dir, `${k}.a.wav`); await ff(['-i', stems[k], '-af', volumeFilter(gains.all).replace(/,$/, ''), o]); stems[k] = o; }
    const out = path.join(dir, 'ad.mp4');
    await mux(video, stems, out, total);
    const meta = await finishFiles(dir, out, stems, total);
    return { file: out, video, stems, duration: total, meta };
  }

  return { render, adjust, probe };
}
