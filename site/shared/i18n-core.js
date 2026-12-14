// The site translator's pure parts (PRD create-studio-translator §9), shared by the browser (web/i18n.js), the
// harvest script (scripts/i18n-harvest.mjs) and the tests, so all three cut the page into the same pieces of text and
// make the same keys. No DOM globals here: everything works on the nodes it is handed.
//
// A key is the English text with whitespace collapsed, every number turned into {0}, {1}… in order, and inline tags
// written <0>…</0>. A language file (web/i18n/<lang>.json) maps each key to its translation. Keys made from template
// literals hold {s0}, {s1}… for filled-in text that is not a number; those match by pattern and put the text back as is.

export const LANGS = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Español' },
  { code: 'pt', name: 'Português (Brasil)' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
  { code: 'it', name: 'Italiano' },
  { code: 'nl', name: 'Nederlands' },
  { code: 'pl', name: 'Polski' },
  { code: 'tr', name: 'Türkçe' },
  { code: 'ru', name: 'Русский' },
  { code: 'hi', name: 'हिन्दी' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'vi', name: 'Tiếng Việt' },
  { code: 'th', name: 'ไทย' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'zh', name: '简体中文' },
];
export const langOf = (code) => LANGS.find((l) => l.code === code) || null;

// Placeholders and tags pass through untouched; anything else that looks like a number becomes {n}.
const TOKEN = /(\{s\d+\}|<\/?\d+\/?>)|(\$?\d+(?:[.,:]\d+)*%?)/g;
const LETTER = /\p{L}/u;

export const collapse = (text) => String(text).replace(/\s+/g, ' ').trim();

export function normalize(text) {
  const values = [];
  const key = collapse(text).replace(TOKEN, (m, keep, num) => {
    if (keep) return keep;
    values.push(num);
    return `{${values.length - 1}}`;
  });
  if (!LETTER.test(key.replace(/\{s?\d+\}|<\/?\d+\/?>/g, ''))) return null;
  return { key, values };
}

// Placeholders and tags a key or translation carries, as a sorted list (the coverage test compares these).
export const marks = (s) => (String(s).match(/\{s?\d+\}|<\/?\d+\/?>/g) || []).sort();

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NUM_RE = '\\$?\\d+(?:[.,:]\\d+)*%?';

// One compiled pattern per key holding {sN}. A pattern needs at least 4 letters of its own, so a key like "{s0}s"
// never matches everything.
function compilePattern(key) {
  const literal = key.replace(/\{s?\d+\}|<\/?\d+\/?>/g, ' ');
  if ((literal.match(/\p{L}/gu) || []).length < 4) return null;
  const slots = [];
  let src = '';
  let last = 0;
  key.replace(/\{(s?)(\d+)\}/g, (m, s, n, at) => {
    src += escapeRe(key.slice(last, at));
    src += s ? '([^<>]+?)' : `(${NUM_RE})`;
    slots.push(s ? `s${n}` : n);
    last = at + m.length;
    return m;
  });
  src += escapeRe(key.slice(last));
  const lit = literal.split(' ').reduce((a, b) => (b.length > a.length ? b : a), '');
  return { key, re: new RegExp(`^${src}$`), slots, lit };
}

function prepare(dict) {
  if (dict._ready) return dict;
  dict._patterns = [];
  for (const key of Object.keys(dict.t || {})) {
    if (!/\{s\d+\}/.test(key)) continue;
    const p = compilePattern(key);
    if (p) dict._patterns.push(p);
  }
  dict._cache = new Map();
  dict._ready = true;
  return dict;
}

const fillMarks = (translation, map) => translation.replace(/\{(s?\d+)\}/g, (m, k) => (k in map ? map[k] : m));

// The translation of one piece of text (collapsed, inline tags written <n>…</n>), with its numbers and filled-in text
// put back, or null when the language file has no line for it. dict.qa makes the bracket test language: every piece
// comes back as ⟦English⟧.
export function lookup(dict, text) {
  const n = normalize(text);
  if (!n) return null;
  if (dict.qa) return `⟦${fillMarks(n.key, { ...n.values })}⟧`;
  prepare(dict);
  if (dict._cache.has(text)) return dict._cache.get(text);
  let out = null;
  const exact = dict.t[n.key];
  if (typeof exact === 'string' && exact) out = fillMarks(exact, { ...n.values });
  else {
    const flat = collapse(text);
    for (const p of dict._patterns) {
      if (p.lit && !flat.includes(p.lit)) continue;
      const m = p.re.exec(flat);
      if (!m) continue;
      const tr = dict.t[p.key];
      if (typeof tr !== 'string' || !tr) continue;
      const map = {};
      p.slots.forEach((slot, i) => { map[slot] = m[i + 1]; });
      out = fillMarks(tr, map);
      break;
    }
  }
  if (dict._cache.size > 20000) dict._cache.clear();
  dict._cache.set(text, out);
  return out;
}

// Splits a translation holding <n>…</n> and <n/> into parts: strings, and { tag: n, text } for an inline element.
// Returns null when the tags are not the source's tags, so the piece stays in English.
export function parseTags(translation, count) {
  const parts = [];
  const re = /<(\d+)\/>|<(\d+)>([^<]*)<\/\2>/g;
  let last = 0;
  let m;
  const seen = new Set();
  while ((m = re.exec(translation))) {
    if (m.index > last) parts.push(translation.slice(last, m.index));
    const tag = Number(m[1] ?? m[2]);
    if (tag >= count) return null;
    seen.add(tag);
    parts.push({ tag, text: m[1] != null ? '' : m[3] });
    last = re.lastIndex;
  }
  if (last < translation.length) parts.push(translation.slice(last));
  if (parts.some((p) => typeof p === 'string' && /<\/?\d+\/?>/.test(p))) return null;
  if (seen.size !== count) return null;
  return parts;
}

