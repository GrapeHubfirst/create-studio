// Rendr Dollar packs (in-house milestone 4, D-222 as amended by Christian on 2026-12-05; the bonus lowered on 2026-12-11,
// round 9, once Rendr's providers sell at list with no top-up bonus, pricing_plan.md section 4): what each amount costs
// and gives. One rule for every amount: R$1 for every $1, plus 2% free from $250 up, rounded down to whole R$. The fixed
// packs and the custom amount's range live only here; worker/packs.js sells and credits them, web/packs-ui.js shows
// them, worker/billing-how.js says them. tests/unit/packs.test.js proves no whole dollar amount from $25 to $1,000 loses
// money in Whop's worst fee case.
//   $50 → R$50 · $100 → R$100 · $250 → R$255 · $500 → R$510 · $1,000 → R$1,020 · a custom $300 → R$306, $75 → R$75
export const RD_BONUS = { from_usd: 250, pct: 2 };
export const CUSTOM_PACK = { min_usd: 25, max_usd: 1000 };
export const PACK_USD = [50, 100, 250, 500, 1000];

const round6 = (x) => Math.round(x * 1e6) / 1e6;

// The R$ an amount paid (before tax) gives. Whole R$ free from $250 up (integer maths, so $300 is exactly R$6 free).
export function rdFor(usd) {
  const u = Number(usd);
  if (!(u > 0)) return 0;
  const free = u >= RD_BONUS.from_usd ? Math.floor((u * RD_BONUS.pct) / 100) : 0;
  return round6(u + free);
}
export const freeRdFor = (usd) => round6(rdFor(usd) - Number(usd || 0));
export const isCustomUsd = (v) => Number.isInteger(v) && v >= CUSTOM_PACK.min_usd && v <= CUSTOM_PACK.max_usd;
export const RD_PACKS = PACK_USD.map((usd) => ({ key: `rd${usd}`, pay_usd: usd, rd: rdFor(usd) }));
