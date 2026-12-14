// The plan table: what each plan gets and the lines every surface shows for it (pricing_plan.md section 1; round 9 part 4,
// 2026-12-11). The one place the plans' limits are written. worker/plan-config.js imports and re-exports them for the
// Worker, and the browser reads this file at /shared/plan-table.js for the public pricing page (web/index.html and the
// partner pages, whose static lists tests/unit/plan-table.test.js holds to planFeatureLines), the trial window
// (web/plans-box.js reads the pricing page's lists) (Settings drew planTableHtml until 2026-12-11; it has no pricing breakdown now). This file imports only
// web/shared/new-plans.js (the prices), so worker/whop.js, worker/auth.js and worker/inhouse.js can read it as they load.
//
// Rendr's AI chat (DECIDED 2026-12-11, 11:05 am): every plan includes a free chat allowance a month, Starter R$5, Pro R$10,
// Scale R$25 (AI_INCLUDED_RD_BY_FAMILY), then each message is the model's cost times the markup (about R$0.04 a turn since
// the chat moved to KIE's Claude endpoint that afternoon, web/shared/pricing.js CHAT_TURN_USD). A grandfathered plan gets its
// family's allowance.
import { NEW_MONTH_PRICE, NEW_YEAR_PRICE } from './new-plans.js';

// Free repairs a month, by plan (Christian 2026-12-05): Starter 50, Pro 125, Scale 225 (2026-12-11), and the grandfathered Starter 50
// and Pro 100. worker/repair-billing.js counts them each calendar month and prices every repair after them at REPAIR_RD.
export const FREE_REPAIRS_BY_PLAN = { starter: 50, pro: 125, scale: 225, starter_gf: 50, pro_gf: 100 };
// What each repair costs in R$ after a plan's free ones. Here so the public Billing page (web/billing.html) and the Worker
// (worker/plan-config.js re-exports it) read one number.
export const REPAIR_RD = 0.10; // Chase, 2026-12-11: accepted by the member before a paid repair starts
// What each plan gets. null means no limit. jobs_at_once counts a member's in-house clips in flight on every provider
// (worker/inhouse.js holdIfFull and pickFair). seats_included are team members at no cost; a plan with none has no
// team (the seat product adds more only where there is one). ai_ads_included is stored only: the chat is priced in R$
// (AI_INCLUDED_RD_BY_FAMILY), not in ads. Grandfathered members' jobs at once are the matching new plan's (Starter 5,
// Pro 15): nothing set them before, because Rendr ran no jobs for anyone.
export const PLAN_LIMITS = {
  starter: { family: 'starter', grandfathered: false, ads_a_month: 30, jobs_at_once: 5, seats_included: 0, auto_mode: false, free_repairs: FREE_REPAIRS_BY_PLAN.starter, ai_ads_included: 0 },
  pro: { family: 'pro', grandfathered: false, ads_a_month: 100, jobs_at_once: 15, seats_included: 1, auto_mode: true, free_repairs: FREE_REPAIRS_BY_PLAN.pro, ai_ads_included: 0 },
  scale: { family: 'scale', grandfathered: false, ads_a_month: null, jobs_at_once: 30, seats_included: 3, auto_mode: true, free_repairs: FREE_REPAIRS_BY_PLAN.scale, ai_ads_included: 50 },
  starter_gf: { family: 'starter', grandfathered: true, ads_a_month: 40, jobs_at_once: 5, seats_included: 0, auto_mode: false, free_repairs: FREE_REPAIRS_BY_PLAN.starter_gf, ai_ads_included: 0 },
  pro_gf: { family: 'pro', grandfathered: true, ads_a_month: null, jobs_at_once: 15, seats_included: 1, auto_mode: true, free_repairs: FREE_REPAIRS_BY_PLAN.pro_gf, ai_ads_included: 0 },
};
export const FAMILIES = ['starter', 'pro', 'scale'];
// Rendr's AI chat included in a plan, as R$ a calendar month. worker/home-chat/money.js writes a plan's chat lines
// plan_included at R$0 until the month's included chat would have cost this much, then priced like every generation;
// worker/usage-view.js reads it for the meter.
// Scale's R$40 is a hidden fair-use cap behind "Unlimited" (Christian, 2026-12-11: "do the hidden cap unlimited at scale"):
// about 1,200 messages, roughly 36 whole ads of talking. Past it the chat keeps working and goes on the usage bill.
export const AI_INCLUDED_RD_BY_FAMILY = { starter: 5, pro: 10, scale: 40 };
// What members are told instead of a price (Christian, 2026-12-11: never say the price of a message): about how many
// messages the allowance is, and Scale is unlimited. tests/unit/plan-table.test.js ties these to the R$ and the turn cost.
export const AI_MESSAGES_BY_FAMILY = { starter: 150, pro: 300, scale: null };
// The most R$ an in-house account spends in a calendar month, by family; a grandfathered plan gets its family's
// (Christian, 2026-12-05). worker/inhouse.js INHOUSE_DEFAULTS.monthly_rd_by_plan is this map.
export const MONTHLY_RD_BY_FAMILY = { starter: 200, pro: 400, scale: 800 };

