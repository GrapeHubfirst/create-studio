// Payment disputes in the browser (PRD inhouse-chargebacks §9.6, in-house milestone 6): the banner of an account paused
// by a dispute and its "I dropped my dispute" button. Only an in-house account owner
// gets `dispute` from /api/me, so for everyone else none of this ever shows.
import { api } from './api.js';
import { toast } from './grid.js';
import { rdText } from './shared/pricing.js';
import { toTop } from './scroll-top.js';

const $ = (id) => document.getElementById(id);
const money = (v) => `$${Number(v || 0).toFixed(2)}`;
const SEEN_KEY = 'rendr-dispute-refunded';
const SUPPORT = 'Your account is paused because of a question about a charge on your card. Email support@tryrendr.com and we will sort it out fast.';
let state = null;

// The account's dispute view as /api/me sends it: {held, cases[]}; null when nothing is disputed.
export function setDispute(next) {
  state = next && typeof next === 'object' ? next : null;
  draw();
}

// What the banner says for the newest case that matters, or null when it shows nothing.
export function bannerFor(view, seen = []) {
  if (!view) return null;
  const cases = view.cases || [];
  if (view.held) {
    const open = cases.find((c) => c.kind === 'dispute' && c.offer && !['won', 'lost', 'closed'].includes(c.state));
    if (open && open.claimed) return { text: `Thanks. We refund your ${money(open.amount_usd)} as soon as your bank closes the dispute. That can take a few days.` };
    if (open) {
      const amount = money(open.amount_usd);
      return { text: `You disputed a Rendr charge of ${amount}, so your account is paused for now. Want your money back fast? Ask your bank to drop the dispute, then tap the button. We refund the full ${amount} as soon as your bank closes it.`, claim: open.id };
    }
    return { text: SUPPORT };
  }
  const refunded = cases.find((c) => c.refund_state === 'succeeded' && !seen.includes(c.id));
  if (refunded) return { text: `We refunded your ${money(refunded.amount_usd)}. Thanks for dropping the dispute.`, seen: refunded.id };
  return null;
}

function seenList() {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; }
}

function draw() {
  const el = $('dispute-banner');
  if (!el) return;
  const b = bannerFor(state, seenList());
  el.hidden = !b;
  // A paused account sees this banner in place of the unpaid tab banner (§9.6).
  if (state?.held && $('usage-banner')) $('usage-banner').hidden = true;
  if (!b) { el.replaceChildren(); return; }
  const text = document.createElement('span');
  text.textContent = b.text;
  const parts = [text];
  if (b.claim) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'pill-btn primary'; btn.textContent = 'I dropped my dispute';
    btn.addEventListener('click', () => claim(b.claim, btn));
    parts.push(btn);
  }
  if (b.seen) {
    // The thank-you shows once in this browser.
    try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seenList(), b.seen].slice(-20))); } catch { /* no storage */ }
  }
  el.replaceChildren(...parts);
}

async function claim(caseId, btn) {
  btn.disabled = true;
  try {
    await api('POST', '/api/billing/dispute/claim', { case_id: caseId });
    for (const c of state?.cases || []) if (c.id === caseId) c.claimed = true;
    draw();
  } catch (e) {
    toast(e.message, null, null, { error: true });
    btn.disabled = false;
  }
}

// Brings the banner into view: a request refused with 402 dispute_hold (web/api.js), or the #dispute link.
export function showDisputeBanner() {
  const el = $('dispute-banner');
  if (!el || el.hidden) return;
  toTop(true);
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