// ---------- Cutting the page into pieces ----------

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'CODE', 'PRE', 'SVG', 'svg', 'MATH', 'CANVAS', 'VIDEO', 'AUDIO', 'IFRAME']);
const NO_TEXT = new Set(['TEXTAREA', 'INPUT']);
export const INLINE = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'SPAN', 'SMALL', 'SUP', 'SUB', 'MARK', 'ABBR', 'KBD', 'BR']);
export const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const BUTTON_INPUT = new Set(['button', 'submit', 'reset']);

const isElement = (n) => n.nodeType === 1;
const isText = (n) => n.nodeType === 3;

// Whether a node's own markup says "never translate": translate="no", or an editable area.
export function blocked(el) {
  if (!isElement(el)) return false;
  if (el.getAttribute('translate') === 'no') return true;
  const ce = el.getAttribute('contenteditable');
  return ce != null && ce !== 'false';
}

// Whether a node sits under something that must never be translated.
export function insideBlocked(node) {
  for (let n = isElement(node) ? node : node.parentNode; n && isElement(n); n = n.parentNode) {
    if (n.getAttribute('translate') === 'yes') return false;
    if (blocked(n) || SKIP.has(n.tagName) || NO_TEXT.has(n.tagName)) return true;
  }
  return false;
}

// An element whose children are only text and inline elements holding only text, with some text of its own, is one
// piece (its inline children become <n>…</n>). Returns the inline children, or null.
function inlineKids(el, textOf) {
  let ownText = false;
  const kids = [];
  for (const c of el.childNodes) {
    if (isText(c)) { if (textOf(c).trim()) ownText = true; continue; }
    if (c.nodeType === 8) continue;
    if (!isElement(c) || !INLINE.has(c.tagName) || blocked(c)) return null;
    for (const g of c.childNodes) if (!isText(g)) return null;
    kids.push(c);
  }
  return ownText && kids.length ? kids : null;
}

function rawOf(el, kids, textOf) {
  let s = '';
  for (const c of el.childNodes) {
    if (isText(c)) s += textOf(c);
    else if (isElement(c)) {
      const i = kids.indexOf(c);
      if (i < 0) continue;
      s += c.tagName === 'BR' ? `<${i}/>` : `<${i}>${collapse(c.textContent)}</${i}>`;
    }
  }
  return collapse(s);
}

// Walks a subtree and returns its pieces:
//   { type: 'text', node, raw }                 a text node
//   { type: 'el', node, raw, kids }             an element with inline children, kids in <n> order
//   { type: 'attr', node, name, raw }           an attribute
// textOf(textNode) gives the English of a text node (the browser passes the original it kept); elRaw(el) may give the
// English of an element piece it translated earlier.
export function segment(root, { textOf = (t) => t.nodeValue, elRaw = () => null } = {}) {
  const out = [];
  const visit = (node, top) => {
    if (isText(node)) {
      const raw = collapse(textOf(node));
      if (raw && normalize(raw)) out.push({ type: 'text', node, raw });
      return;
    }
    if (!isElement(node)) return;
    if (SKIP.has(node.tagName)) return;
    if (!top && blocked(node)) return;
    attrs(node, out);
    if (NO_TEXT.has(node.tagName)) return;
    const kept = elRaw(node);
    if (kept) { out.push({ type: 'el', node, raw: kept.raw, kids: kept.kids }); return; }
    const kids = inlineKids(node, textOf);
    if (kids) {
      const raw = rawOf(node, kids, textOf);
      if (normalize(raw)) { out.push({ type: 'el', node, raw, kids }); return; }
    }
    for (const c of node.childNodes) visit(c, false);
  };
  if (root && (isText(root) ? !insideBlocked(root) : !insideBlocked(root) || root.getAttribute?.('translate') === 'yes')) visit(root, true);
  return out;
}

function attrs(el, out) {
  for (const name of ATTRS) {
    const v = el.getAttribute(name);
    if (v && normalize(v)) out.push({ type: 'attr', node: el, name, raw: collapse(v) });
  }
  if (el.tagName === 'INPUT' && BUTTON_INPUT.has((el.getAttribute('type') || '').toLowerCase())) {
    const v = el.getAttribute('value');
    if (v && normalize(v)) out.push({ type: 'attr', node: el, name: 'value', raw: collapse(v) });
  }
  if (el.tagName === 'OPTION') {
    const v = el.getAttribute('label');
    if (v && normalize(v)) out.push({ type: 'attr', node: el, name: 'label', raw: collapse(v) });
  }
}

// Every key a subtree produces, in English (the harvest and harvest mode use this).
export function keysOf(root, opts) {
  const keys = new Set();
  for (const u of segment(root, opts)) { const n = normalize(u.raw); if (n) keys.add(n.key); }
  return keys;
}

// Marks a node as something a user typed or made, which the translator never changes. Returns the node.
export const keep = (node) => { if (node.setAttribute) node.setAttribute('translate', 'no'); else node.translate = false; return node; };
