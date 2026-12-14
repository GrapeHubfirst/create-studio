// Auto-refill in the browser (D-335, worker/auto-refill.js): one block, mounted twice, in the Usage tab's "Add Rendr
// Dollars" section (web/packs-ui.js) and in Settings' Rendr Dollars section (web/usage-tab.js). A switch, and two choices:
// "When my balance drops below" R$10, R$25 or R$50, and "Add" $50, $100, $250 or $500 with the R$ it gives (the pack rule:
// 2% free from $250, from web/shared/rd-packs.js, the same file the Worker credits by). Off by default. It needs a saved
// card: with none the switch says how to save one (Whop's own card page, the one the declined tab uses, which comes back
// to #billing-card). When the Worker turns it off by itself (a declined card or a bank step) the block
// says why. `now` is the usage tab object (/api/me's usage_tab or /api/usage's `now`); its `auto_refill` is the view
// worker/auto-refill.js refillView builds. Only an in-house owner is ever sent one, so for everyone else none of this shows.
import { api } from './api.js';
import { toast } from './grid.js';
import { rdFor, freeRdFor } from './shared/rd-packs.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const rd = (v) => `R$${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const usd = (v) => `$${Number(v || 0).toLocaleString('en-US')}`;

// Why the Worker turned it off, in the member's words. Their tab works as it did before.
const OFF = {
  declined: "Auto-refill turned itself off because your card didn't go through. What you make goes on your tab, as before. Save a card, then turn it back on.",
  action: 'Auto-refill turned itself off because your bank wanted you to confirm the payment. What you make goes on your tab, as before.',
  no_card: 'Auto-refill turned itself off because there is no saved card. What you make goes on your tab, as before. Save a card, then turn it back on.',
};

const CSS = `
.ar{margin:16px 0 6px;padding:16px 18px;border-radius:18px;background:var(--st-card,var(--panel));box-shadow:var(--st-edge,inset 0 0 0 1px var(--line))}
.ar-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.ar-title{font-weight:620;font-size:16px}
.ar-sw{position:relative;width:46px;height:28px;border-radius:999px;border:0;background:var(--line-2);cursor:pointer;transition:background 150ms ease;flex:none}
.ar-sw::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:var(--bg,#fff);transition:transform 160ms var(--ease)}
.ar-sw[aria-checked="true"]{background:var(--text)}
.ar-sw[aria-checked="true"]::after{transform:translateX(18px)}
.ar-sw:focus-visible{outline:2px solid var(--text);outline-offset:2px}
.ar-sw:disabled{opacity:.6;cursor:wait}
.ar-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:12px 0 4px;font-size:15px}
.ar-row select{appearance:none;-webkit-appearance:none;height:40px;padding:0 38px 0 14px;border-radius:12px;border:0;box-shadow:inset 0 0 0 1px var(--line-2);background:transparent url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239C9CA3' stroke-width='2' stroke-linecap='round'><path d='m7 10 5 5 5-5'/></svg>") no-repeat right 14px center;color:inherit;font:inherit;cursor:pointer}
.ar-get{color:var(--text-2);font-size:14px}
.ar-free{font-weight:620}
.ar-note{color:var(--text-2);font-size:13.5px;line-height:1.5;margin:6px 0 0}
.ar-warn{color:var(--text);font-size:14px;line-height:1.5;margin:10px 0 0}
.ar-big .ar-sw.pill-btn{width:auto;height:48px;padding:0 28px;border-radius:999px;font-size:15px;flex:none}
.ar-big .ar-sw.pill-btn::after{display:none}
.ar-big .ar-row{margin-bottom:16px}
.ar-act{display:flex;flex-wrap:wrap;align-items:center;gap:10px 18px}
.ar-act .ar-note{margin:0;flex:1 1 220px}
@media (max-width:560px){.ar-big .ar-act .ar-sw{width:100%}}
`;
function style() {
  if (document.getElementById('ar-style')) return;
  const s = el('style'); s.id = 'ar-style'; s.textContent = CSS; document.head.append(s);
}

