// A brand's colors, changed by hand (D-186, Clark 2026-12-03: "you should also be able to manually change the colors in
// case you don't want it to exactly match the website"). Used by setup's brand card and the Brands tab: click a color to
// change it, × to take it out, + to add one (4 at most). The first one is the main color, the one the ads lead with.
// Each change is saved at once through PUT /api/brands/<id>/colors and answered with the brand view.
import { api } from './api.js';

export const COLORS_MAX = 4;
const HEX = /^#[0-9A-F]{6}$/i;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// The list after one change: a color replaced, taken out or added. Pure, so the tests read it.
export function nextColors(colors, { at = -1, to = null, remove = false } = {}) {
  const list = (colors || []).filter((c) => HEX.test(c)).map((c) => c.toUpperCase());
  const v = to ? String(to).toUpperCase() : null;
  if (remove) return list.filter((_, i) => i !== at);
  if (!v || !HEX.test(v)) return list;
  if (at >= 0 && at < list.length) { const out = [...list]; out[at] = v; return out.filter((c, i) => out.indexOf(c) === i); }
  return list.includes(v) || list.length >= COLORS_MAX ? list : [...list, v];
}

// The editor. `onSaved(view)` hears the brand view after each save; `onError(message)` a refusal.
export function colorEditor({ brandId, colors = [], onSaved = () => {}, onError = () => {} }) {
  const box = el('div', 'bc-box');
  let list = nextColors(colors);
  // Saves go one at a time. Each sends the whole list, so a save a newer change has replaced is skipped, and only the
  // newest answer is handed on (an older, slower answer never redraws an older list over the newer one).
  let saving = Promise.resolve();
  let seq = 0;
  let saved = list;
  const save = (next) => {
    const mine = ++seq;
    list = next;
    draw();
    saving = saving.then(async () => {
      if (mine !== seq) return;
      try {
        const v = await api('PUT', `/api/brands/${brandId}/colors`, { colors: next });
        saved = next;
        if (mine === seq) onSaved(v);
      } catch (e) { if (mine === seq) { list = saved; draw(); onError(e.message); } }
    });
  };
  const picker = (value, onPick) => {
    const input = Object.assign(document.createElement('input'), { type: 'color', value: value.toLowerCase() });
    input.className = 'bc-pick';
    input.addEventListener('change', () => onPick(input.value));
    return input;
  };
  function draw() {
    const row = el('div', 'bc-row');
    list.forEach((c, i) => {
      const sw = el('div', 'bc-sw');
      const chip = el('span', 'bc-chip');
      chip.style.background = c;
      const input = picker(c, (v) => save(nextColors(list, { at: i, to: v })));
      input.setAttribute('aria-label', i === 0 ? `Change your main color, ${c}` : `Change color ${c}`);
      const x = el('button', 'bc-x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', `Remove ${c}`);
      x.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); save(nextColors(list, { at: i, remove: true })); });
      const hex = el('span', 'bc-hex', c);
      hex.setAttribute('translate', 'no');
      chip.append(input, x);
      sw.append(chip, hex);
      if (i === 0) sw.append(el('span', 'bc-main', 'Main'));
      row.append(sw);
    });
    if (list.length < COLORS_MAX) {
      const add = el('div', 'bc-sw bc-add');
      const chip = el('span', 'bc-chip');
      const input = picker(list[0] || '#2F6FF0', (v) => save(nextColors(list, { to: v })));
      input.setAttribute('aria-label', 'Add a color');
      chip.append(el('span', 'bc-plus', '+'), input);
      add.append(chip, el('span', 'bc-hex', 'Add'));
      row.append(add);
    }
    box.replaceChildren(row, el('p', 'bc-note', list.length
      ? 'Click a color to change it, or click the x to remove it. The first one is your main color.'
      : 'No colors yet. Add your brand colors, main color first.'));
  }
  draw();
  return box;
}
