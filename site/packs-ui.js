// Rendr Dollar packs in the browser (in-house milestone 4, worker/packs.js). Three pieces, each mounted with one call:
//   packsBlock(now)    the Usage tab's "Add Rendr Dollars" section: one button per pack in a row, a custom amount
//                      from $25 to $1,000 with what it gives, one grey line, the rest under "How this works"
//   refillSection(now) the Usage tab's "Auto-refill" section, drawn above the packs (Christian, 2026-12-07)
//   packOffer(tab)     the heavy-spender pop-up: shown once (then quiet for 30 days) to an owner the server offers a pack
//   packReturn(tab)    the return from the hosted checkout (/app?payment_id=…#rd-pack): credits the pack and says so
// The amounts and the 5% rule come from web/shared/rd-packs.js, the same file the Worker credits by. Only in-house
// owners get packs from the server, so for everyone else none of this ever shows. Money is shown as Rendr Dollars (R$).
import { api } from './api.js';
import { toast } from './grid.js';
import { setUsageTab } from './usage-tab.js';
import { rdFor, freeRdFor, CUSTOM_PACK, RD_BONUS, isCustomUsd } from './shared/rd-packs.js';
import { autoRefillBlock } from './auto-refill-ui.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const rd = (v) => `R$${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd = (v) => `$${Number(v || 0).toLocaleString('en-US')}`;

const CSS = `
.rp-packs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin:18px 0 14px}
@media (max-width:760px){.rp-packs{grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}.rp-pack{grid-column:span 2;padding:16px 12px 14px}.rp-pack:nth-child(n+4){grid-column:span 3}.rp-pay{font-size:24px}}
.rp-pack{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:18px 16px 16px;border-radius:18px;background:var(--st-card,var(--panel));box-shadow:var(--st-edge,inset 0 0 0 1px var(--line));color:inherit;font:inherit;text-align:left;cursor:pointer;transition:transform 160ms var(--ease),box-shadow 150ms ease}
.rp-pack:hover{box-shadow:var(--st-edge,none),inset 0 0 0 1.5px var(--text)}
.rp-pack:active{transform:scale(.97)}
.rp-pack:focus-visible{outline:2px solid var(--text);outline-offset:2px}
.rp-pack:disabled{opacity:.6;cursor:wait}
.rp-pay{font-variation-settings:"wdth" 125;font-weight:640;font-size:28px;line-height:1.1;letter-spacing:.01em;white-space:nowrap;font-variant-numeric:tabular-nums}
.rp-get{color:var(--text-2);font-size:14px}
.rp-free{margin-top:4px;font-size:13.5px;font-weight:660;color:var(--text)}
.rp-custom{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;margin:4px 0 10px;font-size:15px}
.rp-custom .pill-btn.primary{height:44px;padding:0 30px;font-size:14px}
.rp-sec .us-details{margin-top:14px}
.rp-custom input{width:110px;height:40px;padding:0 12px;border-radius:12px;border:0;box-shadow:inset 0 0 0 1px var(--line-2);background:transparent;color:inherit;font:inherit;font-size:16px}
.rp-custom input:focus{outline:none;box-shadow:inset 0 0 0 1.5px var(--text)}
.rp-err{color:var(--neg)}
.rp-note{color:var(--text-2);font-size:13.5px;line-height:1.5;margin:4px 0}
`;
function style() {
  if (document.getElementById('rp-style')) return;
  const s = el('style'); s.id = 'rp-style'; s.textContent = CSS; document.head.append(s);
}

// ---- Buying -------------------------------------------------------------------------------------------------------
// The tab is opened at the click (a pop-up blocker allows only that), then sent to the hosted checkout. When the member
// comes back to this tab, Whop is read again so a pack paid in the other tab shows without a reload.
let pending = false;
async function refresh() {
  try { const me = await api('GET', '/api/me?refresh=billing'); setUsageTab(me.usage_tab || null); return me.usage_tab || null; } catch { return null; }
}
window.addEventListener('focus', async () => {
  if (!pending) return;
  pending = false;
  const next = await refresh();
  if (next) document.dispatchEvent(new CustomEvent('rendr:packs', { detail: next }));
});

