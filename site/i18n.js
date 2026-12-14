// Create Studio in the visitor's language (PRD create-studio-translator, 2026-11-23). logo.js imports this on every
// page. With English (the default, or no saved choice) it only mounts the language button in the bottom-left corner.
// With another language saved in this browser (localStorage 'cs-lang') it loads /i18n/<lang>.json from this site and
// swaps the English on screen for its translation, keeping each original so English can come back; then it watches the
// page and swaps text the app adds later (toasts, server messages, tutorial steps) and the browser's confirm/prompt.
// It changes only what is shown: never a form value, an editable area, or anything under translate="no" (what a
// user typed or made). The pure parts live in shared/i18n-core.js; the language files are written by
// scripts/i18n-harvest.mjs and checked by tests/unit/i18n-coverage.test.js.
import { LANGS, langOf, collapse, normalize, lookup, parseTags, segment, insideBlocked, ATTRS } from './shared/i18n-core.js';

const KEY = 'cs-lang';
const HARVEST_KEY = 'cs-i18n-harvest';
const html = document.documentElement;
const store = (() => { try { return window.localStorage; } catch { return null; } })();
const saved = () => { try { return store?.getItem(KEY) || 'en'; } catch { return 'en'; } };

let lang = saved();
let dict = null;               // the loaded language file, or { qa: true } for the bracket test language
const harvesting = (() => { try { return store?.getItem(HARVEST_KEY) === '1'; } catch { return false; } })();
if (harvesting) window.__i18nHarvest = window.__i18nHarvest || new Set();

// What was shown before each swap, so English can come back and the app's own later writes are told apart from ours.
const textRec = new WeakMap();   // Text -> { en, out }
const elRec = new WeakMap();     // Element -> { nodes: [{ node, text }], kids, written, kidOut: Map, lead, trail }
const attrRec = new WeakMap();   // Element -> Map(name -> { en, out })
let titleRec = null;

const textOf = (t) => { const r = textRec.get(t); return r && t.nodeValue === r.out ? r.en : t.nodeValue; };
const sameNodes = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);

function englishOfEl(rec) {
  let s = '';
  rec.nodes.forEach((o) => {
    if (o.node.nodeType === 3) { s += o.text; return; }
    const i = rec.kids.indexOf(o.node);
    if (o.node.tagName === 'BR') { s += `<${i}/>`; return; }
    if (o.node.textContent !== rec.kidOut.get(o.node)) o.text = o.node.textContent;   // the app wrote new English into it
    s += `<${i}>${collapse(o.text)}</${i}>`;
  });
  return collapse(s);
}
function elRaw(el) {
  const rec = elRec.get(el);
  if (!rec) return null;
  if (!sameNodes([...el.childNodes], rec.written)) { elRec.delete(el); return null; }
  return { raw: englishOfEl(rec), kids: rec.kids };
}
const opts = { textOf, elRaw };

const edges = (s) => [/^\s/.test(s) ? ' ' : '', /\s$/.test(s) ? ' ' : ''];

function swapText(node, tr) {
  const en = textOf(node);
  const [a, b] = edges(en);
  const out = a + tr + b;
  if (node.nodeValue !== out) node.nodeValue = out;
  textRec.set(node, { en, out });
}

function swapEl(el, kids, tr) {
  let rec = elRec.get(el);
  if (!rec) {
    const nodes = [...el.childNodes].map((node) => ({ node, text: node.textContent }));
    const [lead, trail] = edges(el.textContent);
    rec = { nodes, kids, written: [], kidOut: new Map(), lead, trail };
  }
  const parts = parseTags(tr, kids.length);
  if (!parts) return;
  const used = new Set();
  const next = [];
  parts.forEach((p, i) => {
    if (typeof p === 'string') {
      next.push(document.createTextNode((i === 0 ? rec.lead : '') + p + (i === parts.length - 1 ? rec.trail : '')));
      return;
    }
    const kid = used.has(p.tag) ? kids[p.tag].cloneNode(false) : kids[p.tag];
    used.add(p.tag);
    if (kid.tagName !== 'BR') { kid.textContent = p.text; rec.kidOut.set(kid, p.text); }
    next.push(kid);
  });
  el.replaceChildren(...next);
  rec.written = next;
  elRec.set(el, rec);
}

function attrEnglish(el, name) {
  const v = el.getAttribute(name);
  const r = attrRec.get(el)?.get(name);
  return r && v === r.out ? r.en : v;
}
function swapAttr(el, name, tr) {
  const en = attrEnglish(el, name);
  if (el.getAttribute(name) !== tr) el.setAttribute(name, tr);
  let m = attrRec.get(el);
  if (!m) attrRec.set(el, (m = new Map()));
  m.set(name, { en, out: tr });
}

