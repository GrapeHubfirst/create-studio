// The Wallets page's arithmetic (the Home chat revamp, package N: "two wallets, one view"). Pure functions over ledger
// lines, so the Worker (worker/wallets.js) and the page (web/wallets.js) add up the same way and the tests feed them
// fixture ledgers. Lines are usage_ledger rows (migration 0056): kind, basis, state, provider, model_key, cost_usd, rd,
// list_rd, created_at. Only Rendr-paid bases count as Rendr's spend (worker/money.js RENDR_PAID_BASES): a clip on a
// member's own key or a team key costs Rendr nothing.
import { realCost } from './cash-map.js';

export const DAY_MS = 86400e3;
// The low-balance email fires when a wallet has fewer days left than this (mega prompt 8.9 item 3's default).
export const RUNWAY_ALERT_DAYS = 7;
// A month's ledger total and the provider's own figure may differ by this much before the line turns red (item 4).
export const RECONCILE_RED_PCT = 2;
export const BURN_DAYS = 7;
// The float each wallet must keep (brief section I item 5, 2026-12-10; worked out from the data on 2026-12-10, round 8
// part 6): the spend a wallet must cover between its balance crossing the provider's top-up threshold and the credit
// landing, at the busiest rate seen, times FLOAT_SAFETY, and never under one whole ad's cost. The "busiest rate seen" is
// the largest window as long as the refill gap in that provider's ledger spend over the last FLOAT_DAYS days, and never
// under the per-provider burst worked out from every maker task across the app (worker/wallets.js WALLET_SPECS, each
// with its source). The gap is what the provider publishes about how long a top-up takes; where it publishes nothing
// it is Christian's worst case, GAP_MIN_DEFAULT, until the 30 minute balance snapshots measure a top-up landing.
export const FLOAT_DAYS = 30;
export const FLOAT_WINDOW_MIN = 10;
export const BURST_FLOOR_USD = 40;
export const GAP_MIN_DEFAULT = 30;
export const FLOAT_SAFETY = 3;
// The 30 minute balance snapshots (wallet_tick rows) are kept this long, so the gap and the threshold can be read from
// data once a top-up has landed inside them.
export const TICK_MIN = 30;
export const TICK_KEEP_DAYS = 60;
export const RENDR_PAID_BASES = ['priced', 'plan_included', 'free_start', 'free_repair'];
export const USAGE_KINDS = ['generation', 'repair', 'ai_turn'];

const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => Number(v || 0) || 0;
export const dayOf = (iso) => new Date(iso).toISOString().slice(0, 10);
export const utcMonth = (at = Date.now()) => new Date(at).toISOString().slice(0, 7);
export const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

// The UTC range of a month: from its first midnight to the next month's.
export function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)).toISOString(), to: new Date(Date.UTC(y, m, 1)).toISOString() };
}
export const inRange = (line, range) => line.created_at >= range.from && line.created_at < range.to;

const counts = (line) => USAGE_KINDS.includes(line.kind) && RENDR_PAID_BASES.includes(line.basis) && ['settled', 'failed'].includes(line.state);

// One provider's month: what Rendr spent (settled and failed apart, at list and at what Rendr really pays), what
// members were charged for it (rd on priced lines), what plans and the free start covered (list_rd on those lines),
// and the margin. Every figure is 0 on a provider with no lines; margin_pct is null then (no divide by zero).
export function monthSummary(lines, provider) {
  const s = { provider, lines: 0, failed_lines: 0, settled_cost_usd: 0, failed_cost_usd: 0, real_cost_usd: 0, charged_rd: 0, included_rd: 0, free_start_rd: 0, free_repair_rd: 0, margin_usd: 0, margin_pct: null };
  let settled = 0; let failed = 0; let charged = 0; let included = 0; let free = 0; let repair = 0;
  for (const l of lines) {
    if (l.provider !== provider || !counts(l)) continue;
    const cost = num(l.cost_usd);
    if (l.state === 'failed') { s.failed_lines++; failed += cost; continue; }
    s.lines++;
    settled += cost;
    if (l.basis === 'priced') charged += num(l.rd);
    else if (l.basis === 'plan_included') included += num(l.list_rd);
    else if (l.basis === 'free_start') free += num(l.list_rd);
    else if (l.basis === 'free_repair') repair += num(l.list_rd);
  }
  s.settled_cost_usd = r2(settled); s.failed_cost_usd = r2(failed);
  s.real_cost_usd = r2(realCost(provider, settled));
  s.charged_rd = r2(charged); s.included_rd = r2(included); s.free_start_rd = r2(free); s.free_repair_rd = r2(repair);
  // A Rendr Dollar is charged at one US dollar (web/shared/pricing.js chargeUsd).
  s.margin_usd = r2(charged - realCost(provider, settled));
  s.margin_pct = charged > 0 ? Math.round((s.margin_usd / charged) * 1000) / 10 : null;
  return s;
}

