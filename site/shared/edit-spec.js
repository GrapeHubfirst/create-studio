// Video editing's shared rules (PRD create-studio-video-editing §9): what a bin takes, the caption and hook text
// looks, and the render spec Claude sends. The Worker checks with these; the browser shows the same limits.
import { FONTS } from './fonts.js';

export const LIMITS = {
  adsPerCall: 10, partsPerAd: 16, clipsPerPart: 80, overlaysPerAd: 60, binItems: 500, clipsPerCall: 120,
  // The one cap for every file that goes in (home_chat_revamp 6.3): 2 GB, read by every tab, the connector and the Home
  // chat, so no other file spells it. One request through Cloudflare stops at 100 MB, so a file over singleUploadBytes
  // goes up in partBytes pieces that R2 joins (multipart); smaller files stay one request.
  uploadBytes: 2 * 1024 * 1024 * 1024, singleUploadBytes: 95 * 1024 * 1024, partBytes: 50 * 1024 * 1024, uploadCapText: "2 GB",
  rendersPerDay: 50, inFlight: 20, scriptChars: 8000, hookChars: 120, noteChars: 4000, reeditChars: 2000,
  fixes: 50, cuts: 50, nameChars: 24, adNameChars: 40, projectChars: 80, shotsPerAd: 450, textsPerAd: 40, soundsPerAd: 40,
  textChars: 200, adSeconds: 900,
};

// What each upload becomes in the bin.
export const UPLOAD_KINDS = {
  'video/mp4': 'video', 'video/quicktime': 'video',
  'audio/mpeg': 'audio', 'audio/mp3': 'audio', 'audio/wav': 'audio', 'audio/x-wav': 'audio', 'audio/mp4': 'audio', 'audio/x-m4a': 'audio', 'audio/aac': 'audio',
  'image/png': 'image', 'image/jpeg': 'image', 'image/webp': 'image',
  'application/pdf': 'script', 'text/plain': 'script', 'text/markdown': 'script',
};
export const UPLOAD_EXT = {
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'text/markdown': 'md',
};
export const ACCEPT = Object.keys(UPLOAD_KINDS).join(',') + ',.mov,.m4a,.md,.txt';

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/;
export const validName = (s) => typeof s === 'string' && NAME_RE.test(s.trim());

// A bin name from a file name: "Suno Song (1).mp3" → "Suno Song 1".
export function nameFromFile(filename, taken = []) {
  let base = String(filename || 'File').replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9 _-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20) || 'File';
  if (!/^[A-Za-z0-9]/.test(base)) base = `F ${base}`.slice(0, 20);
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  let name = base; let n = 2;
  while (lower.has(name.toLowerCase())) name = `${base.slice(0, 20)} ${n++}`;
  return name;
}

// The per-ad switch on Make ads and Re-edit: Upscale (Christian's task, 2026-12-02). Off unless the person turns it on,
// so a request without it renders exactly as before. Kept in edit_requests.looks: upscale ('2k' or '4k') sends each
// finished ad through AD_UPSCALER at that size on the person's KIE key (worker/edits.js upscaleAd). Ads render at
// 1080x1920 already, so 1080p is not offered. The No Silence switch was taken out (D-171): the cutter already takes
// the pauses out, and an old request's no_silence is ignored.
export const AD_UPSCALER = 'kie-video-upscale';
export const AD_UPSCALE_SIZES = ['2k', '4k'];
export function switchLooks(looks) {
  const out = {};
  const up = looks?.upscale;
  if (up != null && up !== false && up !== '') {
    if (!AD_UPSCALE_SIZES.includes(up)) throw new Error('looks.upscale must be "2k" or "4k"');
    out.upscale = up;
  }
  return out;
}

