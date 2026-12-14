// Ad Stats (Christian, 2026-12-02: "Connect Meta ads so people see their winners and every metric in Create Studio").
// The pure parts the tab, the Worker and the tests share: the date ranges, what the person's AI agent may save, how each
// metric is worked out from the raw numbers, and which way is better. Create Studio never calls Meta (D-50): the
// person's own agent reads the numbers through Meta's connector and saves them (worker/meta-stats.js), and every rate
// here is worked out from the raw counts it sent, so one definition holds for every agent.

export const STATS_LIMITS = { ads: 500, name: 200, url: 2000, spanDays: 366, cacheMin: 15 };
const DAY = 86400000;

// ---- Date ranges ---------------------------------------------------------------------------------
// Days are the ad account's own calendar days, as Meta counts them. "Last 7 days" ends yesterday, as it does in Ads
// Manager. The period before is always the same number of days, ending the day before the range starts.

export const PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last_7', label: 'Last 7 days' },
  { id: 'last_14', label: 'Last 14 days' },
  { id: 'last_30', label: 'Last 30 days' },
  { id: 'this_month', label: 'This month' },
  { id: 'custom', label: 'Custom' },
];
export const DEFAULT_PRESET = 'last_7';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (v) => typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysIn = (since, until) => Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / DAY) + 1;

// Today's date in the ad account's time zone (an unknown zone falls back to the browser's own day).
export function todayIn(timeZone, now = new Date()) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
  catch { return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
}

// The previous equal period for a range.
export const previousOf = ({ since, until }) => { const n = daysIn(since, until); return { since: addDays(since, -n), until: addDays(since, -1) }; };

// {since, until} for a preset on the given day. custom keeps the dates it was given.
export function rangeFor(preset, today, custom = {}) {
  switch (preset) {
    case 'today': return { since: today, until: today };
    case 'yesterday': { const y = addDays(today, -1); return { since: y, until: y }; }
    case 'last_14': return { since: addDays(today, -14), until: addDays(today, -1) };
    case 'last_30': return { since: addDays(today, -30), until: addDays(today, -1) };
    case 'this_month': return { since: `${today.slice(0, 8)}01`, until: today };
    case 'custom': if (isDate(custom.since) && isDate(custom.until)) return { since: custom.since, until: custom.until }; // falls through
    default: return { since: addDays(today, -7), until: addDays(today, -1) };
  }
}

// What is wrong with a range, or null. Throws nothing; the Worker turns the answer into a 422.
export function rangeProblem({ since, until } = {}) {
  if (!isDate(since) || !isDate(until)) return 'Pick a start and an end date';
  if (since > until) return 'The start date must be on or before the end date';
  if (daysIn(since, until) > STATS_LIMITS.spanDays) return 'Pick a range of a year or less';
  return null;
}

// ---- What the agent saves ------------------------------------------------------------------------
// Raw counts only. A rate sent by the agent is never trusted: cleanStats keeps the known fields and drops the rest, so a
// token or anything else sent by mistake never reaches the database.

