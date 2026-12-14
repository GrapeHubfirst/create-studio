// The trust score on the Usage tab (in-house display milestone; Christian, 2026-12-05: "A circle that fills up as
// their trust increases. Maybe they get certain benefits at higher trust levels."). A ring with one level per step of
// the limit ladder ($5, $10, $25, $50, from /api/usage's now.ladder: worker/usage-view.js ladderOf), filling inside a
// level as paid charges in a row add up toward the next one. A declined charge puts the limit back to $10, so the
// ring drops back to level 2 by itself. Drawn only from the Usage tab, which only in-house owners have; with no ladder
// in the data it draws nothing.
// The redesign (Christian, 2026-12-05: "a jumbled mess"): the ring shows only the level's number, so it fits at every
// size; beside it, the limit and the one thing that gets the member to the next level; under it, the four levels as
// steps, each with what it unlocks (the limit) and exactly what reaches it.
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const usd0 = (v) => (Number(v) % 1 ? `$${Number(v).toFixed(2)}` : `$${Number(v)}`);
const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- BENEFITS: what each level gets. Christian adds perks here later. -------------------------------------------
// Keyed by the level's limit in dollars. Today the only real benefit is the limit itself: how much can go on the tab
// before the card is charged. A perk added to a level's list shows under that level, nothing else to change.
export const BENEFITS = {
  5: [],
  10: [],
  25: [],
  50: [],
};
// ------------------------------------------------------------------------------------------------------------------

// How many paid charges in a row a step needs (worker/usage-billing.js TABS_TO_STEP, sent as charges_to_step).
const perStep = (ladder) => Math.max(1, Number(ladder?.charges_to_step ?? ladder?.tabs_to_step) || 1);

// Where the account stands: level (1 to the number of steps), the share of the way to the next level, and what is
// left to reach it. Null without a usable ladder.
export function trustLevel(ladder) {
  const steps = Array.isArray(ladder?.steps) ? ladder.steps.map(Number) : null;
  if (!steps?.length) return null;
  const limit = Number(ladder.limit_usd);
  const i = steps.indexOf(limit);
  if (i < 0) return null;
  const levels = steps.length;
  const top = i === levels - 1;
  const needed = ladder.first_charge_done === false ? 1 : perStep(ladder);
  const left = top ? 0 : Math.min(needed, Math.max(0, Number(ladder.paid_to_next ?? needed)));
  const inLevel = top ? 1 : (needed - left) / needed;
  return { level: i + 1, levels, limit, top, left, needed, per: perStep(ladder), next: top ? null : Number(ladder.next_usd ?? steps[i + 1]), fill: levels > 1 ? Math.min(1, (i + inLevel) / (levels - 1)) : 1, steps };
}