// The editing styles the person can pick on Make ads (Christian, 2026-10-30). Each id is a recipe in
// worker/recipes.js, so the request tells their AI which recipe to read.
// Style ids that were renamed: an old request or Re-edit that names one still gets its recipe (UGC was split from
// Voiceover with B-roll on 2026-11-04, T-081).
export const STYLE_ALIASES = { 'ugc-voiceover-broll': 'voiceover-broll' };
export const EDIT_STYLES = [
  { id: 'animation', title: 'Animated', line: 'A cartoon or 3D world, one voice start to finish, a new picture every 2 seconds.' },
  // The two styles of 2026-11-30 (Christian, tasks T-281 and T-282), beside Animated as in the poster grid he approved:
  // drawn stills that slowly zoom and pan under a storyteller, and the Zack D Films blue studio walkthrough.
  { id: 'hand-drawn', title: 'Hand-drawn Stories', line: "Colored pencil drawings slowly zoom and pan as a storyteller explains it like you're five." },
  { id: '3d-explainer', title: '3D Explainer', line: 'Glossy 3D people on a blue studio, a fast narrator showing how the product works part by part.' },
  { id: 'authority', title: 'Authority figure', line: 'A doctor or expert names the problem, explains the cause, then recommends you.' },
  { id: 'drama', title: 'Drama', line: 'A movie-style story: someone gets humiliated, finds the product, gets the payoff.' },
  { id: 'podcast', title: 'Podcast & Interview', line: 'Host and guest on mics, cuts to whoever talks, proof pops up on screen.' },
  { id: 'singing', title: 'Singing', line: 'A song tells the whole story while animated scenes act out every line.' },
  { id: 'talking-head', title: 'Talking Head', line: 'One presenter talks to the lens, with B-roll, cut-outs and labels on every noun.' },
  { id: 'ugc', title: 'UGC', line: 'A real-looking customer films themselves on a phone: a demo, try-on, routine or story.' },
  { id: 'voiceover-broll', title: 'Voiceover with B-roll', line: 'One voice over a stream of clips that each show the line being said.' },
  { id: 'vsl', title: 'VSL', line: 'A full video sales letter: hook, story, cause, proof, offer, over B-roll.' },
  // A short viral organic product video (Christian, 2026-11-26, the Organic tab): a hook, the product working, a song.
  { id: 'organic', title: 'Organic', line: 'A short viral organic product video: a scroll stopping hook, the product working, a song.' },
  // A format none of the others fit (Christian, 2026-11-25): no house recipe, the winning ad or the description is the
  // guide. Last, as in the poster grid Christian approved on 2026-11-30: it has no look of its own, so no example clip.
  { id: 'other', title: 'Other', line: "A format none of these fit. Your AI agent copies the winning ad's own format as it is." },
];

// ---- Looks --------------------------------------------------------------------------------------

export const FONT_FAMILIES = FONTS.map((f) => f.family);
const SPEAKER = 'Prohibition Rough';
const SYSTEM = 'Metropolis Medium';

// The 8 caption looks Christian approved on 2026-11-04 (_admin/prds/create-studio-clean-captions/reference/looks.md
// has each one's clip). Poppins and Montserrat in the render image are their Bold weights.
const SOFT = { blur: 8, opacity: 0.85, spread: 4, offset: 2 };
export const LOOK_PRESETS = {
  caption: {
    clean_subtitle: { label: 'Clean subtitle', font: SYSTEM, size: 60, color: '#FFFFFF', outline: { color: '#000000', width: 2.5 }, shadow: 0, box: null, uppercase: false, y: 0.7, words: 4, pop: false },
    soft_shadow: { label: 'Soft shadow', font: 'Poppins', size: 62, color: '#FFFFFF', outline: null, shadow: 0, box: null, uppercase: false, y: 0.7, words: 3, pop: false, soft_shadow: SOFT },
    yellow_word: { label: 'Yellow word', font: 'Montserrat', size: 58, color: '#FFFFFF', outline: { color: '#000000', width: 3 }, shadow: 0, box: null, uppercase: true, y: 0.7, words: 3, highlight: '#FFD84D', pop: false },
    white_pill: { label: 'White pill', font: 'CapCut Sans Text Medium', size: 54, color: '#111111', outline: null, box: { color: '#FFFFFF', opacity: 1 }, uppercase: false, y: 0.72, words: 4, pop: false, radius: 18 },
    dark_pill: { label: 'Dark pill', font: 'CapCut Sans Text Medium', size: 54, color: '#FFFFFF', outline: null, box: { color: '#000000', opacity: 0.62 }, uppercase: false, y: 0.72, words: 4, pop: false, radius: 18 },
    word_pill: { label: 'Word pill', font: 'Poppins', size: 60, color: '#FFFFFF', outline: null, shadow: 0, box: null, uppercase: false, y: 0.7, words: 3, pop: false, soft_shadow: SOFT, highlight_box: { color: '#FFFFFF', text: '#111111' }, radius: 14 },
    karaoke_fill: { label: 'Karaoke fill', font: 'Poppins', size: 60, color: '#FFFFFF', outline: null, shadow: 0, box: null, uppercase: false, y: 0.7, words: 4, pop: false, soft_shadow: SOFT, fill: { upcoming: 0.6 } },
    one_word: { label: 'One word', font: 'Poppins', size: 88, color: '#FFFFFF', outline: { color: '#000000', width: 3 }, shadow: 0, box: null, uppercase: false, y: 0.68, words: 1, pop: false },
  },
  hook: {
    white_box: { label: 'White box', font: SYSTEM, size: 61, color: '#000000', outline: null, box: { color: '#FFFFFF', opacity: 1 }, uppercase: false, y: 0.5, pop: false },
    black_box: { label: 'Black box', font: SYSTEM, size: 61, color: '#FFFFFF', outline: null, box: { color: '#000000', opacity: 1 }, uppercase: false, y: 0.5, pop: false },
    speaker: { label: 'Speaker', font: SPEAKER, size: 88, color: '#FFFFFF', outline: { color: '#000000', width: 6 }, box: null, uppercase: false, y: 0.5, pop: false },
    ugc: { label: 'UGC', font: SYSTEM, size: 76, color: '#FFFFFF', outline: { color: '#000000', width: 6 }, box: null, uppercase: true, y: 0.5, pop: false },
    // TikTok's own caption look, for an organic video's one caption near the top: white, a thin black outline, 1 or 2 lines.
    tiktok: { label: 'TikTok', font: SYSTEM, size: 58, color: '#FFFFFF', outline: { color: '#000000', width: 3 }, box: null, uppercase: false, y: 0.16, width: 0.86, pop: false },
  },
};
// The 4 caption presets before 2026-11-04, kept so old ads' Re-edits and the concept recipes that name them still
// render: each one resolves to the new look nearest it. They are not in LOOK_PRESETS, so no picker or listing shows them.
export const CAPTION_ALIASES = { speaker: 'clean_subtitle', ugc: 'yellow_word', white_box: 'white_pill', black_box: 'dark_pill' };
const DEFAULT_PRESET = { caption: 'soft_shadow', hook: 'white_box' };
const HEX = /^#[0-9A-Fa-f]{6}$/;
const LOOK_KEYS = ['preset', 'font', 'size', 'color', 'outline', 'box', 'uppercase', 'y', 'pop', 'highlight', 'shadow', 'x', 'width', 'words',
  'soft_shadow', 'radius', 'highlight_box', 'fill'];