const tr = (text) => (dict ? lookup(dict, text) : null);
const harvested = harvesting ? window.__i18nHarvest : null;
const harvestKey = (text) => { const n = normalize(text); if (n) harvested?.add(n.key); };

// One pass over a subtree: swap every piece the language file has a line for.
function apply(root) {
  const units = segment(root, opts);
  for (const u of units) {
    if (u.type === 'attr') {
      const en = attrEnglish(u.node, u.name);
      if (harvesting) harvestKey(en);
      const t = en && tr(collapse(en));
      if (t != null) swapAttr(u.node, u.name, t);
      continue;
    }
    if (harvesting) harvestKey(u.raw);
    const t = tr(u.raw);
    if (t == null) continue;
    if (u.type === 'text') swapText(u.node, t);
    else swapEl(u.node, u.kids, t);
  }
}

function applyTitle() {
  const cur = document.title;
  const en = titleRec && cur === titleRec.out ? titleRec.en : cur;
  if (harvesting && en) harvestKey(en);
  const t = en && tr(collapse(en));
  if (t == null) return;
  if (cur !== t) document.title = t;
  titleRec = { en, out: t };
}

// Puts every original back.
function restore() {
  const els = [];
  const texts = [];
  const walker = document.createTreeWalker(document.body, 5 /* elements and text */);
  for (let n = walker.currentNode; n; n = walker.nextNode()) (n.nodeType === 3 ? texts : els).push(n);
  for (const el of els) {
    const m = attrRec.get(el);
    if (m) { for (const [name, r] of m) if (el.getAttribute(name) === r.out) el.setAttribute(name, r.en); attrRec.delete(el); }
    const rec = elRec.get(el);
    if (!rec) continue;
    if (sameNodes([...el.childNodes], rec.written)) {
      englishOfEl(rec);
      el.replaceChildren(...rec.nodes.map((o) => { if (o.node.tagName !== 'BR') o.node.textContent = o.text; return o.node; }));
    }
    elRec.delete(el);
  }
  for (const t of texts) {
    const r = textRec.get(t);
    if (r && t.nodeValue === r.out) t.nodeValue = r.en;
    textRec.delete(t);
  }
  if (titleRec && document.title === titleRec.out) document.title = titleRec.en;
  titleRec = null;
}

// ---------- Watching for text the app adds later ----------
let observer = null;
const ATTR_FILTER = [...ATTRS, 'value', 'label'];

function owner(node) {
  // The element piece a changed node belongs to, when it sits inside one we swapped.
  for (let n = node, i = 0; n && i < 3; n = n.parentNode, i++) if (n.nodeType === 1 && elRec.has(n)) return n;
  return null;
}

function onMutations(records) {
  const t0 = performance.now();
  const roots = new Set();
  const attrTargets = new Set();
  for (const r of records) {
    if (r.type === 'attributes') { attrTargets.add(r.target); continue; }
    if (r.target === document.querySelector('title') || r.target.parentNode === document.querySelector('title')) { roots.add('title'); continue; }
    const own = owner(r.target);
    if (own) { roots.add(own); continue; }
    if (r.type === 'characterData') { roots.add(r.target); continue; }
    const kids = [...r.target.childNodes];
    if (kids.length && kids.every((c) => c.nodeType === 3 || (c.nodeType === 1 && /^(A|B|STRONG|I|EM|SPAN|SMALL|SUP|SUB|MARK|ABBR|KBD|BR)$/.test(c.tagName)))) roots.add(r.target);
    else r.addedNodes.forEach((n) => roots.add(n));
  }
  for (const root of roots) {
    if (root === 'title') { applyTitle(); continue; }
    if (!root.isConnected) continue;
    let covered = false;
    for (let p = root.parentNode; p && !covered; p = p.parentNode) covered = roots.has(p);
    if (!covered) apply(root);
  }
  for (const el of attrTargets) {
    if (!el.isConnected || roots.has(el) || insideBlocked(el)) continue;
    for (const u of segment(el, opts)) if (u.type === 'attr' && u.node === el) {
      const en = attrEnglish(el, u.name);
      if (harvesting) harvestKey(en);
      const t = tr(collapse(en));
      if (t != null) swapAttr(el, u.name, t);
    }
  }
  observer?.takeRecords();   // our own swaps above are not new text
  const ms = performance.now() - t0;
  if (ms > 16) console.warn(`[i18n] a batch of page changes took ${Math.round(ms)}ms to translate`);
}