export async function buyPack(key, amount) {
  const win = window.open('about:blank', '_blank');
  try {
    const { url } = await api('POST', '/api/billing/packs/checkout', key === 'custom' ? { key, usd: amount } : { key });
    if (win) win.location.href = url; else location.href = url;
    pending = true;
  } catch (e) { win?.close(); toast(e.message, null, null, { error: true }); }
}

// ---- The Usage tab's section --------------------------------------------------------------------------------------
// now: GET /api/usage's `now` (usageTabView with packsView's fields). Null when there is nothing to sell or show.
// Nothing to sell: the packs are not offered while a tab is unpaid or a dispute holds the account. Auto-refill goes with them.
const sellable = (now) => !!(now?.packs?.length || now?.custom);

// Auto-refill, above the packs: its own headline, the choices, one bold button, one grey line.
export function refillSection(now) {
  if (!now || now.balance_rd == null || !sellable(now)) return null;
  const block = autoRefillBlock(now, { big: true });
  if (!block) return null;
  style();
  const s = el('section', 'us-sec ar-sec');
  s.append(el('h2', 'us-h', 'Auto-refill'), block);
  return s;
}

export function packsBlock(now) {
  if (!now || now.balance_rd == null) return null;
  style();
  const s = el('section', 'us-sec rp-sec');
  s.append(el('h2', 'us-h', 'Add Rendr Dollars'));
  const packs = now.packs || [];
  if (!sellable(now)) {
    if (now.state === 'past_due') {
      s.append(el('p', 'us-plain', 'Pay your tab first to buy Rendr Dollars.'));
      const pay = el('button', 'pill-btn ghost', 'Pay my tab'); pay.type = 'button';
      pay.addEventListener('click', () => document.querySelector('.us-pay')?.click());
      s.append(pay);
    } else {
      s.append(el('p', 'us-plain', 'Your account is paused because of a question about a charge on your card. Email support@tryrendr.com and we will sort it out fast.'));
      const mail = el('a', 'pill-btn ghost', 'Email support'); mail.href = 'mailto:support@tryrendr.com';
      s.append(mail);
    }
    return s;
  }
  s.append(el('p', 'rp-note', "Payment opens in a new tab. Rendr Dollars never expire and can't be refunded."));
  const grid = el('div', 'rp-packs');
  for (const p of packs) {
    const b = el('button', 'rp-pack'); b.type = 'button';
    b.append(el('span', 'rp-pay', usd(p.pay_usd)), el('span', 'rp-get', `Get ${rd(p.rd)}`));
    if (p.free_rd > 0) b.append(el('span', 'rp-free', `${rd(p.free_rd)} free`));
    b.addEventListener('click', () => buyPack(p.key));
    grid.append(b);
  }
  s.append(grid);
  if (now.custom) {
    const row = el('div', 'rp-custom');
    const label = el('label', null, 'Or pick your own amount: $');
    const input = el('input'); input.type = 'number'; input.min = String(CUSTOM_PACK.min_usd); input.max = String(CUSTOM_PACK.max_usd); input.step = '1'; input.inputMode = 'numeric'; input.placeholder = 'Amount';
    input.setAttribute('aria-label', 'Amount in dollars');
    label.append(input);
    const preview = el('span', 'rp-get', `From ${usd(CUSTOM_PACK.min_usd)} to ${usd(CUSTOM_PACK.max_usd)}`);
    // The bonus on a typed amount is bold, in the preset cards' words ("R$6 free"), so it is as easy to see (Christian,
    // 2026-12-05). It is bold text, not a chrome pill: beside Buy a pill read as a second button (2026-12-07 review).
    const bonus = el('span', 'rp-bonus'); bonus.hidden = true;
    const go = el('button', 'pill-btn primary', 'Buy'); go.type = 'button'; go.disabled = true;
    const read = () => Number(input.value);
    input.addEventListener('input', () => {
      const v = read();
      const ok = isCustomUsd(v);
      go.disabled = !ok;
      bonus.hidden = true;
      preview.classList.remove('rp-err');
      if (!ok) {
        if (input.value === '') { preview.textContent = `From ${usd(CUSTOM_PACK.min_usd)} to ${usd(CUSTOM_PACK.max_usd)}`; return; }
        preview.classList.add('rp-err');
        if (!Number.isInteger(v)) preview.textContent = 'Use whole dollars, like $75.';
        else if (v < CUSTOM_PACK.min_usd) preview.textContent = `${usd(v)} is under the ${usd(CUSTOM_PACK.min_usd)} minimum.`;
        else preview.textContent = `${usd(v)} is over the ${usd(CUSTOM_PACK.max_usd)} maximum.`;
        return;
      }
      const free = freeRdFor(v);
      preview.textContent = `You get ${rd(rdFor(v))}`;
      if (free > 0) { bonus.textContent = `${rd(free)} free`; bonus.hidden = false; }
    });
    go.addEventListener('click', () => { if (isCustomUsd(read())) buyPack('custom', read()); });
    row.append(label, preview, bonus, go);
    s.append(row);
  }
  const det = el('details', 'us-details');
  det.append(el('summary', null, 'How this works'));
  det.append(el('p', null, `Pay once and what you make comes out of your balance before anything goes on your tab. Add $${RD_BONUS.from_usd} or more and get ${RD_BONUS.pct}% free.`));
  det.append(el('p', null, 'Rendr Dollars have no cash value. Tax may be added at checkout.'));
  if (now.monthly_rd != null) det.append(el('p', null, `Your plan can spend ${rd(now.monthly_rd)} a month. Rendr Dollars don't raise that limit.`));
  s.append(det);
  return s;
}