// Drawn only on captions (the render server's write_ass_next); hook text and text cards don't take them.
const CAPTION_ONLY = ['soft_shadow', 'radius', 'highlight_box', 'fill'];
// The fields every resolved look has. A look that names them all and no preset is a finished ad's stored look.
const WHOLE_KEYS = ['font', 'size', 'color', 'outline', 'box', 'uppercase', 'y', 'pop'];

// size is the em size in pixels for every font (the render server scales for each font's own height), so Speaker's 82
// is the 98 the approved CapCut match used with Prohibition, whose height is 1.2 em.
// A look as the render server takes it: the preset with every field the look sets on top. Throws a plain message.
export function resolveLook(look, which, at) {
  if (look == null) look = {};
  if (typeof look !== 'object' || Array.isArray(look)) throw new Error(`${at} must be a look object`);
  for (const k of Object.keys(look)) if (!LOOK_KEYS.includes(k)) throw new Error(`${at}.${k} is not a look field`);
  if (which !== 'caption') for (const k of CAPTION_ONLY) if (look[k] != null) throw new Error(`${at}.${k} is only for captions`);
  const presets = LOOK_PRESETS[which];
  let name = look.preset ?? DEFAULT_PRESET[which];
  if (which === 'caption' && CAPTION_ALIASES[name]) name = CAPTION_ALIASES[name];
  if (!Object.hasOwn(presets, name)) throw new Error(`${at}.preset must be one of ${Object.keys(presets).join(', ')}`);
  const { label, ...out } = structuredClone(presets[name]);
  // A Re-edit sends a finished ad's stored look back. One stored before looks kept their preset's name has every base
  // field and no preset, so it is taken as it stands: what it leaves out is off, not the default preset's. Without
  // this an old white pill look came back with the default's blurred shadow added. A look that names its preset
  // always gets the rest from it (the recipes send every base field with a preset and count on its shadow or corners).
  const whole = look.preset == null && WHOLE_KEYS.every((k) => k in look);
  if (whole) { for (const k of Object.keys(out)) if (!(k in look)) delete out[k]; }
  // Every other look keeps its preset's name, so sent back whole or with fields taken out it starts from the same preset.
  else out.preset = name;
  if (look.font != null) {
    const hit = FONTS.find((f) => f.family.toLowerCase() === String(look.font).toLowerCase() || f.label.toLowerCase() === String(look.font).toLowerCase());
    if (!hit) throw new Error(`${at}.font: ${look.font} is not one of the fonts. list_edit_looks has them`);
    out.font = hit.family;
  }
  if (look.size != null) { if (!(Number.isFinite(look.size) && look.size >= 40 && look.size <= 160)) throw new Error(`${at}.size must be 40 to 160`); out.size = look.size; }
  if (look.color != null) { if (!HEX.test(look.color)) throw new Error(`${at}.color must look like #FFFFFF`); out.color = look.color.toUpperCase(); }
  if (look.outline !== undefined) {
    if (look.outline === null) out.outline = null;
    else {
      const o = look.outline;
      if (typeof o !== 'object' || !HEX.test(o.color || '') || !(Number.isFinite(o.width) && o.width >= 0 && o.width <= 14)) throw new Error(`${at}.outline must be {color: "#000000", width: 0 to 14} or null`);
      out.outline = { color: o.color.toUpperCase(), width: o.width };
    }
  }
  if (look.box !== undefined) {
    if (look.box === null) out.box = null;
    else {
      const b = look.box;
      const opacity = b.opacity ?? 1;
      if (typeof b !== 'object' || !HEX.test(b.color || '') || !(Number.isFinite(opacity) && opacity >= 0 && opacity <= 1)) throw new Error(`${at}.box must be {color: "#FFFFFF", opacity: 0 to 1} or null`);
      out.box = { color: b.color.toUpperCase(), opacity };
    }
  }
  if (look.uppercase != null) out.uppercase = Boolean(look.uppercase);
  if (look.pop != null) out.pop = Boolean(look.pop);
  if (look.y != null) { if (!(Number.isFinite(look.y) && look.y >= 0.05 && look.y <= 0.95)) throw new Error(`${at}.y must be 0.05 (top) to 0.95 (bottom)`); out.y = look.y; }
  // The spoken word in another colour (karaoke), a drop shadow, and for text stickers a horizontal centre and width.
  if (look.highlight !== undefined) {
    if (look.highlight !== null && !HEX.test(look.highlight)) throw new Error(`${at}.highlight must look like #FAE00D or be null`);
    out.highlight = look.highlight ? look.highlight.toUpperCase() : null;
  }
  // words: how many words show at a time (1 to 7), apart from pop, which is only the scale-in animation.
  if (look.words != null) { if (!(Number.isInteger(look.words) && look.words >= 1 && look.words <= 7)) throw new Error(`${at}.words must be 1 to 7 words at a time`); out.words = look.words; }
  if (look.shadow != null) { if (!(Number.isFinite(look.shadow) && look.shadow >= 0 && look.shadow <= 8)) throw new Error(`${at}.shadow must be 0 to 8`); out.shadow = look.shadow; }
  if (look.x != null) { if (!(Number.isFinite(look.x) && look.x >= 0.05 && look.x <= 0.95)) throw new Error(`${at}.x must be 0.05 (left) to 0.95 (right)`); out.x = look.x; }
  if (look.width != null) { if (!(Number.isFinite(look.width) && look.width >= 0.2 && look.width <= 1)) throw new Error(`${at}.width must be 0.2 to 1 of the frame`); out.width = look.width; }
  // Caption looks (2026-11-04): a blurred shadow behind the words, rounded box corners, a rounded box behind the
  // spoken word, and the words still to come faded. An object is laid over the preset's (or these defaults), so
  // {soft_shadow: {blur: 12}} keeps the rest; null turns it off.
  const part = (k, fields, dflt, msg) => {
    if (look[k] === undefined) return;
    if (look[k] === null) { out[k] = null; return; }
    const bad = () => new Error(`${at}.${k} must be ${msg} or null`);
    if (!isObj(look[k]) || Object.keys(look[k]).some((f) => !(f in fields))) throw bad();
    const v = { ...dflt, ...(out[k] || {}), ...look[k] };
    for (const [f, ok] of Object.entries(fields)) if (!ok(v[f])) throw bad();
    out[k] = Object.fromEntries(Object.keys(fields).map((f) => [f, typeof v[f] === 'string' ? v[f].toUpperCase() : v[f]]));
  };
  const hex = (c) => typeof c === 'string' && HEX.test(c);
  part('soft_shadow', { blur: (n) => num(n, 0, 20), opacity: (n) => num(n, 0, 1), spread: (n) => num(n, 0, 12), offset: (n) => num(n, -20, 20) },
    SOFT, '{blur: 0 to 20, opacity: 0 to 1, spread: 0 to 12, offset: -20 to 20}');
  part('highlight_box', { color: hex, text: hex }, { color: '#FFFFFF', text: '#111111' }, '{color: "#FFFFFF", text: "#111111"} (the box and the spoken word)');
  part('fill', { upcoming: (n) => num(n, 0, 1) }, { upcoming: 0.6 }, '{upcoming: 0 to 1} (how solid the words still to come are; 0.6 is faded)');
  // radius: the corner radius in pixels of the caption box and the spoken word's box. null takes the default
  // (a square caption box; the spoken word's box keeps its own rounding).
  if (look.radius !== undefined) {
    if (look.radius === null) delete out.radius;
    else if (!num(look.radius, 0, 60)) throw new Error(`${at}.radius must be 0 to 60 pixels or null`);
    else out.radius = look.radius;
  }
  return out;
}

