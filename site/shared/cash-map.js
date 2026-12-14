// Rendr's cash map: the constants that say what each dollar a member pays becomes, and every row computed from them
// (the Home chat revamp, mega prompt 8.9 item 5; the document _admin/create-studio-in-house/whop_cash_map.md and the
// "How we pay for it" block of the Admin Wallets page). No number in either is typed: each is a function of the
// constants here, so a fee change is one edit. Owner only; never shown to a member.
//
// Fees are Whop's published schedule as the Whop API returned it on 2026-12-04
// (_admin/create-studio-in-house/research/whop_anthropic_facts.md): card 2.7% + 30 cents, a 3%
// whop_processing_fee on subscriptions, orchestration 0.8%, billing 0.5%, a 7-cent fraud screen; cross-border 1.5% and
// FX 1% on a foreign card; and 2% (pending_auto_topup) when the Whop Card spends money that is still pending.
// Together that is about 8.2% + 30 cents on a US card and 9.4% + 30 cents on a foreign one (the ~8.2% / ~9.4% the money
// page measured on real payments).
//
// Providers (2026-12-10): clips, images, songs and voices run on KIE, the chat on Anthropic's direct route. The first
// provider is gone (2026-12-09), and its 8 percent top-up bonus with it: no provider we pay gives one now, so what the ledger
// records at list price is what Rendr really pays. The chat's cost a turn is round 5's R4 run (home_chat_revamp_handoff.md
// "Round 5, slice R4"), measured on staging on 2026-12-10 with the thread cached.
import { MARKUP } from './pricing.js';

export const WHOP_FEE_US = 0.082;
export const WHOP_FEE_FOREIGN = 0.094;
export const WHOP_FEE_FIXED_USD = 0.30;
export const WHOP_ADVANCE_FEE = 0.02;
// The markups the per-dollar table is shown at; MARKUP (1.15) is the one Christian locked ("you can keep it 15%").
export const MARKUPS = [1.15, 1.20, 1.25];
export const PROVIDER_NAME = { kie: 'KIE', anthropic: 'Anthropic', openai: 'OpenAI', sume: 'Sume' };
// The two wallets the table and the scenario are about: KIE pays for what members make, Anthropic for the chat.
export const CASH_PROVIDERS = ['kie', 'anthropic'];
// A provider's top-up bonus (credit per dollar paid, above 1). Empty on purpose: the old 0.08 left with its provider, and
// KIE's "+10% High-tier top-up bonus" is not counted (it is margin on top if Christian tops up at that tier). A bonus
// goes here and nowhere else; realCost and every table read it.
export const PROVIDER_BONUS = {};

// Round 5's R4 numbers for the direct route (one run of the five chat turns, so single numbers, not medians).
// cost_per_turn_usd is the chat turns' model cost; plan_step_usd one free plan step; first_visible_s how soon the page
// could draw something; first_token_s the server's time to the first streamed word on the plain text turn;
// median_call_s the median model call; cache_share what the thread cache read across turns (whole within a turn).
// `before` is the same run on the old provider the morning before (R3's deploy), kept so the switch reads side by side.
// `kie` is the route in use since 2026-12-11: R4's measured turns (the same tokens: 11 calls over 5 chat turns, 2 calls for
// the plan step) priced at KIE's Claude rates ($0.80 in, $1.00 cache write, $0.08 cache read, $4.00 out per million, 40
// percent of Anthropic's), $0.143 over the 5 turns. Its speed fields are null until the harness runs on it.
export const CHAT_ROUTE = 'kie';
export const HARNESS = {
  measured_on: '2026-12-10',
  run: 'round 5, R4',
  kie: {
    cost_per_turn_usd: 0.0286, plan_step_usd: 0.0935, first_visible_s: null, first_token_s: null, median_call_s: null,
    cache_share: 'the same prompt cache as the direct route', longest_call_s: null, priced_from: 'R4 tokens at KIE rates, 2026-12-11',
  },
  anthropic: {
    cost_per_turn_usd: 0.068, plan_step_usd: 0.228, first_visible_s: '0.9 to 1.4', first_token_s: 1.7, median_call_s: 2.8,
    cache_share: '44 to 77 percent across turns', longest_call_s: 5.2,
  },
  before: { provider: 'before', cost_per_turn_usd: 0.105, plan_step_usd: 0.471, first_words_s: 16.1, first_token_s: 11.6, longest_call_s: 26.9 },
};