// The last BURN_DAYS UTC days ending `today` (a YYYY-MM-DD), each with the provider's settled and failed cost at what
// Rendr really pays, and the average a day. Always BURN_DAYS entries, oldest first.
export function burn(lines, provider, today) {
  const days = [];
  for (let i = BURN_DAYS - 1; i >= 0; i--) days.push({ day: addDays(today, -i), cost_usd: 0 });
  const at = new Map(days.map((d) => [d.day, d]));
  for (const l of lines) {
    if (l.provider !== provider || !counts(l)) continue;
    const d = at.get(dayOf(l.created_at));
    if (d) d.cost_usd += realCost(provider, num(l.cost_usd));
  }
  let total = 0;
  for (const d of days) { d.cost_usd = r2(d.cost_usd); total += d.cost_usd; }
  return { days, per_day_usd: r2(total / BURN_DAYS), total_usd: r2(total) };
}

// The busiest FLOAT_WINDOW_MIN minutes of one provider's spend in the FLOAT_DAYS days ending `now`: the largest sum of
// cost over any window that long (settled and failed, at what Rendr really pays). `seen_usd` is that sum (0 with no
// lines) and `usd` is the burst the float uses: never under BURST_FLOOR_USD. Never above the sum of all the lines.
export function burst(lines, provider, now = Date.now(), { days = FLOAT_DAYS, windowMin = FLOAT_WINDOW_MIN, floorUsd = BURST_FLOOR_USD } = {}) {
  const since = now - days * DAY_MS;
  const pts = [];
  for (const l of lines) {
    if (l.provider !== provider || !counts(l)) continue;
    const t = Date.parse(l.created_at);
    if (!(t >= since && t <= now)) continue;
    pts.push({ t, usd: realCost(provider, num(l.cost_usd)) });
  }
  pts.sort((a, b) => a.t - b.t);
  const span = windowMin * 60e3;
  let best = 0; let sum = 0; let at = null; let head = 0;
  for (let i = 0; i < pts.length; i++) {
    sum += pts[i].usd;
    while (pts[i].t - pts[head].t > span) { sum -= pts[head].usd; head++; }
    if (sum > best) { best = sum; at = new Date(pts[head].t).toISOString(); }
  }
  const seen = r2(best);
  return { seen_usd: seen, usd: Math.max(seen, floorUsd), at, lines: pts.length, floor_usd: floorUsd, days, window_min: windowMin };
}

// The float a wallet keeps: FLOAT_SAFETY times the burst (the spend in one refill gap at the busiest rate), never
// under `adFloorUsd` (one whole ad at the dearest style, or a provider's own floor). An `override` from the Admin page
// replaces the gap, the float, or both. `gapMin` is the provider's own gap (the spec's); the typed gap wins over it.
export function floatNeeded(burstUsd, { gap_min = null, float_usd = null } = {}, { gapMin = GAP_MIN_DEFAULT, adFloorUsd = 0, floorWords = null, safety = FLOAT_SAFETY } = {}) {
  const typedGap = Number.isFinite(Number(gap_min)) && Number(gap_min) > 0 ? Number(gap_min) : null;
  const gap = typedGap ?? (Number.isFinite(Number(gapMin)) && Number(gapMin) > 0 ? Number(gapMin) : GAP_MIN_DEFAULT);
  const raw = r2(num(burstUsd) * safety);
  const floor = r2(num(adFloorUsd));
  const computed = Math.max(raw, floor);
  const typed = float_usd != null && float_usd !== '' && Number.isFinite(Number(float_usd)) && Number(float_usd) >= 0 ? r2(Number(float_usd)) : null;
  return { gap_min: gap, computed_usd: computed, usd: typed ?? computed, typed_usd: typed, gap_typed: gap_min != null && gap_min !== '' && typedGap != null, safety, ad_floor_usd: floor, floored_by_ad: floor > raw, floor_words: floor > raw ? floorWords || `One whole ad can cost ${money(floor)}, so the float never goes under that.` : null };
}