// ---- The render spec ------------------------------------------------------------------------------

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const SPEEDS = ['auto', 1, 1.05, 1.1];
const num = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
// An optional list: none is an empty list, and anything else that is not a list is named in plain words.
const list = (v, at) => { if (!v) return []; if (!Array.isArray(v)) throw new Error(`${at} must be a list`); return v; };

// A moment on the finished ad: when a phrase is said, a time, or seconds before the end.
function checkMoment(m, at, parts, { optional = false } = {}) {
  if (m == null && optional) return null;
  if (isObj(m) && typeof m.after_words === 'string' && m.after_words.trim()) {
    if (m.part != null && !(Number.isInteger(m.part) && m.part >= 0 && m.part < parts)) throw new Error(`${at}.part must be a part index of this ad`);
    if (m.occurrence != null && !(Number.isInteger(m.occurrence) && m.occurrence >= 1 && m.occurrence <= 50)) throw new Error(`${at}.occurrence must be 1 to 50`);
    return { after_words: m.after_words.trim(), part: m.part ?? null, occurrence: m.occurrence ?? 1 };
  }
  // The start of one part on the finished ad (2026-11-26, Organic): a caption or the song's drop on a clip's first frame.
  if (isObj(m) && m.part_start != null) {
    if (!(Number.isInteger(m.part_start) && m.part_start >= 0 && m.part_start < parts)) throw new Error(`${at}.part_start must be a part index of this ad`);
    return { part_start: m.part_start };
  }
  if (isObj(m) && num(m.at_s, 0, 3600)) return { at_s: m.at_s };
  if (isObj(m) && num(m.from_end_s, 0.01, 3600)) return { from_end_s: m.from_end_s };
  throw new Error(`${at} must be {after_words: "...", occurrence?}, {part_start: part index}, {at_s: seconds} or {from_end_s: seconds}`);
}