const r2 = (n) => Math.round(n * 100) / 100;

// What a provider's list-price cost really costs Rendr: the list price divided by 1 plus its bonus. With PROVIDER_BONUS
// empty that is the list price itself, for every provider.
export const realCost = (provider, costUsd) => Number(costUsd) / (1 + (PROVIDER_BONUS[provider] || 0));

// One row of the per-dollar table: `usd` of usage charged to members in `charges` card charges, at `markup`, on
// `provider`. Members pay usd; the provider's list price is usd / markup; Whop keeps its percent and 30 cents a charge;
// `advance` adds the 2% Whop Card fee on the provider top-up when it is paid from pending money.
export function marginRow({ provider, markup = MARKUP, usd = 100, charges = 1, foreign = false, advance = false }) {
  const gross = Number(usd);
  const whopFee = gross * (foreign ? WHOP_FEE_FOREIGN : WHOP_FEE_US) + charges * WHOP_FEE_FIXED_USD;
  const afterWhop = gross - whopFee;
  const listCost = gross / markup;
  const real = realCost(provider, listCost);
  const advanceFee = advance ? real * WHOP_ADVANCE_FEE : 0;
  const kept = afterWhop - real - advanceFee;
  return {
    provider, markup, usd: gross, charges, foreign, advance,
    whop_fee_usd: r2(whopFee), after_whop_usd: r2(afterWhop), list_cost_usd: r2(listCost), real_cost_usd: r2(real),
    advance_fee_usd: r2(advanceFee), kept_usd: r2(kept), kept_pct: gross > 0 ? Math.round((kept / gross) * 1000) / 10 : null,
  };
}

// The whole table: each markup, each provider, with and without the Whop Card's advance fee.
export function marginTable({ usd = 100, charges = 1, foreign = false, providers = CASH_PROVIDERS, markups = MARKUPS } = {}) {
  const rows = [];
  for (const markup of markups) for (const provider of providers) for (const advance of [false, true]) rows.push(marginRow({ provider, markup, usd, charges, foreign, advance }));
  return rows;
}

// The month Christian asked about: `members` members, `turns` chat turns each, at `markup`, on the chat's provider.
// A turn is priced at the provider's list cost × markup (web/shared/pricing.js rdFromCost).
export function scenario({ members = 100, turns = 30, markup = MARKUP, foreign = false } = {}) {
  const total = members * turns;
  const out = { members, turns, total_turns: total, markup, providers: {} };
  for (const provider of [CHAT_ROUTE]) {
    const h = HARNESS[provider];
    const list = h.cost_per_turn_usd * total;
    const real = realCost(provider, list);
    const rdPerTurn = h.cost_per_turn_usd * markup;
    const paid = rdPerTurn * total;
    // One tab charge per member a month is the fewest; each carries the 30 cents. A real tab also holds the member's
    // clips, so the 30 cents is shared with them: kept_no_fixed_usd is the chat's share with the percent fee alone.
    const pctFee = paid * (foreign ? WHOP_FEE_FOREIGN : WHOP_FEE_US);
    const fixedFee = members * WHOP_FEE_FIXED_USD;
    const whopFee = pctFee + fixedFee;
    out.providers[provider] = {
      rd_per_turn: Math.round(rdPerTurn * 1000) / 1000, members_pay_usd: r2(paid), list_cost_usd: r2(list), real_cost_usd: r2(real),
      whop_pct_fee_usd: r2(pctFee), whop_fixed_fee_usd: r2(fixedFee),
      whop_fee_usd: r2(whopFee), kept_usd: r2(paid - whopFee - real), kept_no_fixed_usd: r2(paid - pctFee - real), kept_with_advance_usd: r2(paid - whopFee - real - real * WHOP_ADVANCE_FEE),
      per_member_turns_usd: r2(realCost(provider, h.cost_per_turn_usd) * turns),
    };
  }
  return out;
}
