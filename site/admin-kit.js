// The pieces the Admin Money and Disputes views share (Christian, 2026-12-05: "I don't even know what to look at"):
// the hero numbers that count up, the loading skeleton, sections with a heading, folded details, and the bar chart's
// hover label. The look is the ax-* block in theme.css. Motion follows prefers-reduced-motion: with it on, numbers are
// drawn final at once and nothing slides.
import { keep } from './shared/i18n-core.js';

export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
// Class names joined at run time (a spaced literal would be read as text to translate).
export const cls = (...names) => names.filter(Boolean).join(' ');

export const reducedMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return true; } };

// A big number: the final text is in the node at once (so it reads right to tests, copy and screen readers), then the
// figure counts up from the value it showed last (0 the first time) over 700ms.
const shown = new Map();
export function countUp(node, key, value, format) {
  node.textContent = format(value);
  keep(node);
  const from = shown.has(key) ? shown.get(key) : 0;
  shown.set(key, value);
  if (reducedMotion() || !Number.isFinite(value) || from === value || typeof requestAnimationFrame !== 'function') return node;
  const start = performance.now();
  const step = (t) => {
    if (!node.isConnected) return;
    const k = Math.min(1, (t - start) / 700);
    const e = 1 - (1 - k) ** 3;
    node.textContent = format(k === 1 ? value : from + (value - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return node;
}

// A hero tile: label, big value, one line under it.
export function heroTile({ label, key, value, format, text, sub, tone }) {
  const t = el('div', cls('ax-hero-tile', ...[].concat(tone || []).map((x) => `ax-${x}`)));
  t.append(el('span', 'ax-hero-label', label));
  const v = el('span', 'ax-hero-value');
  if (text != null) { v.textContent = text; keep(v); } else countUp(v, key, value, format);
  t.append(v);
  if (sub) t.append(sub instanceof Node ? sub : el('span', 'ax-hero-sub', sub));
  return t;
}

// A section with its heading on the left and anything else (a note, controls) on the right.
export function section(title, ...right) {
  const s = el('section', 'ax-sec');
  const head = el('div', 'ax-sec-head');
  head.append(el('h2', 'ax-h', title));
  const side = el('div', 'ax-sec-side');
  for (const r of right.filter(Boolean)) side.append(typeof r === 'string' ? el('span', 'ax-note', r) : r);
  head.append(side);
  s.append(head);
  return s;
}

// Folded details: a summary line that opens the rest.
export function fold(title, note, open = false) {
  const d = el('details', 'ax-fold');
  d.dataset.fold = title;
  d.open = open;
  // The body springs open only when he opens it, never when a refresh puts an open fold back.
  d.addEventListener('toggle', () => { if (d.open && d.matches(':hover,:focus-within')) { d.classList.add('ax-opening'); setTimeout(() => d.classList.remove('ax-opening'), 260); } });
  const s = el('summary', 'ax-fold-head');
  s.append(el('span', 'ax-fold-title', title));
  if (note) s.append(el('span', 'ax-note', note));
  s.append(el('i', 'ax-fold-chev'));
  d.append(s);
  const body = el('div', 'ax-fold-body');
  d.append(body);
  return { node: d, body };
}

// The loading skeleton: the hero row and a few section blocks in the page's own shapes.
export function skeleton(tiles = 4, blocks = [220, 160, 260]) {
  const wrap = el('div', 'ax-skel');
  wrap.setAttribute('aria-busy', 'true');
  const hero = el('div', 'ax-hero');
  for (let i = 0; i < tiles; i++) {
    const t = el('div', 'ax-hero-tile');
    t.append(el('i', 'ax-bone ax-bone-s'), el('i', 'ax-bone ax-bone-l'), el('i', 'ax-bone ax-bone-m'));
    hero.append(t);
  }
  wrap.append(hero);
  for (const h of blocks) {
    const b = el('div', 'ax-sec');
    b.append(el('i', 'ax-bone ax-bone-h'));
    const card = el('i', 'ax-bone ax-bone-card');
    card.style.height = `${h}px`;
    b.append(card);
    wrap.append(b);
  }
  return wrap;
}

// A plain table: head labels (numbers right-aligned) and rows of cells (a string or a node).
export function table(heads, rows, numeric = () => false) {
  const wrap = el('div', 'ax-table-wrap');
  const t = el('table', 'ax-table');
  const head = el('tr');
  heads.forEach((h, i) => head.append(el('th', numeric(i) ? 'ax-num' : null, h)));
  const thead = el('thead'); thead.append(head);
  const tbody = el('tbody');
  for (const r of rows) {
    if (r instanceof Node) { tbody.append(r); continue; }
    const tr = el('tr');
    r.forEach((c, i) => { const td = el('td', numeric(i) ? 'ax-num' : null); if (c instanceof Node) td.append(c); else td.textContent = c; tr.append(td); });
    tbody.append(tr);
  }
  t.append(thead, tbody);
  wrap.append(t);
  return wrap;
}

// A hover label that follows the pointer inside a chart box.
export function hoverLabel(box) {
  const tip = el('div', 'ax-tip');
  tip.hidden = true;
  keep(tip);
  box.append(tip);
  return {
    show(target, text) {
      tip.textContent = text;
      tip.hidden = false;
      const b = box.getBoundingClientRect(); const r = target.getBoundingClientRect();
      const x = Math.min(Math.max(r.left + r.width / 2 - b.left, 60), b.width - 60);
      tip.style.left = `${x}px`;
    },
    hide() { tip.hidden = true; },
  };
}