// A still picture's slow move (2026-11-30, the Hand-drawn Stories guide, measured on its winners): one zoom or one pan
// spread evenly over the whole shot, centered. Zoom in grows the picture from 1 to scale, zoom out from scale to 1. A
// pan holds the picture at scale and moves the view distance times the frame's width (left, right) or height (up,
// down) in that direction, so "right" slides the picture left; the distance can be at most scale minus 1, or the
// picture's edge would show. The winners: about 5 to 6% zoom and 4 to 4.75% pan a shot, so the defaults are 1.06 and 0.045.
// The shapes a finished ad renders at (2026-12-02), as width:height. 9:16 (1080x1920) is every ad before; the others
// keep 1080 pixels on their short side (render/edit.py SIZES).
export const AD_RATIOS = ['9:16', '4:5', '1:1', '16:9'];

export const MOVE = { scale: 1.06, distance: 0.045, scaleMin: 1.01, scaleMax: 1.3, distanceMin: 0.005, distanceMax: 0.3 };
const ZOOMS = ['in', 'out'];
const PANS = ['left', 'right', 'up', 'down'];
function checkMove(m, at, kind) {
  if (m == null) return null;
  const how = `${at} must be {zoom: "in"|"out", scale?} or {pan: "left"|"right"|"up"|"down", distance?, scale?}`;
  if (!isObj(m)) throw new Error(how);
  if (kind !== 'image') throw new Error(`${at} is for a still picture (an image shot). A video shot moves on its own`);
  if ((m.zoom != null) === (m.pan != null)) throw new Error(how);
  const scale = m.scale ?? MOVE.scale;
  if (!num(scale, MOVE.scaleMin, MOVE.scaleMax)) throw new Error(`${at}.scale must be ${MOVE.scaleMin} to ${MOVE.scaleMax} (1.06 is a 6% zoom)`);
  if (m.zoom != null) {
    if (!ZOOMS.includes(m.zoom)) throw new Error(`${at}.zoom must be "in" or "out"`);
    return { zoom: m.zoom, scale };
  }
  if (!PANS.includes(m.pan)) throw new Error(`${at}.pan must be "left", "right", "up" or "down"`);
  const distance = m.distance ?? MOVE.distance;
  if (!num(distance, MOVE.distanceMin, MOVE.distanceMax)) throw new Error(`${at}.distance must be ${MOVE.distanceMin} to ${MOVE.distanceMax} of the frame`);
  if (distance > scale - 1 + 1e-9) throw new Error(`${at}.distance can be at most scale minus 1 (${+(scale - 1).toFixed(3)} at scale ${scale}), or the picture's edge shows. Raise scale or lower distance`);
  return { pan: m.pan, distance, scale };
}