export const FAMILY_NAME = { starter: 'Starter', pro: 'Pro', scale: 'Scale' };
// The yearly prices and the grandfathering line, said on every surface the table is (pricing_plan.md section 1).
export const GRANDFATHER_LINE = 'Members who joined before these plans keep their price and what their plan came with for as long as they stay subscribed.';
const money = (n) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
export const yearlyLine = () => `Yearly: ${FAMILIES.map((f) => `${FAMILY_NAME[f]} ${money(NEW_YEAR_PRICE[f])}`).join(', ')}.`;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// The chat line of a plan: its free R$ a month, then the price a message (`turnText`, "R$0.04", from web/shared/pricing.js
// chatTurnText; passed in so this file imports nothing that prices).
export const chatLine = (family) => (AI_MESSAGES_BY_FAMILY[family] == null ? "Unlimited Rendr's AI chat" : `Rendr's AI chat, about ${AI_MESSAGES_BY_FAMILY[family]} messages a month`);

// The feature lines of a plan's card, in the order the pricing page shows them: {head, note} per line (head bold, note
// the smaller words under it; a line with no head is plain). The same lines on the pricing page, the trial window and
// Settings. `turnText` is what one chat message costs (pricing.js chatTurnText, "R$0.04").
export function planFeatureLines(family, turnText = 'R$0.04') {
  const p = PLAN_LIMITS[family];
  const rd = MONTHLY_RD_BY_FAMILY[family];
  const ads = p.ads_a_month == null ? { head: 'Unlimited finished ads', note: 'No cap, and no extra ads to buy.' } : { head: `${p.ads_a_month} finished ads a month`, note: family === 'starter' ? "Re-edits and caption fixes don't count." : '' };
  const spend = { head: `Spend up to R$${rd} a month`, note: family === 'starter' ? 'Pay only for what you make, on any image, video or voice model. R$1 = $1.' : family === 'scale' ? 'More on request.' : '' };
  const chat = { head: chatLine(family), note: '' };
  const lines = [];
  if (family === 'pro') lines.push({ head: 'Everything in Starter, plus:', note: '' });
  if (family === 'scale') lines.push({ head: 'Everything in Pro, plus:', note: '' });
  lines.push(ads, spend, chat, { head: '', note: `${p.free_repairs} free repairs a month (experimental)` }, { head: '', note: `${p.jobs_at_once} jobs at once` });
  if (family === 'pro') lines.push({ head: 'Auto mode', note: 'Hand your AI the script and say yes once. It makes and edits the whole ad without stopping to ask at every step.' });
  if (p.seats_included) lines.push({ head: '', note: `${plural(p.seats_included, 'team member', 'team members')} included` });
  if (family === 'starter') lines.push({ head: '', note: 'The AI agent connection, Brands, Plan, Swipe, Video Editing and the Ad Uploader' });
  return lines;
}

// Text content: only the three characters HTML reads.
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
// The pricing page's list markup for one plan (the static <ul class="pr-list"> items; scripts/plan-lists.mjs writes them
// into the pages and the test holds the pages to this).
export const planListHtml = (family, turnText) => planFeatureLines(family, turnText).map((f) => `<li>${f.head ? `<b>${esc(f.head)}</b>` : ''}${f.note ? (f.head ? `<span>${esc(f.note)}</span>` : esc(f.note)) : ''}</li>`).join('\n');

// The table's rows: a label and one value per family, in FAMILIES order.
export function planTableRows(turnText = 'R$0.04') {
  const v = (fn) => FAMILIES.map((f) => fn(PLAN_LIMITS[f], f));
  return [
    { label: 'Price a month', values: v((p, f) => money(NEW_MONTH_PRICE[f])) },
    { label: 'Price a year', values: v((p, f) => money(NEW_YEAR_PRICE[f])) },
    { label: 'Finished ads a month', values: v((p) => (p.ads_a_month == null ? 'Unlimited' : String(p.ads_a_month))) },
    { label: 'Most R$ a month', values: v((p, f) => `R$${MONTHLY_RD_BY_FAMILY[f]}${f === 'scale' ? ', more on request' : ''}`) },
    { label: 'Jobs at once', values: v((p) => String(p.jobs_at_once)) },
    { label: 'Team seats included', values: v((p) => (p.seats_included ? String(p.seats_included) : 'None')) },
    { label: 'Auto mode', values: v((p) => (p.auto_mode ? 'Yes' : 'No')) },
    { label: 'Free repairs a month (experimental)', values: v((p) => String(p.free_repairs)) },
    { label: "Rendr's AI chat", values: v((p, f) => (AI_MESSAGES_BY_FAMILY[f] == null ? 'Unlimited' : `About ${AI_MESSAGES_BY_FAMILY[f]} messages a month`)) },
  ];
}

// The table as Settings drew it until 2026-12-11: three columns, the member's own plan marked, the yearly and grandfathering lines under it.
export function planTableHtml(ownFamily = null, turnText = 'R$0.04') {
  const head = FAMILIES.map((f) => `<th scope="col"${f === ownFamily ? ' class="own"' : ''}>${FAMILY_NAME[f]}${f === ownFamily ? ' <small>Your plan</small>' : ''}</th>`).join('');
  const rows = planTableRows(turnText).map((r) => `<tr><th scope="row">${esc(r.label)}</th>${r.values.map((x, i) => `<td${FAMILIES[i] === ownFamily ? ' class="own"' : ''}>${esc(x)}</td>`).join('')}</tr>`).join('');
  return `<table class="plan-table"><thead><tr><td></td>${head}</tr></thead><tbody>${rows}</tbody></table><p class="muted plan-table-foot">${esc(GRANDFATHER_LINE)}</p>`;
}