export const RAW_FIELDS = ['spend', 'impressions', 'link_clicks', 'purchases', 'purchase_value', 'video_3s', 'thruplays'];
// The two video counts are null when Meta gave no real number for them (an ad that is not a video, or, for video_3s, an
// ad Meta's connector has no 3-second plays for), so its hook and hold rate show as a dash, never as 0% or a guess.
const NULLABLE = new Set(['video_3s', 'thruplays']);
// hook_field says what video_3s holds. Only 3-second plays make a hook rate. 'video_play_actions' (every video start)
// is what the first recipe sent when Meta's connector had no 3-second plays per ad; it showed 89-95% hook rates against
// a real 15% for the account (Christian's account, 2026-12-02), so a pull that says so has its video_3s dropped (D-175).
export const HOOK_FIELDS = ['3_second_video_plays', 'video_play_actions'];

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export function cleanRaw(r) {
  if (!r || typeof r !== 'object') return null;
  const out = {};
  for (const f of RAW_FIELDS) {
    const v = num(r[f]);
    out[f] = v === null ? (NULLABLE.has(f) ? null : 0) : v;
  }
  return out;
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const httpsUrl = (v) => { const s = text(v, STATS_LIMITS.url); return /^https:\/\//i.test(s) ? s : null; };
const metaId = (v) => { const s = String(v ?? '').replace(/^act_/, '').trim(); return /^[0-9]{1,32}$/.test(s) ? s : null; };

export function cleanStats(b = {}) {
  const ad_account_id = metaId(b.ad_account_id);
  if (!ad_account_id) throw new Error('ad_account_id must be the numeric ad account id');
  const problem = rangeProblem(b);
  if (problem) throw new Error(`since and until: ${problem}`);
  const prev = previousOf(b);
  if (!Array.isArray(b.ads)) throw new Error('ads must be a list (it may be empty)');
  if (b.ads.length > STATS_LIMITS.ads) throw new Error(`Send at most ${STATS_LIMITS.ads} ads: the ones with the most spend`);
  const seen = new Set();
  const ads = [];
  for (const a of b.ads) {
    const id = metaId(a?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ads.push({
      id, name: text(a.name, STATS_LIMITS.name) || id,
      campaign_name: text(a.campaign_name, STATS_LIMITS.name) || null, adset_name: text(a.adset_name, STATS_LIMITS.name) || null,
      status: text(a.effective_status ?? a.status, 40) || null,
      thumbnail_url: httpsUrl(a.thumbnail_url),
      now: cleanRaw(a.now) || cleanRaw({}), before: cleanRaw(a.before),
    });
  }
  const totals = b.totals && typeof b.totals === 'object'
    ? { now: cleanRaw(b.totals.now) || sumRaw(ads.map((a) => a.now)), before: cleanRaw(b.totals.before) || sumRaw(ads.map((a) => a.before).filter(Boolean)) }
    : { now: sumRaw(ads.map((a) => a.now)), before: sumRaw(ads.map((a) => a.before).filter(Boolean)) };
  return honestHook({
    ad_account_id, since: b.since, until: b.until, prev_since: prev.since, prev_until: prev.until,
    currency: /^[A-Z]{3}$/.test(String(b.currency || '')) ? b.currency : null,
    hook_field: HOOK_FIELDS.includes(b.hook_field) ? b.hook_field : HOOK_FIELDS[0],
    totals, ads,
  });
}

// A pull whose video_3s is not 3-second plays loses it, so no hook rate is shown from it. The Worker also runs this on
// pulls saved before D-175, which still hold video plays.
export function honestHook(data) {
  if (!data || data.hook_field !== 'video_play_actions') return data;
  const drop = (r) => (r ? { ...r, video_3s: null } : r);
  return {
    ...data, hook_field: HOOK_FIELDS[0],
    totals: data.totals ? { now: drop(data.totals.now), before: drop(data.totals.before) } : data.totals,
    ads: (data.ads || []).map((a) => ({ ...a, now: drop(a.now), before: drop(a.before) })),
  };
}

export function sumRaw(list) {
  const out = Object.fromEntries(RAW_FIELDS.map((f) => [f, NULLABLE.has(f) ? null : 0]));
  for (const r of list) for (const f of RAW_FIELDS) if (r?.[f] != null) out[f] = (out[f] || 0) + r[f];
  return out;
}

// ---- The metrics ---------------------------------------------------------------------------------
// better: 'up' or 'down' says which way is good, for the colour of the change; null means neither (spend).
// CTR is the link click-through rate and CPC the cost per link click: Christian only trusts link-click metrics.

const per = (a, b, k = 1) => (a == null || !b ? null : (a / b) * k);

export const METRICS = [
  { key: 'spend', label: 'Spend', fmt: 'money', better: null, value: (r) => r.spend, tip: 'Amount spent in the period' },
  { key: 'roas', label: 'ROAS', fmt: 'x', better: 'up', value: (r) => per(r.purchase_value, r.spend), tip: 'Purchase value divided by spend' },
  { key: 'cpa', label: 'CPA', fmt: 'money', better: 'down', value: (r) => per(r.spend, r.purchases), tip: 'Cost per purchase: spend divided by purchases' },
  { key: 'cpm', label: 'CPM', fmt: 'money', better: 'down', value: (r) => per(r.spend, r.impressions, 1000), tip: 'Cost per 1,000 impressions' },
  { key: 'ctr', label: 'CTR (link)', fmt: 'pct', better: 'up', value: (r) => per(r.link_clicks, r.impressions, 100), tip: 'Link clicks divided by impressions' },
  { key: 'cpc', label: 'CPC (link)', fmt: 'money', better: 'down', value: (r) => per(r.spend, r.link_clicks), tip: 'Cost per link click' },
  { key: 'hook', label: 'Hook rate', fmt: 'pct', better: 'up', value: (r) => per(r.video_3s, r.impressions, 100), tip: '3-second video plays divided by impressions' },
  { key: 'hold', label: 'Hold rate', fmt: 'pct', better: 'up', value: (r) => per(r.thruplays, r.impressions, 100), tip: 'ThruPlays divided by impressions. A ThruPlay is a play to the end, or to 15 seconds on a longer video' },
  { key: 'impressions', label: 'Impressions', fmt: 'int', better: null, value: (r) => r.impressions, tip: 'Times the ad was shown' },
  { key: 'purchases', label: 'Results', fmt: 'int', better: 'up', value: (r) => r.purchases, tip: 'Purchases' },
  { key: 'revenue', label: 'Purchase value', fmt: 'money', better: 'up', value: (r) => r.purchase_value, tip: 'The value of the purchases' },
  { key: 'link_clicks', label: 'Link clicks', fmt: 'int', better: 'up', value: (r) => r.link_clicks, tip: 'Clicks on the ad\'s link' },
  // D-183: needs the person's costs (profitOf below); with none saved it is a dash and the column stays off.
  { key: 'profit', label: 'Est. profit', fmt: 'money', better: 'up', costs: true, value: (r, p) => estProfit(r, p), tip: 'Estimated profit after product, shipping, fees and ad spend: purchase value times your margin, minus spend' },
];
// A hook or hold rate with no real count behind it shows a dash, and the dash says why.
export const MISSING_TIP = {
  hook: "Meta's connector doesn't give 3-second plays for this ad",
  hold: "Meta's connector doesn't give ThruPlays for this ad",
};
export const METRIC = Object.fromEntries(METRICS.map((m) => [m.key, m]));
export const TILES = ['spend', 'roas', 'cpm', 'ctr', 'impressions', 'purchases'];
// 'profit' shows only once the person's costs are saved (stats.js leaves a costs column out until then).
export const DEFAULT_COLUMNS = ['spend', 'roas', 'cpa', 'cpm', 'ctr', 'hook', 'hold', 'profit'];
export const DEFAULT_SORT = { key: 'spend', dir: 'desc' };
// The ROAS cue: Christian's goal band calls 2 and over a winner, and under 1 loses money on the ad spend alone.
export const ROAS_WIN = 2;
export const ROAS_LOSS = 1;
export const roasCue = (v) => (v == null ? null : v >= ROAS_WIN ? 'win' : v < ROAS_LOSS ? 'loss' : null);

// p is the person's worked-out costs (profitOf); only the metrics marked costs read it.
export const metricOf = (key, raw, p) => (raw ? METRIC[key].value(raw, p) : null);

// The change against the period before, as a fraction (0.12 is 12% up), or null when there is nothing to compare with.
// Measured against the size of the period before, so a loss that shrank (Est. profit from -100 to -40) reads as up. Every
// Meta count and rate is never negative, so for them this is the plain (now - before) / before it always was.
export function changeOf(now, before) {
  if (now == null || before == null || before === 0) return null;
  return (now - before) / Math.abs(before);
}

// ---- Profit (D-183) ------------------------------------------------------------------------------
// Christian, 2026-12-03: winners are ads "30% to 40% over their break-even ROAS", worked out from the person's own costs.
// The person types their full costs per order once per ad account (worker/meta-stats.js keeps them in app_settings):
// the selling price (blank uses the average order Meta saw in the period, purchase value / purchases), the product
// cost, the shipping, the payment and app fees as a % of the price, and the winner line as a % over break-even.

export const COSTS_LIMITS = { money: 1000000, fee_pct: 100, winner_pct: 500 };
export const DEFAULT_WINNER_PCT = 30;
const cents = (v) => Math.round(v * 100) / 100;

// The costs as saved, or an Error saying what to fix. The tab and the Worker run the same check.
export function cleanCosts(b = {}) {
  const n = (v) => (v === null || v === undefined || (typeof v === 'string' && v.trim() === '') ? null
    : typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/,/g, '')) : NaN);
  const M = COSTS_LIMITS.money;
  const price = n(b.price);
  if (price !== null && !(Number.isFinite(price) && price > 0 && price <= M)) throw new Error('The selling price must be over 0, or blank to use your average order from Meta');
  // Each message is written out whole, so every language gets the whole sentence.
  const field = (key, max, bad, missing, blank) => {
    const v = n(b[key]);
    if (v === null) { if (missing) throw new Error(missing); return blank; }
    if (!Number.isFinite(v) || v < 0 || v > max) throw new Error(bad);
    return cents(v);
  };
  return {
    price: price === null ? null : cents(price),
    product_cost: field('product_cost', M, 'The product cost must be a number from 0 to 1,000,000', 'Type your product cost'),
    shipping: field('shipping', M, 'The shipping cost must be a number from 0 to 1,000,000', null, 0),
    fee_pct: field('fee_pct', COSTS_LIMITS.fee_pct, 'The fees must be a number from 0 to 100', null, 0),
    winner_pct: field('winner_pct', COSTS_LIMITS.winner_pct, 'The winner definition must be a number from 0 to 500', null, DEFAULT_WINNER_PCT),
  };
}

// Everything worked out from the costs and the period's totals. state says which numbers there are:
//   'unset'    no costs (or no product cost yet): nothing is worked out;
//   'no_price' the price is blank and the period has no orders to take an average from;
//   'loss'     the costs are the price or more, so no ROAS breaks even (profit and margin are there, the rest is not);
//   'ok'       every number. Never NaN or Infinity.
export function profitOf(costs, totals) {
  if (!costs || costs.product_cost == null || !Number.isFinite(costs.product_cost)) return { state: 'unset' };
  const aov = per(totals?.purchase_value, totals?.purchases);
  const typed = costs.price != null && costs.price > 0;
  const price = typed ? costs.price : aov;
  const winner_pct = Number.isFinite(costs.winner_pct) ? costs.winner_pct : DEFAULT_WINNER_PCT;
  const base = { price_from: typed ? 'typed' : 'aov', aov, winner_pct };
  if (!(price > 0)) return { ...base, state: 'no_price' };
  const fees = (price * (costs.fee_pct || 0)) / 100;
  const profit = price - costs.product_cost - (costs.shipping || 0) - fees;
  const out = { ...base, price, fees, profit, margin: profit / price };
  if (!(profit > 0)) return { ...out, state: 'loss' };
  const lift = 1 + winner_pct / 100;
  return { ...out, state: 'ok', be_roas: price / profit, be_cpa: profit, win_roas: (price / profit) * lift, target_cpa: profit / lift };
}

// Estimated profit after product, shipping, fees and ad spend: purchase value times the margin, minus spend.
export const estProfit = (r, p) => (r && p && Number.isFinite(p.margin) ? (r.purchase_value || 0) * p.margin - (r.spend || 0) : null);

// The ROAS cue with costs: 'win' at or over the winner line, 'loss' under break-even, null between. Compared at the two
// decimals the page shows, so an ad that reads 2.09x next to a 2.09x line is a winner. Without costs, roasCue's 2x rule.
const hundredths = (v) => Math.round(v * 100);
export function roasTier(v, p) {
  if (v == null) return null;
  if (p?.state !== 'ok') return roasCue(v);
  if (hundredths(v) >= hundredths(p.win_roas)) return 'win';
  return hundredths(v) < hundredths(p.be_roas) ? 'loss' : null;
}

// The winners: every ad at the winning ROAS, the most spend first, and the line it was held to (the costs' winner ROAS,
// or ROAS_WIN when there are no costs that break even).
export function winnersOf(ads, p) {
  const byCosts = p?.state === 'ok';
  const list = sortAds((ads || []).filter((a) => roasTier(metricOf('roas', a.now), p) === 'win'), { key: 'spend', dir: 'desc' });
  return { list, line: byCosts ? p.win_roas : ROAS_WIN, by: byCosts ? 'costs' : 'default' };
}
// 'good', 'bad' or 'flat' for the colour; flat for metrics with no better side, no change or under half a percent.
export function changeTone(key, change) {
  const better = METRIC[key]?.better;
  if (change == null || !better || Math.abs(change) < 0.005) return 'flat';
  return (change > 0) === (better === 'up') ? 'good' : 'bad';
}

// Saved column choice from the browser, kept only to known keys in METRICS order; nothing saved gives the default.
export function cleanColumns(v) {
  const list = Array.isArray(v) ? v : null;
  if (!list) return [...DEFAULT_COLUMNS];
  return METRICS.map((m) => m.key).filter((k) => list.includes(k));
}

// The ads in the order the table shows them. A missing value always sorts last, either way.
export function sortAds(ads, { key, dir } = DEFAULT_SORT, p = null) {
  const sign = dir === 'asc' ? 1 : -1;
  const val = (a) => (key === 'name' ? a.name.toLowerCase() : metricOf(key, a.now, p));
  return [...ads].sort((a, b) => {
    const x = val(a); const y = val(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * sign;
  });
}

// Whether a saved pull is recent enough to show without asking the agent again. Refresh always asks again.
export const isFresh = (refreshedAt, now = Date.now()) => Boolean(refreshedAt) && now - Date.parse(refreshedAt) < STATS_LIMITS.cacheMin * 60000;