// Checks a render spec against the project's active bin ([{name, kind}]). Returns {ads, shared} with every look
// resolved and every name matched to its bin item, or throws Error with the first problem in plain words.
// An ad is either speech-led (parts of talking clips, each cut like capcut-ad-edit) or audio-led (master: a
// voiceover or a song sets the length and the captions, and shots of muted clips are laid over it).
export function checkSpec(spec, bin, { reedit = false } = {}) {
  if (!isObj(spec)) throw new Error('The spec must be an object');
  const byName = new Map(bin.map((b) => [b.name.toLowerCase(), b]));
  const item = (name, at, kinds) => {
    const b = typeof name === 'string' ? byName.get(name.trim().toLowerCase()) : null;
    if (!b) throw new Error(`${at}: "${name}" is not in this project's bin`);
    if (kinds && !kinds.includes(b.kind)) throw new Error(`${at}: "${b.name}" is ${b.kind === 'audio' ? 'audio' : `a ${b.kind}`}, not ${kinds.join(' or ')}`);
    return b;
  };
  const ads = spec.ads;
  if (!Array.isArray(ads) || !ads.length) throw new Error('ads needs at least one ad');
  if (reedit && ads.length !== 1) throw new Error('A Re-edit makes exactly one ad');
  if (ads.length > LIMITS.adsPerCall) throw new Error(`At most ${LIMITS.adsPerCall} ads per render. Send the rest in another call`);
  const names = new Set();
  const outAds = ads.map((ad, ai) => {
    const at = `ads[${ai}]`;
    if (!isObj(ad)) throw new Error(`${at} must be an object`);
    const name = typeof ad.name === 'string' ? ad.name.trim() : '';
    if (!name || name.length > LIMITS.adNameChars) throw new Error(`${at}.name must be 1 to ${LIMITS.adNameChars} characters`);
    if (names.has(name.toLowerCase())) throw new Error(`Two ads are named "${name}". Give each its own name`);
    names.add(name.toLowerCase());

    let master = null; let shots = null; let parts = [];
    if (ad.master != null) {
      // Audio-led: the master track is the timeline.
      const m = ad.master;
      if (!isObj(m)) throw new Error(`${at}.master must be {asset, kind}`);
      const b = item(m.asset, `${at}.master.asset`, ['audio', 'video']);
      const kind = m.kind ?? 'voiceover';
      if (!['voiceover', 'song'].includes(kind)) throw new Error(`${at}.master.kind must be "voiceover" or "song"`);
      const volume_db = m.volume_db ?? 0;
      if (!num(volume_db, -20, 6)) throw new Error(`${at}.master.volume_db must be -20 to 6`);
      if (m.script != null && (typeof m.script !== 'string' || m.script.length > LIMITS.scriptChars * 4)) throw new Error(`${at}.master.script must be text up to ${LIMITS.scriptChars * 4} characters`);
      master = { asset: b.name, kind, volume_db, script: m.script || null, trim: m.trim !== false };
      if (!Array.isArray(ad.shots) || !ad.shots.length || ad.shots.length > LIMITS.shotsPerAd) throw new Error(`${at}.shots needs 1 to ${LIMITS.shotsPerAd} shots over the master track`);
      shots = ad.shots.map((sh, si) => {
        const sat = `${at}.shots[${si}]`;
        if (!isObj(sh)) throw new Error(`${sat} must be {clip, start}`);
        const c = item(sh.clip, `${sat}.clip`, ['video', 'image']);
        const start = si === 0 ? { at_s: 0 } : checkMoment(sh.start, `${sat}.start`, 1);
        const from_s = sh.from_s ?? 0;
        if (!num(from_s, 0, 3600)) throw new Error(`${sat}.from_s must be seconds into the clip`);
        // move: a still picture's slow zoom or pan over its whole slot (checkMove); punch is a fixed crop, not a move.
        const move = checkMove(sh.move, `${sat}.move`, c.kind);
        if (move && sh.punch) throw new Error(`${sat} has a move, so it takes no punch (a fixed 115% crop)`);
        return { clip: c.name, kind: c.kind, start, from_s, punch: Boolean(sh.punch), flash: Boolean(sh.flash), ...(move ? { move } : {}) };
      });
      // A finished audio-led ad is stored with parts: [], so an empty list passes when its spec is sent back.
      if (ad.parts != null && !(Array.isArray(ad.parts) && !ad.parts.length)) throw new Error(`${at} has a master track, so it takes shots, not parts`);
    } else {
      if (!Array.isArray(ad.parts) || !ad.parts.length || ad.parts.length > LIMITS.partsPerAd) throw new Error(`${at}.parts needs 1 to ${LIMITS.partsPerAd} parts (or a master track with shots)`);
      parts = ad.parts.map((p, pi) => {
        const pat = `${at}.parts[${pi}]`;
        if (!isObj(p) || !Array.isArray(p.clips) || !p.clips.length || p.clips.length > LIMITS.clipsPerPart) throw new Error(`${pat}.clips needs 1 to ${LIMITS.clipsPerPart} clip names`);
        const clips = p.clips.map((c, ci) => item(c, `${pat}.clips[${ci}]`, ['video']).name);
        if (p.script != null && (typeof p.script !== 'string' || p.script.length > LIMITS.scriptChars)) throw new Error(`${pat}.script must be text up to ${LIMITS.scriptChars} characters`);
        const speed = p.speed ?? 'auto';
        if (!SPEEDS.includes(speed)) throw new Error(`${pat}.speed must be "auto", 1, 1.05 or 1.1`);
        // cut: false keeps every clip whole (wordless shots, reaction holds, acting pauses); cut: "edges" keeps each
        // clip whole between 0.35 s before its first word and 0.9 s after its last (the drama timing, 2026-11-10);
        // punch alternates a 115% zoom on every other piece; flash puts a white flash on the part's first frame.
        if (p.cut != null && p.cut !== true && p.cut !== false && p.cut !== 'edges') throw new Error(`${pat}.cut must be true, false or "edges"`);
        const cut = p.cut === 'edges' ? 'edges' : p.cut !== false;
        return { clips, script: p.script || null, speed, cut, punch: Boolean(p.punch), flash: Boolean(p.flash) };
      });
    }
    const n = parts.length || 1;
    let hook_text = null;
    if (ad.hook_text != null && ad.hook_text !== '') {
      if (typeof ad.hook_text !== 'string' || ad.hook_text.trim().length > LIMITS.hookChars) throw new Error(`${at}.hook_text must be text up to ${LIMITS.hookChars} characters`);
      hook_text = ad.hook_text.trim();
    }
    const hook_until = checkMoment(ad.hook_until, `${at}.hook_until`, n, { optional: true });
    const overlays = list(ad.overlays, `${at}.overlays`).map((o, oi) => {
      const oat = `${at}.overlays[${oi}]`;
      if (!isObj(o)) throw new Error(`${oat} must be an object`);
      const b = item(o.asset, `${oat}.asset`, ['image', 'video']);
      const fit = o.fit ?? 'full';
      if (!['full', 'card'].includes(fit)) throw new Error(`${oat}.fit must be "full" or "card"`);
      const start = checkMoment(o.start, `${oat}.start`, n);
      const until = checkMoment(o.until, `${oat}.until`, n, { optional: true });
      const duration_s = o.duration_s ?? 3;
      if (!num(duration_s, 0.3, 120)) throw new Error(`${oat}.duration_s must be 0.3 to 120`);
      const x = o.x ?? 0.5; const y = o.y ?? 0.4; const width = o.width ?? 0.84;
      if (!num(x, 0, 1) || !num(y, 0, 1) || !num(width, 0.1, 1)) throw new Error(`${oat}: x and y are 0 to 1 (the card's centre) and width 0.1 to 1 of the frame`);
      return { asset: b.name, kind: b.kind, fit, start, until, duration_s, x, y, width, above_grade: Boolean(o.above_grade) };
    });
    if (overlays.length > LIMITS.overlaysPerAd) throw new Error(`${at}.overlays takes at most ${LIMITS.overlaysPerAd}`);
    const texts = list(ad.texts, `${at}.texts`).map((t, ti) => {
      const tat = `${at}.texts[${ti}]`;
      if (!isObj(t) || typeof t.text !== 'string' || !t.text.trim() || t.text.length > LIMITS.textChars) throw new Error(`${tat}.text must be 1 to ${LIMITS.textChars} characters`);
      const duration_s = t.duration_s ?? 3;
      if (!num(duration_s, 0.3, 600)) throw new Error(`${tat}.duration_s must be 0.3 to 600`);
      return { text: t.text.trim(), look: resolveLook(t.look, 'hook', `${tat}.look`), start: checkMoment(t.start, `${tat}.start`, n), until: checkMoment(t.until, `${tat}.until`, n, { optional: true }), duration_s };
    });
    if (texts.length > LIMITS.textsPerAd) throw new Error(`${at}.texts takes at most ${LIMITS.textsPerAd}`);
    const sounds = list(ad.sounds, `${at}.sounds`).map((x, xi) => {
      const xat = `${at}.sounds[${xi}]`;
      if (!isObj(x)) throw new Error(`${xat} must be {asset, start}`);
      const b = item(x.asset, `${xat}.asset`, ['audio']);
      const volume_db = x.volume_db ?? -6;
      if (!num(volume_db, -40, 6)) throw new Error(`${xat}.volume_db must be -40 to 6`);
      return { asset: b.name, start: checkMoment(x.start, `${xat}.start`, n), volume_db };
    });
    if (sounds.length > LIMITS.soundsPerAd) throw new Error(`${at}.sounds takes at most ${LIMITS.soundsPerAd}`);
    if (ad.grade != null && typeof ad.grade !== 'boolean') throw new Error(`${at}.grade must be true or false`);
    return { name, parts, master, shots, hook_text, hook_until, overlays, texts, sounds, grade: ad.grade ?? null };
  });

  const captions = spec.captions === false ? false : resolveLook(spec.captions, 'caption', 'captions');
  const hook_look = resolveLook(spec.hook_look, 'hook', 'hook_look');
  if (spec.grade != null && typeof spec.grade !== 'boolean') throw new Error('grade must be true or false');
  let music = null;
  if (spec.music != null) {
    if (!isObj(spec.music)) throw new Error('music must be {asset, volume_db, duck?, drop_s?, drop_at?}');
    const b = item(spec.music.asset, 'music.asset', ['audio']);
    const volume_db = spec.music.volume_db ?? -22;
    if (!num(volume_db, -40, 0)) throw new Error('music.volume_db must be -40 to 0');
    music = { asset: b.name, volume_db };
    // An organic video's song (2026-11-26): undimmed under the clips' own sounds (duck false), and lined up so the
    // song's second drop_s plays at the ad's moment drop_at (its payoff). Without these keys the song is laid as before.
    if (spec.music.duck != null) {
      if (typeof spec.music.duck !== 'boolean') throw new Error('music.duck must be true or false');
      if (!spec.music.duck) music.duck = false;
    }
    if ((spec.music.drop_s == null) !== (spec.music.drop_at == null)) throw new Error('music.drop_s and music.drop_at go together');
    if (spec.music.drop_s != null) {
      if (!num(spec.music.drop_s, 0, LIMITS.adSeconds)) throw new Error(`music.drop_s must be 0 to ${LIMITS.adSeconds} seconds into the song`);
      music.drop_s = spec.music.drop_s;
      music.drop_at = checkMoment(spec.music.drop_at, 'music.drop_at', LIMITS.partsPerAd);
    }
  }
  let caption_fix = null;
  if (spec.caption_fix != null) {
    if (!isObj(spec.caption_fix) || Object.keys(spec.caption_fix).length > LIMITS.fixes
      || Object.entries(spec.caption_fix).some(([k, v]) => !k.trim() || typeof v !== 'string' || k.length > 200 || v.length > 200)) throw new Error(`caption_fix must map up to ${LIMITS.fixes} heard words to shown words`);
    caption_fix = spec.caption_fix;
  }
  const cuts = list(spec.cuts, 'cuts').map((c, i) => {
    if (!isObj(c) || !Number.isFinite(c.from) || !Number.isFinite(c.to) || c.to <= c.from || c.from < 0) throw new Error(`cuts[${i}] must be {clip, from, to} with to after from, in seconds`);
    return { clip: item(c.clip, `cuts[${i}].clip`, ['video']).name, from: c.from, to: c.to, why: typeof c.why === 'string' ? c.why.slice(0, 200) : 'marked by Claude' };
  });
  if (cuts.length > LIMITS.cuts) throw new Error(`cuts takes at most ${LIMITS.cuts}`);
  // The ad's shape. Left out, the Worker uses the shape of the plan the project was made from, else 9:16.
  if (spec.ratio != null && !AD_RATIOS.includes(spec.ratio)) throw new Error(`ratio must be ${AD_RATIOS.join(', ')}`);
  return { ads: outAds, shared: { captions, hook_look, grade: spec.grade ?? true, music, caption_fix, cuts, ...(spec.ratio != null ? { ratio: spec.ratio } : {}) } };
}

// Every bin name a checked ad needs, so the Worker stages only those files.
export function namesUsed(ad, shared) {
  const s = new Set();
  for (const p of ad.parts || []) for (const c of p.clips) s.add(c);
  for (const sh of ad.shots || []) s.add(sh.clip);
  if (ad.master) s.add(ad.master.asset);
  for (const o of ad.overlays || []) s.add(o.asset);
  for (const x of ad.sounds || []) s.add(x.asset);
  if (shared.music) s.add(shared.music.asset);
  return [...s];
}