// ---- The heavy-spender pop-up -------------------------------------------------------------------------------------
// The server sends pack_offer only to an owner who paid $100 or more in 30 days and has under R$10 left. It shows once;
// closing it keeps it away for 30 days in this browser.
export const OFFER_KEY = 'rendr-pack-offer';
const SNOOZE_MS = 30 * 864e5;
export function packOffer(usageTab) {
  const o = usageTab?.pack_offer;
  if (!o) return false;
  try { const at = Number(localStorage.getItem(OFFER_KEY) || 0); if (at && Date.now() - at < SNOOZE_MS) return false; localStorage.setItem(OFFER_KEY, String(Date.now())); } catch { return false; }
  style();
  const back = el('div', 'modal-backdrop'); back.id = 'pack-offer-modal';
  const box = el('div', 'modal'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'pack-offer-title');
  const title = el('strong', null, o.free_rd > 0 ? `Add ${usd(o.pay_usd)}, get ${rd(o.rd)}: ${rd(o.free_rd)} free` : `Add ${usd(o.pay_usd)}, get ${rd(o.rd)}`);
  title.id = 'pack-offer-title';
  const text = el('p', null, `You spent ${usd(Math.round(o.spent_30d_usd))} on Rendr in the last 30 days and your balance is almost empty. Add Rendr Dollars once and keep making without a charge each time.`);
  const actions = el('div', 'modal-actions');
  const later = el('button', 'pill-btn ghost', 'Not now'); later.type = 'button';
  const go = el('button', 'pill-btn primary', `Add ${usd(o.pay_usd)}`); go.type = 'button';
  const close = () => back.remove();
  later.addEventListener('click', close);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  go.addEventListener('click', () => { close(); buyPack(o.key); });
  actions.append(later, go);
  box.append(title, text, actions);
  back.append(box);
  document.body.append(back);
  return true;
}

// ---- The return from the checkout ---------------------------------------------------------------------------------
// Whop sends the member back to /app?payment_id=…#rd-pack. The payment is credited at once (the account refresh would
// also find it), the query is dropped, and the member is told what was added.
export async function packReturn(tab) {
  const id = new URLSearchParams(location.search).get('payment_id');
  history.replaceState(null, '', `/app${tab ? `#${tab}` : ''}`);
  let out = null;
  if (id) {
    try { out = await api('POST', '/api/billing/packs/claim', { payment_id: id }); } catch (e) { toast(e.message, null, null, { error: true }); return; }
  }
  const next = await refresh();
  if (next) document.dispatchEvent(new CustomEvent('rendr:packs', { detail: next }));
  if (out?.credited) toast(`${rd(out.rd)} is in your balance. Go make something.`);
  else { pending = true; toast('Your payment is still being confirmed. Your balance here updates when it lands.'); }
}