function ring(t) {
  const size = 160; const r = 66; const c = 2 * Math.PI * r;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`); svg.setAttribute('class', 'tr-ring'); svg.setAttribute('aria-hidden', 'true');
  const circle = (cls) => { const k = document.createElementNS(NS, 'circle'); k.setAttribute('cx', size / 2); k.setAttribute('cy', size / 2); k.setAttribute('r', r); k.setAttribute('class', cls); return k; };
  // Two green arcs (Christian, 2026-12-05: "fill with a green arc as trust grows"): the levels already reached, solid,
  // and over them the way into the current level toward the next one, lighter. Both fill from empty on load (fillRing).
  const track = circle('tr-track');
  const arc = (cls, share) => {
    const k = circle(cls);
    k.setAttribute('stroke-dasharray', `${c}`);
    k.setAttribute('stroke-dashoffset', `${c * (1 - share)}`);
    k.dataset.from = `${c}`;
    return k;
  };
  const done = t.levels > 1 ? Math.min(1, (t.level - 1) / (t.levels - 1)) : 1;
  svg.append(track, arc('tr-fill', t.fill), arc('tr-fill tr-done', done));
  // A tick at each level's start, so the four levels read on the ring.
  for (let k = 0; k < t.levels; k++) {
    const a = (k / (t.levels - 1 || 1)) * 2 * Math.PI - Math.PI / 2;
    const tick = document.createElementNS(NS, 'circle');
    tick.setAttribute('cx', size / 2 + r * Math.cos(a)); tick.setAttribute('cy', size / 2 + r * Math.sin(a)); tick.setAttribute('r', 3.5);
    tick.setAttribute('class', `tr-tick${k < t.level ? ' on' : ''}`);
    svg.append(tick);
  }
  return svg;
}

// The ring fills from empty when its section comes into view (web/usage.js reveal). Without motion it stays drawn.
export function fillRing(section) {
  if (reduceMotion()) return;
  for (const f of section?.querySelectorAll('.tr-fill') || []) {
    if (!f.dataset.from) continue;
    const end = f.getAttribute('stroke-dashoffset');
    f.style.transition = 'none';
    f.setAttribute('stroke-dashoffset', f.dataset.from);
    void f.getBoundingClientRect?.();
    requestAnimationFrame(() => { f.style.transition = ''; f.setAttribute('stroke-dashoffset', end); });
  }
}

// What reaches level k (1-based): level 1 is where every account starts, level 2 is the first paid charge, then a few
// paid charges in a row at the level below.
const reachText = (k, per) => (k === 1 ? 'Where every new account starts' : k === 2 ? 'Reached with your first paid charge' : `Reached with ${per} paid charges in a row at level ${k - 1}`);

// The one line that says what gets the member to the next level.
function nextText(t) {
  if (t.top) return 'You are at the top level. Your limit is as high as it goes.';
  if (t.left === 1) return `1 more paid charge takes you to level ${t.level + 1} and a ${usd0(t.next)} limit.`;
  return `${t.left} more paid charges in a row take you to level ${t.level + 1} and a ${usd0(t.next)} limit.`;
}

// The trust level's ring and levels (no headline: web/usage.js opens it from one line under the spend card), or null
// when the data has no ladder. `now` is /api/usage's now block.
export function trustSection(now) {
  const t = trustLevel(now?.ladder);
  if (!t) return null;
  const s = el('div', 'tr-section');
  s.dataset.slot = 'trust-score';
  const box = el('div', 'tr-box');
  const dial = el('div', 'tr-dial');
  dial.setAttribute('role', 'img');
  dial.setAttribute('aria-label', `Level ${t.level} of ${t.levels}`);
  const mid = el('div', 'tr-mid');
  const num = el('span', 'tr-num', String(t.level));
  num.setAttribute('translate', 'no');
  mid.append(el('span', 'tr-cap', 'Level'), num, el('span', 'tr-of', `of ${t.levels}`));
  dial.append(ring(t), mid);
  const side = el('div', 'tr-side');
  side.append(el('p', 'tr-limit', `Your limit is ${usd0(t.limit)}`));
  side.append(el('p', 'tr-lead', 'That is how much can go on your tab before we charge your card. Every paid charge builds trust and raises it.'));
  side.append(el('p', 'tr-next', nextText(t)));
  // Paid charges in a row toward the next level, as dots, when the next level needs more than one.
  if (!t.top && t.needed > 1) {
    const pips = el('div', 'tr-pips');
    pips.setAttribute('aria-hidden', 'true');
    for (let k = 0; k < t.needed; k++) pips.append(el('i', k < t.needed - t.left ? 'on' : null));
    side.append(pips);
  }
  if (now.state === 'past_due') side.append(el('p', 'tr-warn', "A charge didn't go through, so you are back at level 2. Pay it to start climbing again."));
  box.append(dial, side);
  s.append(box);
  const list = el('ol', 'tr-levels');
  t.steps.forEach((v, k) => {
    const n = k + 1;
    const li = el('li', `tr-lv${n === t.level ? ' on' : ''}${n < t.level ? ' done' : ''}${n === t.level + 1 ? ' next' : ''}`);
    const head = el('div', 'tr-lv-head');
    head.append(el('span', 'tr-lv-name', `Level ${n}`), el('span', 'tr-lv-state', n < t.level ? 'Done' : n === t.level ? 'You are here' : n === t.level + 1 ? 'Next' : 'Locked'));
    li.append(head, el('span', 'tr-lv-limit', `${usd0(v)} limit`));
    for (const perk of BENEFITS[v] || []) li.append(el('span', 'tr-lv-perk', perk));
    li.append(el('span', 'tr-lv-how', reachText(n, t.per)));
    list.append(li);
  });
  s.append(list);
  return s;
}
