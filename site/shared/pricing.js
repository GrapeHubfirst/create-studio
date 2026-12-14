// The one place a price is worked out (PRD inhouse-ledger-pricing §8, D-207). Shared by the browser, the Worker and the
// connector, so the price a member sees is the price Rendr records and charges.
// - Provider cost in dollars = KIE-credit equivalents × CREDIT_USD for every provider (models.js taskCredits and
//   creditsPerTask already speak that one unit). It is the provider's list price.
// - Rendr Dollars (R$1 = $1) = cost × MARKUP, kept to 6 decimals in the ledger.
// - Rendr's own cost is that list price, with no provider bonus (round 9, 2026-12-11: KIE and Sume sell at list).
// - Every R$ shown or charged is rdToCents: the exact R$ rounded up to the next cent (Christian, 2026-12-04, option A),
//   so nobody is ever charged more than they were shown.
// - Accounts on their own keys (billing_mode 'own_keys', the default) see today's text, passed through untouched.
import { CREDIT_USD, ELEVEN_DISCOUNT, ELEVEN_USD_PER_CREDIT, creditsPerTask } from './models.js';
import { AI_INCLUDED_RD_BY_FAMILY } from './plan-table.js';

export const MARKUP = 1.15;
// The Home chat's turn (round 8, brief M4): the cost of one member message and everything the AI does to answer it on the
// route in use, Claude Sonnet 5.5 through KIE since 2026-12-11 (cash-map.js HARNESS.kie: Round 4's measured turns at KIE's
// rates, $0.0286; the direct route measured $0.068). A member pays the cost times MARKUP, rounded up to the cent: R$0.04,
// after the chat their plan includes each month (web/shared/plan-table.js AI_INCLUDED_RD_BY_FAMILY: Starter R$5, Pro R$10,
// Scale R$25; decided 2026-12-11). cash-map.js imports this file, so the figure is written here and the test ties the two.
export const CHAT_TURN_USD = 0.0286;
export const CHAT_INCLUDED_RD_SCALE = AI_INCLUDED_RD_BY_FAMILY.scale;
// The included chat of every plan in one line ("Starter R$5, Pro R$10, Scale R$25 a month").
export const chatIncludedText = () => `${Object.entries(AI_INCLUDED_RD_BY_FAMILY).map(([f, rd]) => `${{ starter: 'Starter', pro: 'Pro', scale: 'Scale' }[f]} R$${rd}`).join(', ')} a month`;
// Cloudflare Containers standard-4 (4 vCPU, 12 GiB, 20 GB) at full CPU, in dollars a second. Equals the constant in
// migration 0056's render trigger (tests/unit/usage-ledger-db.test.js reads it).
export const RENDER_USD_PER_SECOND = 0.0001114;
// The team ElevenLabs plan's share of the list price, used for every in-house voiceover on both the browser and the
// Worker (0.44 until Christian picks the team plan; changed only here).
export const IN_HOUSE_ELEVEN_DISCOUNT = ELEVEN_DISCOUNT;

// The one definition of "this account pays Rendr for usage" (contract C1). Everyone else keeps today's behaviour.
export const isInHouse = (account) => account?.billing_mode === 'in_house';

// Half-up to 6 decimals, read through 15 significant digits so 0.03 × 1.15 (0.034499999…) lands on 0.0345.
const round6 = (n) => Math.round(Number((Number(n) * 1e6).toPrecision(15))) / 1e6;

export const costUsdFromCredits = (credits) => round6(Number(credits) * CREDIT_USD);
export const rdFromCost = (costUsd) => round6(Number(costUsd) * MARKUP);
// Whole cents for an R$ amount: rounded to 4 decimals first (so float noise never adds a cent), then up to the cent.
// The one rounding for every price shown and every amount charged (contract C3).
export const rdToCents = (rd) => Math.ceil(Math.round(Number(rd) * 10000) / 100);
export const chargeUsd = (rd) => rdToCents(rd) / 100;
export const rdText = (rd) => `R$${chargeUsd(rd).toFixed(2)}`;
// What a chat turn costs a member, as the page says it ("R$0.08").
export const chatTurnText = () => rdText(rdFromCost(CHAT_TURN_USD));

// Why a click's R$ is what it is: free for the free first ad and setup's free ads, the team's own work, priced for an
// in-house account (a team member of one included: their profile is the owner's), and the member's own keys otherwise.
export function basisFor({ profile, account, free }) {
  if (free) return 'free_start';
  if (profile?.role === 'owner' || profile?.role === 'editor') return 'team';
  if (isInHouse(account)) return 'priced';
  return 'own_key';
}

// The quote for one task, on the provider createJob routes it to (the model's own, models.js pickProvider), from the
// model's price table, so a quote is never empty. list_rd is always worked out; what is billed is decided at settlement
// by basis.
export function taskQuote({ modelKey, settings, provider, refCount = 0, prompt = '', elevenDiscount, basis }) {
  // On Sume the price is Sume's own (models.js creditsPerTask with the provider), in the same credit unit.
  const credits = creditsPerTask(modelKey, settings, refCount, prompt, elevenDiscount, provider);
  const cost_usd = costUsdFromCredits(credits);
  return { v: 1, basis, provider, model_key: modelKey, cost_usd, list_rd: rdFromCost(cost_usd) };
}

// The quote for one call of Rendr's AI in the Home chat (home_chat_revamp 8.1, option A): the model's cost in dollars,
// as the provider reported it when the call returned, times the same MARKUP as every generation. There is no chat price
// table; the cost is known only after the call, so the line is written after it. What is billed is decided by basis
// (worker/inhouse.js recordWriterCall): a priced line carries list_rd as its R$, every other basis R$0 with list_rd kept
// as what it would have cost. A call with no known cost quotes R$0.
export function aiTurnQuote(costUsd) {
  const cost_usd = costUsd == null || !Number.isFinite(Number(costUsd)) ? null : Number(costUsd);
  return { v: 1, cost_usd, list_rd: cost_usd == null ? 0 : rdFromCost(cost_usd) };
}

// A displayed price. Not in house: `ownKeysText`, untouched (the dark guarantee). In house: the R$ for the cost, given
// in dollars (`usd`) or in KIE-credit equivalents (`credits`).
export function priceText({ credits = null, usd = null }, mode, ownKeysText) {
  if (mode !== 'in_house') return ownKeysText;
  return rdText(rdFromCost(usd ?? costUsdFromCredits(credits)));
}

// The exact R$ of a Plan step's estimate (web/shared/plan-spec.js stepEstimate): KIE-credit equivalents (an in-house
// voiceover is priced in these), or ElevenLabs credits, which already carry the
// discount (models.js elevenCreditsFor), so it is never taken off a second time (r2 billing, 2026-12-06).
export function estimateRd(est) {
  if (est?.elevenlabs_chars != null) return rdFromCost(est.elevenlabs_chars * ELEVEN_USD_PER_CREDIT);
  return rdFromCost(costUsdFromCredits(est?.credits || 0));
}
