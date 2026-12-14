// The new plans' prices, monthly and yearly (pricing_plan.md §1; yearly plans asked for by Christian on 2026-12-05:
// "following the same discounts and stuff that we did for the current plans"). One place for the Worker
// (worker/retention.js PRICE) and the pricing page (the month and year switch), so a price is written once.
//
// The yearly discount copies today's plans: Starter yearly is 10 months of Starter ($390, as $299.50 = 10 x $29.95,
// "2 months free") and Pro yearly is 9.5 months of Pro ($560.50, as $474.50 is 9.5 x $49.95 rounded down to the 50
// cents, "Save 21%"). Scale yearly is $749 (Christian, 2026-12-05), 21% off twelve months, so the switch's "Up to 21%
// off" stays true. The sandbox plans charge exactly these (research/whop_live_objects.md).
export const NEW_MONTH_PRICE = { starter: 39, pro: 59, scale: 79 };
export const NEW_YEAR_PRICE = { starter: 390, pro: 560.5, scale: 749 };

// The PLANS key of each new plan (worker/plan-config.js NEW_PLAN_KEYS), by family and interval.
export const NEW_PLAN_KEY = {
  month: { starter: 'starter_month_2026_12', pro: 'pro_month_2026_12', scale: 'scale_month' },
  year: { starter: 'starter_year_2026_12', pro: 'pro_year_2026_12', scale: 'scale_year' },
};

// Every new plan's price by its PLANS key, the no-trial twins (_up) included.
export function newPlanPrices() {
  const out = {};
  for (const [interval, keys] of Object.entries(NEW_PLAN_KEY)) {
    for (const [f, key] of Object.entries(keys)) {
      const price = interval === 'year' ? NEW_YEAR_PRICE[f] : NEW_MONTH_PRICE[f];
      out[key] = price;
      out[`${key}_up`] = price;
    }
  }
  return out;
}

const money = (n) => `$${n.toFixed(2)}`;
// The month a yearly plan comes to, rounded up so it never reads less than is paid (Christian, 2026-11-16).
const perMonth = (yearly) => Math.ceil((yearly / 12) * 100 - 1e-9) / 100;
// The line under a yearly price, as today's cards word it: ten months' price is "2 months free.", and Pro and Scale save
// 20.8% and 21.0% of twelve months, which the cards round to 21 (tests/unit/inhouse-plans-yearly.test.js checks it).
const saved = (f) => (NEW_YEAR_PRICE[f] === NEW_MONTH_PRICE[f] * 10 ? '2 months free.' : 'Save 21%.');

// The pricing page's month and year switch for the new plans, in the shape web/index.html's BILL uses: for each
// interval and family the price shown, the line beside it, the line under it and the plan its button starts.
export function newPlanBill() {
  const card = (f, interval) => (interval === 'year'
    ? { price: money(perMonth(NEW_YEAR_PRICE[f])), per: `a month · ${money(NEW_YEAR_PRICE[f])} billed yearly`, sub: saved(f), plan: NEW_PLAN_KEY.year[f] }
    : { price: money(NEW_MONTH_PRICE[f]), per: 'a month', sub: '3 days free, then billed every month.', plan: NEW_PLAN_KEY.month[f] });
  return Object.fromEntries(['month', 'year'].map((i) => [i, Object.fromEntries(Object.keys(NEW_MONTH_PRICE).map((f) => [f, card(f, i)]))]));
}