// Returns the block, or null when the account has no auto-refill to show.
// opts.big is the Usage tab's version (web/packs-ui.js refillSection): the section's headline is the title, one bold
// button turns it on or off (it is still the role=switch), and one grey line says what it does. Settings keeps the small switch.
export function autoRefillBlock(now, opts = {}) {
  if (!now?.auto_refill) return null;
  style();
  const big = !!opts.big;
  const box = el('div', big ? 'ar ar-big' : 'ar');
  let needCard = false;
  let busy = false;

  async function save(patch) {
    const cur = now.auto_refill;
    busy = true; draw();
    try {
      const r = await api('POST', '/api/billing/auto-refill', { on: cur.on, below_rd: cur.below_rd, amount_usd: cur.amount_usd, ...patch });
      now.auto_refill = { ...cur, ...r.auto_refill, card: r.auto_refill.card || cur.card };
      needCard = false;
      document.dispatchEvent(new CustomEvent('rendr:refill', { detail: now.auto_refill }));
    } catch (e) {
      if (e?.code === 'no_card') needCard = true; else toast(e.message, null, null, { error: true });
    } finally { busy = false; draw(); }
  }

  // The card page is Whop's, the same one a declined tab uses; it comes back to #billing-card and the card is kept.
  async function saveCard(btn) {
    btn.disabled = true;
    try { location.href = (await api('POST', '/api/billing/tab/card')).url; } catch (e) { toast(e.message, null, null, { error: true }); btn.disabled = false; }
  }

  function draw() {
    const v = now.auto_refill;
    const head = el('div', 'ar-head');
    const sw = el('button', 'ar-sw'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(v.on));
    sw.setAttribute('aria-label', 'Auto-refill'); sw.disabled = busy;
    sw.addEventListener('click', () => save({ on: !v.on }));
    let kids;
    if (big) {
      // One bold action: Turn on Auto-refill, or, once it is on, a quiet Turn off beside what it does.
      sw.classList.add('pill-btn', v.on || needCard || opts.white ? 'ghost' : 'primary');
      sw.textContent = v.on ? 'On. Turn off' : 'Turn on Auto-refill';
      kids = [];
    } else {
      head.append(el('span', 'ar-title', 'Auto-refill'), sw);
      kids = [head, el('p', 'ar-note', 'When your Rendr Dollars run low, we add more for you.')];
    }

    const row = el('div', 'ar-row');
    const below = el('select'); below.setAttribute('aria-label', 'When my balance drops below');
    for (const x of v.choices.below) { const o = el('option', null, rd(x)); o.value = String(x); o.selected = x === v.below_rd; below.append(o); }
    const amount = el('select'); amount.setAttribute('aria-label', 'Add');
    for (const a of v.choices.amounts) { const o = el('option', null, usd(a.usd)); o.value = String(a.usd); o.selected = a.usd === v.amount_usd; amount.append(o); }
    const lb = el('label', null, 'When my balance drops below '); lb.append(below);
    const la = el('label', null, 'Add '); la.append(amount);
    const get = el('span', 'ar-get', `You get ${rd(rdFor(v.amount_usd))}`);
    const free = freeRdFor(v.amount_usd);
    row.append(lb, la, get);
    if (free > 0) row.append(el('span', 'ar-free', `${rd(free)} free`));
    below.disabled = amount.disabled = busy;
    // Changing a choice while it is on saves it; while it is off it is kept until the switch is turned on.
    const pick = () => { now.auto_refill = { ...v, below_rd: Number(below.value), amount_usd: Number(amount.value) }; if (v.on) save({ below_rd: Number(below.value), amount_usd: Number(amount.value) }); else draw(); };
    below.addEventListener('change', pick); amount.addEventListener('change', pick);
    kids.push(row);

    if (big) {
      // The one bold button, with the one grey line beside it.
      const act = el('div', 'ar-act');
      act.append(sw, el('p', 'ar-note', v.on ? 'Each time, we charge your saved card. Tax may be added. Turn it off any time.' : 'When your Rendr Dollars run low, we add more for you.'));
      kids.push(act);
    } else if (v.on) kids.push(el('p', 'ar-note', 'Each time, we charge your saved card. Tax may be added. Turn it off any time.'));
    // It refills only Rendr Dollars the member bought (worker/auto-refill.js, armed): said in one line while it is on.
    if (v.on) kids.push(el('p', 'ar-note', 'It only tops up Rendr Dollars you bought. An ad paid on your card never sets it off.'));
    if (v.going) kids.push(el('p', 'ar-note', 'Your last auto-refill is going through.'));
    if (!v.on && v.off_reason && OFF[v.off_reason]) kids.push(el('p', 'ar-warn', OFF[v.off_reason]));
    if (needCard) {
      kids.push(el('p', 'ar-warn', 'Auto-refill needs a saved card. Save one, then turn it on.'));
      const b = el('button', 'pill-btn primary', 'Save a card'); b.type = 'button';
      b.addEventListener('click', () => saveCard(b));
      kids.push(b);
    }
    box.replaceChildren(...kids);
  }

  // The same choices drawn in the other place (Settings and the Usage tab are both open in the studio).
  document.addEventListener('rendr:refill', (e) => { if (box.isConnected && e.detail && e.detail !== now.auto_refill) { now.auto_refill = { ...now.auto_refill, ...e.detail }; draw(); } });
  draw();
  return box;
}