const money = (usd) => `$${Number(usd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// The one sentence the tile shows. `seen_usd` under the floor means the ledger showed less than the burst we count, and
// the sentence says so; a float held up by the whole ad's cost says that too.
export function floatLine(f, b) {
  const seen = b.seen_usd > 0 && b.seen_usd >= b.floor_usd ? `the busiest ${b.window_min} minutes we have seen spent ${money(b.seen_usd)}` : `the busiest ${b.window_min} minutes we have seen spent ${money(b.seen_usd)}, so we count ${money(b.floor_usd)}`;
  const head = f.typed_usd != null ? `Keep at least ${money(f.usd)} here (your figure)` : `Keep at least ${money(f.usd)} here`;
  const ad = f.floored_by_ad && f.typed_usd == null && f.floor_words ? ` ${f.floor_words}` : '';
  return `${head}: a refill can take up to ${f.gap_min} minutes and ${seen}.${ad}`;
}

// Where the float's numbers come from, in plain words, from the provider spec's `float` block (worker/wallets.js).
export function floatSource(spec, f, b) {
  const fl = spec?.float || {};
  const gap = f.gap_typed ? `The ${f.gap_min} minute gap is your figure.` : fl.gap_words || `The ${f.gap_min} minute gap is a worst case; the provider publishes no refill time.`;
  const burst = b.seen_usd >= b.floor_usd && b.seen_usd > 0 ? `The ${money(b.seen_usd)} is your busiest ${b.window_min} minutes in the last ${b.days} days.` : fl.burst_words || `The ${money(b.floor_usd)} is the floor we count.`;
  return `${gap} ${burst}`;
}

// Rounds a dollar figure up to the next step (the two numbers the owner copies over are round).
export const roundUpTo = (usd, step = 10) => Math.max(0, Math.ceil((num(usd) - 1e-9) / step) * step) || 0; // never -0
// "Set on KIE: top up $1,000 when the balance is under $450." The threshold is the float (rounded up to $10), the refill
// is the spec's (at least a day of the busiest day's spend, rounded to the provider's options).
export function setOnLine(spec, f) {
  const fl = spec?.float || {};
  const threshold = roundUpTo(f.usd, f.usd < 100 ? 5 : 10); // a small float to $5, so a $25 floor stays $25
  const refill = fl.refill_usd != null ? fl.refill_usd : roundUpTo(Math.max(f.usd, 0), 50);
  const base = `Set on ${spec?.name || 'the provider'}: top up ${money(refill)} when the balance is under ${money(threshold)}.`;
  return { line: fl.set_words ? `${base} ${fl.set_words}` : base, threshold_usd: threshold, refill_usd: refill, url: fl.billing_url || spec?.console_url || null };
}

// What the 30 minute balance snapshots (wallet_tick rows, {at, balance_usd}) have measured: a rise of a dollar or more
// between two snapshots is a top-up landing, and the snapshot before it is the balance the provider refilled at. The
// gap is at most the time between the two snapshots. Null line with fewer than 2 snapshots.
export function measureTopUps(ticks, { minRiseUsd = 1 } = {}) {
  const pts = (ticks || []).filter((t) => typeof t.balance_usd === 'number' && t.at).map((t) => ({ at: t.at, usd: t.balance_usd })).sort((a, b) => (a.at < b.at ? -1 : 1));
  const out = { snapshots: pts.length, since: pts[0]?.at || null, until: pts[pts.length - 1]?.at || null, top_ups: 0, last: null, line: null };
  for (let i = 1; i < pts.length; i++) {
    const rise = r2(pts[i].usd - pts[i - 1].usd);
    if (rise < minRiseUsd) continue;
    out.top_ups++;
    out.last = { before_usd: pts[i - 1].usd, after_usd: pts[i].usd, added_usd: rise, from_at: pts[i - 1].at, to_at: pts[i].at, within_min: Math.max(1, Math.round((Date.parse(pts[i].at) - Date.parse(pts[i - 1].at)) / 60e3)) };
  }
  if (pts.length < 2) return out;
  const since = out.since.slice(0, 10);
  out.line = out.last
    ? `Measured from ${pts.length} snapshots since ${since}: ${out.top_ups} top-up${out.top_ups === 1 ? '' : 's'} seen; the last added ${money(out.last.added_usd)} when the balance was ${money(out.last.before_usd)} and landed within ${out.last.within_min} minutes.`
    : `Measured from ${pts.length} snapshots since ${since}: no top-up seen yet.`;
  return out;
}

// Days until the balance is gone at the burn: null when the balance is not known or nothing is burning.
export function runwayDays(balanceUsd, perDayUsd) {
  if (balanceUsd == null || !Number.isFinite(Number(balanceUsd))) return null;
  const burnRate = num(perDayUsd);
  if (burnRate <= 0) return null;
  return Math.max(0, Math.round((Number(balanceUsd) / burnRate) * 10) / 10);
}

// Our ledger's settled cost for the month against the provider's own figure. The difference is red above
// RECONCILE_RED_PCT of the provider's figure. The likely explaining lines come along: failed lines that still carry a
// cost (the provider billed them, our settled total leaves them out) and lines with no provider (we booked a cost the
// provider never saw). Null provider figure: nothing to compare, never red.
export function reconcile({ provider, ours_usd, provider_usd, lines = [] }) {
  const ours = r2(num(ours_usd));
  const theirs = provider_usd == null ? null : r2(Number(provider_usd));
  const diff = theirs == null ? null : r2(ours - theirs);
  const base = theirs == null ? null : Math.max(Math.abs(theirs), Math.abs(ours));
  const pct = diff == null ? null : base > 0 ? Math.round((Math.abs(diff) / base) * 1000) / 10 : 0;
  const mine = lines.filter((l) => USAGE_KINDS.includes(l.kind) && RENDR_PAID_BASES.includes(l.basis));
  const brief = (l) => ({ id: l.id, created_at: l.created_at, kind: l.kind, basis: l.basis, state: l.state, model_key: l.model_key || null, cost_usd: r2(num(l.cost_usd)), rd: r2(num(l.rd)) });
  return {
    provider, ours_usd: ours, provider_usd: theirs, diff_usd: diff, diff_pct: pct,
    red: pct != null && pct > RECONCILE_RED_PCT,
    suspects: {
      failed_with_cost: mine.filter((l) => l.provider === provider && l.state === 'failed' && num(l.cost_usd) > 0).map(brief),
      no_provider: mine.filter((l) => !l.provider && ['settled', 'failed'].includes(l.state) && num(l.cost_usd) > 0).map(brief),
    },
  };
}

// The month's lines as CSV for a spreadsheet: one header row, one row a line, fields quoted when they hold a comma,
// a quote or a line break.
export const CSV_HEADS = ['created_at', 'provider', 'kind', 'basis', 'state', 'model_key', 'cost_usd', 'real_cost_usd', 'rd', 'list_rd', 'id'];
const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function linesCsv(lines) {
  const rows = [CSV_HEADS.join(',')];
  for (const l of lines) {
    rows.push([l.created_at, l.provider || '', l.kind, l.basis, l.state, l.model_key || '', r2(num(l.cost_usd)), r2(realCost(l.provider, num(l.cost_usd))), r2(num(l.rd)), r2(num(l.list_rd)), l.id].map(cell).join(','));
  }
  return `${rows.join('\r\n')}\r\n`;
}