function watch() {
  if (observer) return;
  observer = new MutationObserver(onMutations);
  observer.observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTR_FILTER });
  const title = document.querySelector('title');
  if (title) observer.observe(title, { childList: true, characterData: true, subtree: true });
}

// ---------- The browser's own boxes ----------
const nativeConfirm = window.confirm?.bind(window);
const nativePrompt = window.prompt?.bind(window);
function message(msg) {
  if (msg == null) return msg;
  const s = String(msg);
  if (harvesting) harvestKey(s);
  if (!dict) return msg;
  const whole = lookup(dict, collapse(s));
  if (whole != null) return whole;
  return s.split(/(\n+)/).map((line) => (/\n/.test(line) || !line.trim() ? line : lookup(dict, collapse(line)) ?? line)).join('');
}
if (nativeConfirm) window.confirm = (msg) => nativeConfirm(message(msg));
if (nativePrompt) window.prompt = (msg, def) => (def === undefined ? nativePrompt(message(msg)) : nativePrompt(message(msg), def));

// ---------- Loading a language ----------
function setDocLang(code) {
  html.lang = code === 'qa' ? 'en' : (langOf(code) || LANGS[0]).code;
}

async function load(code) {
  if (code === 'qa') return { qa: true, t: {} };
  if (!langOf(code) || code === 'en') return null;
  const res = await fetch(`/i18n/${code}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`i18n ${code}: ${res.status}`);
  const d = await res.json();
  if (!d || d.v !== 1 || typeof d.t !== 'object') throw new Error(`i18n ${code}: bad file`);
  return d;
}

function run() {
  apply(document.body);
  applyTitle();
  observer?.takeRecords();
  watch();
}

async function start(code) {
  try {
    dict = await load(code);
  } catch (e) {
    console.warn('[i18n] the language file did not load; showing English', e);
    dict = null;
    setDocLang('en');
  }
  if (dict) setDocLang(code);
  else if (code === 'en') setDocLang('en');
  if (dict || harvesting) run();
}

export async function setLang(code) {
  if (code !== 'qa' && !langOf(code)) return;
  try { store?.setItem(KEY, code); } catch {}
  if (code === lang && (dict || code === 'en')) return;
  observer?.disconnect();
  observer = null;
  restore();
  lang = code;
  dict = null;
  await start(code);
  button.refresh();
}

// ---------- The language button (bottom-left; beside Support in the studio) ----------
// The button shows a globe, which reads the same in every language (a word would stay English: the chip is translate="no").
const GLOBE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9s1.2-6.5 3.6-9z"/></svg>';
const CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const button = (() => {
  const wrap = Object.assign(document.createElement('div'), { className: 'lang', id: 'lang' });
  wrap.setAttribute('translate', 'no');
  wrap.innerHTML = `
    <div class="lang-menu" id="lang-menu" role="menu" aria-label="Language" hidden>
      ${LANGS.map((l) => `<button type="button" role="menuitemradio" data-lang="${l.code}" lang="${l.code}"><span>${l.name}</span>${CHECK}</button>`).join('')}
    </div>
    <button type="button" class="lang-btn" id="lang-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="lang-menu" title="Language" aria-label="Language">${GLOBE}</button>`;
  const menu = wrap.querySelector('#lang-menu');
  const btn = wrap.querySelector('#lang-btn');
  const open = (on) => { menu.hidden = !on; btn.setAttribute('aria-expanded', String(on)); };
  const refresh = () => {
    const cur = lang === 'qa' ? 'en' : lang;
    menu.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.lang === cur)));
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); open(menu.hidden); });
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    const code = e.target.closest('[data-lang]')?.dataset.lang;
    if (!code) return;
    open(false);
    setLang(code);
  });
  document.addEventListener('click', () => open(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { open(false); btn.focus(); } });
  refresh();
  document.body.append(wrap);
  return { refresh };
})();

export const ready = (async () => {
  try {
    if (lang !== 'en' || harvesting) await start(lang);
  } finally {
    delete html.dataset.i18n;
  }
})();

// Stops watching the page (the tests start a fresh translator on each fake page).
export function stop() { observer?.disconnect(); observer = null; }

// One line in the chosen language (English when there is none), for code that splits a line into pieces itself, like a
// quote's words (reveal.js): it translates the whole line first, then splits, and marks the pieces translate="no".
export function translate(text) {
  if (harvesting) harvestKey(text);
  return tr(collapse(text)) ?? text;
}

window.__i18n = { setLang, ready, translate, get lang() { return lang; } };
