// The Money view in Admin: Christian's profit dashboard for Rendr (in-house milestone 7, PRD inhouse-money-page).
// Owner only. One GET per range (GET /api/admin/money?from=&to=&group=) draws it all. Redesigned 2026-12-05 after
// Christian said "I don't even know what to look at. It's just a jumbled mess": it now reads top to bottom in the order
// he asks the questions:
//   1. the hero row: cash at Whop now, net profit for the range, the next payment due, the KIE balance;
//   2. Cash at Whop: available, pending and reserve as one bar, and the days held money is released;
//   3. Profit: where the range's revenue went (revenue, every cost, net profit) beside net profit by day, week or month;
//   4. Who to pay next: overdue first, then every payout date, the next 7 and 30 days against the cash, still owed;
//   5. KIE credits: the balance against the auto top-up line and the recent pace;
//   6. Details, folded: payouts by month, running costs, packs not credited.
// Every number the API returns is shown somewhere; the money math stays in worker/money.js. The only writes are the
// owner's own: Refresh from Whop (GET-only sync), running costs, and payments he sent a payee. The look is ax-* in
// theme.css, the shared pieces web/admin-kit.js.
import { api } from './api.js';
import { toast } from './grid.js';
import { keep } from './shared/i18n-core.js';
import { el, cls, heroTile, section, fold, skeleton, table, hoverLabel } from './admin-kit.js';

const usd = (v) => `${Number(v) < 0 ? '−' : ''}$${Math.abs(Number(v || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd0 = (v) => `${Number(v) < 0 ? '−' : ''}$${Math.abs(Math.round(Number(v || 0))).toLocaleString('en-US')}`;
const DAY = 86400e3;
const REFRESH_MS = 60e3;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
// The owner's own calendar day on his computer's clock, for the dates he enters: the day he paid someone and the month a
// running cost starts or ends. At 9 pm in New York it is still today, though the UTC day (iso) is already tomorrow. The
// page shows such a date as written (shortDay, monthName); the range presets stay UTC days, as the Worker counts them.
const localDay = (ms = Date.now()) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// The same sentence the Worker answers with (worker/affiliates.js STAGING_LOCKED), shown above disabled write buttons.
const STAGING_LOCKED = 'Staging shares the live database, so payouts, partners and running costs can only be changed on the live site.';
// A payout or running cost write the Worker would refuse: on staging (staging_locked) or for its read-only login.
const writesOff = (d) => Boolean(d?.staging_locked || d?.view_only);
const utc = (d) => new Date(`${d}T00:00:00Z`);
const shortDay = (d) => utc(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const span = (a, b) => (a === b ? shortDay(a) : `${shortDay(a)} – ${shortDay(b)}`);
const clock = (t) => new Date(t).toISOString().slice(11, 16);

const PRESETS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['last_month', 'Last month'], ['custom', 'Custom'],
];
const GROUPS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']];
const REVENUE = [['plans', 'Plans'], ['seats', 'Seats'], ['usage_tabs', 'Usage tabs'], ['packs', 'Packs'], ['other', 'Other']];
const COSTS = [
  ['provider', 'Provider credits'], ['whop_fees', 'Whop fees'], ['affiliates_whop', 'Whop affiliates'], ['affiliates_partners', 'Adam and partners'],
  ['chase', 'Chase'], ['clark', 'Clark'], ['running', 'Running costs'], ['disputes', 'Disputes'], ['dispute_fees', 'Dispute fees'],
];
const PAYEE = { chase: 'Chase', clark: 'Clark' };
const CHART_TITLE = { day: 'Net profit by day', week: 'Net profit by week', month: 'Net profit by month' };
const TABLE_TITLE = { day: 'By day', week: 'By week', month: 'By month' };
// Payment lines whose label is Rendr's own words (the rest are partner names, kept as they are).
const OWN_LINES = ['kie', 'openai', 'chase', 'clark', 'running'];

// The range a preset means, in UTC days (the page and the Worker count days in UTC).
export function presetRange(id, now = Date.now()) {
  const today = iso(now);
  const m = today.slice(0, 7);
  if (id === 'today') return { from: today, to: today };
  if (id === 'yesterday') { const y = iso(now - DAY); return { from: y, to: y }; }
  if (id === '7d') return { from: iso(now - 6 * DAY), to: today };
  if (id === '30d') return { from: iso(now - 29 * DAY), to: today };
  if (id === 'last_month') { const end = iso(Date.parse(`${m}-01T00:00:00Z`) - DAY); return { from: `${end.slice(0, 7)}-01`, to: end }; }
  return { from: `${m}-01`, to: today };
}

// The Who you pay list (Christian, 2026-12-05), worked out in the page from the API's own figures; no new money math.
// Each payment row gets the cash left after it: cash at Whop (available plus pending, cash_at_whop_usd), plus every
// hold release up to that day (the same releases withCash counts, inside the 30 days), less the payout date's
// due_by_usd (every payment due up to that day, KIE and OpenAI at the recent pace included), with the payments of
// the same day taken off one after another. `short` marks a row that leaves less than zero; `left` is null when Whop's
// balance could not be read. Release rows come first on their day.
export function payTimeline(f, releases = []) {
  const cents = (v) => Math.round(Number(v || 0) * 100);
  const start = f.cash_at_whop_usd == null ? null : cents(f.cash_at_whop_usd);
  const last = iso(Date.parse(`${f.today}T00:00:00Z`) + (f.horizon_days || 30) * DAY);
  const rel = (releases || []).filter((r) => r.date > f.today && r.date <= last).map((r) => ({ kind: 'release', date: r.date, usd: Number(r.amount_usd), payments: r.payments }));
  const pays = [];
  for (const p of f.payout_dates || []) {
    let spent = cents(p.due_by_usd) - p.items.reduce((a, x) => a + cents(x.usd), 0);
    for (const x of p.items) {
      spent += cents(x.usd);
      pays.push({ kind: 'pay', date: p.date, id: x.id, label: x.label, usd: Number(x.usd), overdue: Boolean(x.overdue), spent });
    }
  }
  const events = [...rel, ...pays].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === b.kind ? 0 : a.kind === 'release' ? -1 : 1));
  for (const e of events) {
    if (e.kind !== 'pay') continue;
    const freed = rel.filter((r) => r.date <= e.date).reduce((a, r) => a + cents(r.usd), 0);
    e.left = start == null ? null : (start + freed - e.spent) / 100;
    e.short = e.left != null && e.left < 0;
    delete e.spent;
  }
  return events;
}

// A row of pill buttons, the one picked lit.
export function segmented(items, on, pick) {
  const seg = el('div', 'segmented ax-seg');
  for (const [id, label] of items) {
    const b = el('button', id === on ? 'on' : null, label); b.type = 'button';
    b.addEventListener('click', () => pick(id));
    seg.append(b);
  }
  return seg;
}

// A small figure: label, value and an optional line under it.
function stat(label, value, sub, tone) {
  const it = el('div', cls('ax-stat', tone && `ax-${tone}`));
  it.append(el('span', 'ax-stat-label', label), el('span', 'ax-stat-value', value));
  if (sub) it.append(el('span', 'ax-note', sub));
  return it;
}

// A legend line: a swatch (optional), the name, the value and an optional note.
function legendItem(label, value, swatch, note) {
  const item = el('div', 'ax-legend-item');
  const name = el('span', 'ax-legend-name');
  if (swatch) name.append(el('i', cls('ax-sw', swatch)));
  name.append(el('span', null, label));
  item.append(name, el('span', 'ax-legend-value', value));
  if (note) item.append(el('span', 'ax-note', note));
  return item;
}

class MoneyView {
  constructor(root) {
    this.root = root;
    this.preset = 'month';
    this.group = 'day';
    this.custom = presetRange('month');
    this.data = null;
  }

  // quiet: the 60-second refresh. No dimming, no toast on an error (the next one tries again), folds stay as they were.
  async load({ quiet = false } = {}) {
    const r = this.preset === 'custom' ? this.custom : presetRange(this.preset);
    this.root.classList.add('ax');
    if (!this.data) this.root.replaceChildren(skeleton(4, [200, 360, 280]));
    else if (!quiet) this.root.classList.add('ax-busy');
    this.loading = true;
    let d;
    try { d = await api('GET', `/api/admin/money?from=${r.from}&to=${r.to}&group=${this.group}`); } catch (e) {
      this.loading = false;
      if (!quiet) toast(e.message, null, null, { error: true });
      this.root.classList.remove('ax-busy');
      return;
    }
    this.loading = false;
    this.data = d;
    this.loadedAt = Date.now();
    this.root.classList.remove('ax-busy');
    this.render();
  }

  // "Constantly updating" (Christian, 2026-12-05): while the Money view shows and the browser tab is visible, the data
  // is read again every REFRESH_MS; hidden, nothing runs; back in view after a while, it reads at once. A refresh
  // waits while he types or has a payment form open, so nothing he is doing is lost.
  visible() { return !document.hidden && this.root.isConnected && !this.root.closest('[hidden]'); }
  busy() {
    const a = document.activeElement;
    return this.loading || Boolean(this.root.querySelector('.ax-pay-form')) || Boolean(a && this.root.contains(a) && a.matches('input,select,textarea'));
  }
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (!this.visible() || !this.data) return;
      this.stamp();
      if (Date.now() - this.loadedAt >= REFRESH_MS && !this.busy()) this.load({ quiet: true });
    }, 1000);
    document.addEventListener('visibilitychange', () => {
      if (this.visible() && this.data && Date.now() - this.loadedAt > 10e3 && !this.busy()) this.load({ quiet: true });
    });
  }
  stamp() {
    if (!this.ago) return;
    const sec = Math.max(0, Math.round((Date.now() - this.loadedAt) / 1000));
    this.ago.textContent = sec < 5 ? 'Updated just now' : sec < 60 ? `Updated ${sec}s ago` : `Updated ${Math.floor(sec / 60)} min ago`;
  }

  async refresh(btn) {
    btn.disabled = true;
    try {
      const r = await api('POST', '/api/admin/money/sync', {});
      if (r.skipped === 'no_whop') toast('This copy has no Whop settings');
      else toast(`Read ${r.payments_seen} payments from Whop`);
    } catch (e) { toast(e.message, null, null, { error: true }); }
    btn.disabled = false;
    await this.load();
  }

  render() {
    const d = this.data;
    this.root.classList.toggle('ax-enter', !this.drawn);
    this.drawn = true;
    // Folds he opened stay open across a refresh (keyed by their English title, data-fold).
    const open = new Map([...this.root.querySelectorAll('details[data-fold]')].map((x) => [x.dataset.fold, x.open]));
    this.root.replaceChildren(...[this.bar(d), this.locked(d), this.hero(d), this.cash(d), this.profit(d), this.pay(d), this.credits(d), this.details(d)].filter(Boolean));
    for (const x of this.root.querySelectorAll('details[data-fold]')) if (open.has(x.dataset.fold)) x.open = open.get(x.dataset.fold);
    this.stamp();
  }

  bar(d) {
    const wrap = el('div', 'ax-bar');
    wrap.append(el('h2', 'ax-title', 'Money'));
    const meta = el('span', 'ax-note', d.synced_at ? `Synced ${clock(d.synced_at)} UTC` : 'Not synced from Whop yet');
    if (d.fees_left) meta.textContent += ` · ${d.fees_left} payments still reading fees`;
    if (d.env === 'sandbox') meta.textContent += ' · Whop sandbox';
    const refresh = el('button', 'pill-btn ghost', 'Refresh from Whop'); refresh.type = 'button';
    refresh.disabled = Boolean(d.view_only);
    refresh.addEventListener('click', () => this.refresh(refresh));
    this.ago = el('span', 'ax-note ax-ago');
    this.ago.setAttribute('aria-live', 'off');
    const side = el('div', 'ax-bar-side');
    side.append(this.ago, meta, refresh);
    wrap.append(side);
    return wrap;
  }

  // Why the write buttons are disabled, when they are (review findings, 2026-12-06). staging_locked: this Worker runs on
  // Whop's sandbox and shares the live database, so it refuses every payout and running cost write (worker/affiliates.js
  // refuseOnStaging). view_only: staging's read-only admin login, whose every write answers Owner only, Refresh included.
  locked(d) {
    if (!d.staging_locked && !d.view_only) return null;
    const box = el('div', 'ax-locked');
    if (d.staging_locked) box.append(el('p', 'ax-line', STAGING_LOCKED));
    if (d.view_only) box.append(el('p', 'ax-line', 'This test login can only look. Log in with the owner account to refresh from Whop.'));
    return box;
  }

  // One number per question, in the order Christian asks them.
  hero(d) {
    const t = d.totals; const { balance: wb } = d.cash; // Whop's balance (named so it never reads like the old top-bar balance)
    const f = d.cash_needed; const rv = d.forecast;
    const row = el('div', 'ax-hero');
    const cashSub = wb ? `${wb.pending_usd == null ? '–' : usd(wb.pending_usd)} pending · ${wb.reserve_usd == null ? '–' : usd(wb.reserve_usd)} in reserve` : `${usd(d.cash.on_hold_usd)} on hold`;
    row.append(heroTile(wb?.available_usd != null
      ? { label: 'Cash at Whop', key: 'mo-cash', value: wb.available_usd, format: usd, sub: cashSub }
      : { label: 'Cash at Whop', text: '–', sub: cashSub }));

    row.append(heroTile({ label: 'Net profit', key: 'mo-net', value: t.net_usd, format: usd, tone: t.net_usd < 0 ? 'loss' : 'win',
      sub: t.margin_percent == null ? 'No revenue yet' : `${t.margin_percent}% net margin on ${usd(t.revenue_usd)} revenue` }));

    // What the next 30 days of payments leave in cash (the Who you pay list ends on the same figure).
    const late = f && f.overdue_usd > 0;
    const due = f ? (late ? `Overdue: ${f.overdue.map((x) => x.label).join(', ')}` : `${usd(f.next_30_usd)} to pay in 30 days`) : null;
    row.append(heroTile(f && f.left_after_30_usd != null
      ? { label: 'Cash after 30 days', key: 'mo-after', value: f.left_after_30_usd, format: usd, sub: due, tone: [late && 'due', f.left_after_30_usd < 0 && 'loss'].filter(Boolean) }
      : { label: 'Cash after 30 days', text: '–', sub: due, tone: late ? 'due' : null }));

    const days = rv.paces[0]?.in_house?.days_left;
    row.append(heroTile(rv.balance_usd == null
      ? { label: 'KIE balance', text: '–', sub: 'Not read yet' }
      : { label: 'KIE balance', key: 'mo-kie', value: rv.balance_usd, format: usd, sub: days == null ? null : `About ${days} days of credits left` }));
    return row;
  }

  cash(d) {
    const c = d.cash; const { balance: wb } = c;
    const s = section('Cash at Whop', 'Whop holds some money in reserve against chargebacks');
    const grid = el('div', 'ax-two');
    const left = el('div', 'ax-card');
    if (wb) {
      const parts = [['Available', wb.available_usd, 'ax-seg-a'], ['Pending', wb.pending_usd, 'ax-seg-b'], ['In reserve', wb.reserve_usd, 'ax-seg-c']];
      const total = parts.reduce((a, [, v]) => a + Math.max(0, Number(v || 0)), 0);
      const head = el('div', 'ax-card-head');
      head.append(el('span', 'ax-card-label', 'Total'), el('span', 'ax-card-value', wb.total_usd == null ? '–' : usd(wb.total_usd)));
      left.append(head);
      const bar = el('div', 'ax-stack');
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', parts.map(([l, v]) => `${l} ${v == null ? '–' : usd(v)}`).join(', '));
      for (const [, v, k] of parts) { const i = el('i', k); i.style.flexGrow = String(total ? Math.max(0, Number(v || 0)) / total : 0); bar.append(i); }
      left.append(bar);
      const legend = el('div', 'ax-legend');
      for (const [label, v, k] of parts) legend.append(legendItem(label, v == null ? '–' : usd(v), k));
      left.append(legend);
      if (wb.settlements?.length) {
        const { node, body } = fold('Pending, by the day it clears', `${wb.settlements.length}`);
        body.append(table(['Date', 'Amount'], wb.settlements.map((x) => [shortDay(x.date), x.amount_usd == null ? '–' : usd(x.amount_usd)]), (i) => i === 1));
        left.append(node);
      }
    } else {
      left.append(el('p', 'ax-line', c.balance_note === 'error'
        ? 'Whop did not answer for the balance just now. The holds above come from each payment.'
        : 'Your Whop key needs the balance permission (company:balance:read) to show available, pending and reserve. The holds above come from each payment.'));
    }
    grid.append(left);

    // Holds: what each payment's hold releases, by day.
    const right = el('div', 'ax-card');
    const head = el('div', 'ax-card-head');
    head.append(el('span', 'ax-card-label', 'On hold from payments'), el('span', 'ax-card-value', usd(c.on_hold_usd)));
    right.append(head);
    if (c.releases.length) {
      right.append(el('span', 'ax-note', `Next release ${shortDay(c.releases[0].date)}`));
      const max = Math.max(...c.releases.map((r) => r.amount_usd), 1);
      const list = el('div', 'ax-bars');
      for (const r of c.releases.slice(0, 12)) {
        const row = el('div', 'ax-bar-row');
        const track = el('div', 'ax-track'); const fill = el('i'); fill.style.width = `${(r.amount_usd / max) * 100}%`; track.append(fill);
        row.append(el('span', 'ax-bar-label', shortDay(r.date)), track, el('span', 'ax-bar-value', usd(r.amount_usd)));
        row.title = `${r.payments} payments`;
        list.append(row);
      }
      right.append(list);
    } else right.append(el('p', 'ax-line', 'Nothing on hold'));
    grid.append(right);
    s.append(grid);
    return s;
  }

  profit(d) {
    const t = d.totals;
    const presets = segmented(PRESETS, this.preset, (id) => { this.preset = id; if (id !== 'custom') this.load(); else this.render(); });
    let custom = null;
    if (this.preset === 'custom') {
      custom = el('span', 'ax-custom');
      const from = el('input', 'field st-date'); from.type = 'date'; from.value = this.custom.from; from.setAttribute('aria-label', 'Start date');
      const to = el('input', 'field st-date'); to.type = 'date'; to.value = this.custom.to; to.setAttribute('aria-label', 'End date');
      const go = () => { if (from.value && to.value) { this.custom = { from: from.value, to: to.value }; this.load(); } };
      from.addEventListener('change', go); to.addEventListener('change', go);
      custom.append(from, to);
    }
    const s = section('Profit', presets, custom);
    s.append(el('p', 'ax-span', span(d.range.from, d.range.to)));
    if (d.running_this_month_usd === 0) s.append(el('p', 'ax-alert', 'No running costs for this month, so profit and Clark\'s share are too high. Add them under Running costs.'));
    if (d.non_plan_affiliate_usd > 0) s.append(el('p', 'ax-alert', `Whop paid affiliates ${usd(d.non_plan_affiliate_usd)} on payments that are not plans. Partners should earn on plans only.`));

    const grid = el('div', 'ax-two ax-two-profit');
    grid.append(this.waterfall(d), this.chart(d));
    s.append(grid);

    const m = d.members;
    const strip = el('div', 'ax-strip');
    strip.append(stat('New customers', String(m.new), 'First plan payment'), stat('Churned', String(m.churned), 'Membership ended'), stat('Active members', String(m.active), 'Right now'), stat('On trial', String(m.trialing), 'Right now'));
    s.append(strip);

    const { node, body } = fold(TABLE_TITLE[d.range.group], `${t.payments} payments`);
    body.append(table(['Date', 'Revenue', 'Costs', 'Net profit', 'Margin', 'Payments', 'New customers'], [...d.series].reverse().map((b) => [
      span(b.from, b.to), usd(b.revenue_usd), usd(b.costs_usd), el('span', cls('ax-strong', b.net_usd < 0 && 'ax-neg'), usd(b.net_usd)),
      b.margin_percent == null ? '–' : `${b.margin_percent}%`, String(b.payments), String(b.new_members),
    ]), (i) => i > 0));
    s.append(node);
    return s;
  }

  // Where the range's revenue went: revenue, each cost taken off it (largest first), and what is left.
  waterfall(d) {
    const t = d.totals;
    const card = el('div', 'ax-card');
    const head = el('div', 'ax-card-head');
    head.append(el('span', 'ax-card-label', 'Where the money went'), el('span', 'ax-note', 'Before sales tax, after refunds'));
    card.append(head);
    const rev = Number(t.revenue_usd || 0); const net = Number(t.net_usd || 0);
    const lo = Math.min(0, net); const hi = Math.max(rev, 0);
    const size = (hi - lo) || 1;
    const at = (v) => `${((v - lo) / size) * 100}%`;
    const width = (a, b) => `${(Math.abs(b - a) / size) * 100}%`;
    const rows = el('div', 'ax-fall');
    const row = (label, sub, from, to, value, kind, share) => {
      const r = el('div', cls('ax-fall-row', kind));
      const name = el('div', 'ax-fall-name'); name.append(el('span', null, label)); if (sub) name.append(el('span', 'ax-note', sub));
      const track = el('div', 'ax-fall-track');
      const bar = el('i'); bar.style.left = at(Math.min(from, to)); bar.style.width = width(from, to);
      track.append(bar);
      r.append(name, track, el('span', 'ax-fall-value', value), el('span', 'ax-fall-pct', share || ''));
      return { r, track, bar };
    };
    // Revenue, its bar split by where the money came from.
    const top = row('Revenue', `${t.payments} payments`, 0, rev, usd(rev), 'ax-fall-rev');
    top.bar.remove();
    let x = 0;
    for (const [k] of REVENUE) {
      const v = Number(t.revenue[k] || 0); if (v <= 0) continue;
      const seg = el('b', `ax-rev-${k}`); seg.style.left = at(x); seg.style.width = width(x, x + v); x += v;
      top.track.append(seg);
    }
    rows.append(top.r);
    const sub = { disputes: t.disputes ? `${t.disputes} opened` : null, whop_fees: t.fees_pending ? `${t.fees_pending} still reading` : null };
    let left = rev;
    for (const [k, label] of [...COSTS].sort((a, b) => (t.costs[b[0]] || 0) - (t.costs[a[0]] || 0))) {
      const v = Number(t.costs[k] || 0);
      rows.append(row(label, sub[k] || null, left, left - v, v ? `−${usd(v)}` : usd(0), cls('ax-fall-cost', !v && 'ax-zero'), rev > 0 && v ? `${Math.round((v / rev) * 100)}%` : '').r);
      left -= v;
    }
    rows.append(row('Net profit', null, 0, net, usd(net), cls('ax-fall-net', net < 0 && 'ax-neg'), t.margin_percent == null ? '' : `${t.margin_percent}%`).r);
    card.append(rows);

    // What the revenue bar is made of, then the refunds already taken off it.
    const legend = el('div', 'ax-legend ax-legend-rev');
    for (const [k, label] of REVENUE) if (k !== 'other' || t.revenue.other) legend.append(legendItem(label, usd(t.revenue[k]), `ax-rev-${k}`));
    legend.append(legendItem('Refunds taken off', usd(t.refunds_usd || 0), null, t.refunds ? `${t.refunds} payments` : null));
    // Rendr Dollars given back are not cash: their own line, outside revenue and net profit.
    if (t.rd_refunds_usd) legend.append(legendItem('Rendr Dollar refunds', usd(t.rd_refunds_usd), null, 'Not cash, not taken off revenue'));
    card.append(legend);
    card.append(el('p', 'ax-line', 'Chase, Clark and running costs are monthly, spread evenly over the days of the month. Disputes count the money at stake on the day one opens, plus Whop\'s $15 fee. Team-key clips are not a Rendr cost.'));
    return card;
  }

  chart(d) {
    const card = el('div', 'ax-card ax-chart-card');
    const head = el('div', 'ax-card-head');
    head.append(el('span', 'ax-card-label', CHART_TITLE[d.range.group]), segmented(GROUPS, d.range.group, (id) => { this.group = id; this.load(); }));
    card.append(head);
    const vals = d.series.map((b) => Number(b.net_usd || 0));
    const top = Math.max(0, ...vals); const bottom = Math.min(0, ...vals);
    const range = (top - bottom) || 1;
    const box = el('div', 'ax-chart');
    const axis = el('div', 'ax-axis');
    const tick = (v) => { const s = el('span', null, usd0(v)); s.style.top = `${((top - v) / range) * 100}%`; return s; };
    axis.append(tick(top));
    if (top > 0 && bottom < 0) axis.append(tick(0));
    axis.append(tick(bottom));
    keep(axis);
    const plot = el('div', 'ax-plot');
    const zero = el('i', 'ax-zero-line'); zero.style.top = `${(top / range) * 100}%`;
    plot.append(zero);
    const tip = hoverLabel(box);
    d.series.forEach((b, n) => {
      const col = el('div', 'ax-col');
      const v = Number(b.net_usd || 0);
      const bar = el('i', v < 0 ? 'neg' : null);
      bar.style.top = `${((top - Math.max(v, 0)) / range) * 100}%`;
      bar.style.height = `${(Math.abs(v) / range) * 100}%`;
      bar.style.animationDelay = `${Math.min(n * 18, 400)}ms`;
      col.append(bar);
      const label = `${span(b.from, b.to)}: ${usd(b.net_usd)}`;
      col.setAttribute('aria-label', label);
      col.addEventListener('pointerenter', () => tip.show(col, label));
      col.addEventListener('pointerleave', () => tip.hide());
      plot.append(col);
    });
    box.append(axis, plot);
    card.append(box);
    if (d.series.length) {
      const xa = el('div', 'ax-xaxis');
      xa.append(el('span', null, span(d.series[0].from, d.series[0].to)), el('span', null, span(d.series.at(-1).from, d.series.at(-1).to)));
      keep(xa);
      card.append(xa);
    }
    const tot = el('div', 'ax-chart-totals');
    tot.append(stat('Revenue', usd(d.totals.revenue_usd)), stat('Costs', usd(d.totals.costs_usd)), stat('Net profit', usd(d.totals.net_usd), null, d.totals.net_usd < 0 ? 'loss' : null));
    card.append(tot);
    return card;
  }

  // Who you pay (Christian, 2026-12-05: one place that says who, by when, and what it does to the cash). One dated list:
  // cash at Whop now, then every payment due in the next 30 days (worker/money.js cashForecast) with the hold releases
  // on their days, each row with the cash left after it (payTimeline, worked out in the page from the API's figures),
  // red when it would leave less than zero, red with Overdue when it is late, and Mark paid on the row.
  pay(d) {
    const f = d.cash_needed;
    const s = section('Who you pay', 'Estimates from the last 30 days');
    if (!f) return s;
    const list = el('ol', 'ax-pay');
    if (f.cash_at_whop_usd != null) {
      const start = el('li', 'ax-pay-row ax-pay-edge');
      const what = el('div', 'ax-pay-who'); what.append(el('span', 'ax-pay-name', 'Cash at Whop now'), el('span', 'ax-note', 'Available plus pending'));
      start.append(el('span'), what, el('span'), this.left(f.cash_at_whop_usd), el('span'));
      list.append(start);
    }
    const events = payTimeline(f, d.cash.releases);
    for (const e of events) list.append(e.kind === 'release' ? this.releaseRow(e) : this.payRow(d, e));
    if (!events.some((e) => e.kind === 'pay')) list.append(el('li', 'ax-line', 'Nothing due in the next 30 days'));
    if (f.left_after_30_usd != null) {
      const end = el('li', cls('ax-pay-row', 'ax-pay-edge', f.left_after_30_usd < 0 && 'ax-short'));
      const what = el('div', 'ax-pay-who'); what.append(el('span', 'ax-pay-name', 'Left after 30 days'));
      // Held money (packs included) counts only from its release date (worker/money.js withCash).
      if (f.released_30_usd > 0) what.append(el('span', 'ax-note', `Includes ${usd(f.released_30_usd)} Whop releases from holds`));
      end.append(el('span'), what, el('span'), this.left(f.left_after_30_usd), el('span'));
      list.append(end);
    }
    s.append(list);
    if (f.left_after_30_usd != null && f.left_after_30_usd < 0) s.append(el('p', 'ax-alert ax-gap', `Whop holds ${usd(-f.left_after_30_usd)} less than the next 30 days need.`));
    s.append(el('p', 'ax-line', 'Cash left also takes off KIE auto top-ups and OpenAI at the recent pace.'));
    if (f.clark) s.append(el('p', 'ax-line', `Clark's 25% stays in the business, so it is not paid out here. Owed to him so far: ${usd(f.clark.owed_usd)} (${usd(f.clark.this_month_usd)} this month).`));

    s.append(this.owed(d));
    const { node, body } = fold('Cash needed', `${usd(f.next_7_usd)} · ${usd(f.next_30_usd)}`);
    const rows = f.lines.map((l) => {
      const name = el('span', null, l.label);
      if (!OWN_LINES.includes(l.id)) keep(name);
      return [name, usd(l.next_7_usd), usd(l.next_30_usd)];
    });
    rows.push([el('span', 'ax-strong', 'Total'), el('span', 'ax-strong', usd(f.next_7_usd)), el('span', 'ax-strong', usd(f.next_30_usd))]);
    body.append(table(['Payment', 'Next 7 days', 'Next 30 days'], rows, (i) => i > 0));
    body.append(el('p', 'ax-line', `Estimates. KIE is its auto top-up at the recent pace, OpenAI its recent cost a day. Chase is paid half on the 7th and half on the 28th of each month, from this month's pay projected from its days so far. Adam gets this month's share on the 7th of next month. Anything earned and not yet paid is overdue and due now. Running costs are next month's, on day ${f.payout_day}. Whop pays its own affiliates out of each payment.`));
    s.append(node);
    return s;
  }

  // The cash-left cell: a small label over the amount, red below zero.
  left(v) {
    const c = el('div', 'ax-pay-left');
    c.append(el('span', 'ax-note', 'Cash left'), el('span', cls('ax-pay-cash', v != null && v < 0 && 'ax-neg'), v == null ? '–' : usd(v)));
    return c;
  }

  dateCell(day) {
    const date = el('div', 'ax-date');
    const dt = utc(day);
    date.append(el('span', 'ax-date-m', dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })), el('span', 'ax-date-d', String(dt.getUTCDate())));
    keep(date);
    return date;
  }

  payRow(d, e) {
    const li = el('li', cls('ax-pay-row', e.overdue && 'ax-late', e.short && 'ax-short'));
    li.dataset.pay = e.id;
    const who = el('div', 'ax-pay-who');
    const name = el('span', 'ax-pay-name', e.label);
    if (!OWN_LINES.includes(e.id)) keep(name);
    const tags = el('span', 'ax-pay-tags');
    if (e.overdue) tags.append(el('span', 'ax-pill ax-pill-loss', 'Overdue'));
    if (e.short) tags.append(el('span', 'ax-pill ax-pill-loss', 'Not enough cash'));
    who.append(name, tags);
    // Payees whose payments are recorded here: hand-paid partners and Chase. Running costs and providers are not.
    const p = e.id === 'chase' ? d.payouts.find((x) => x.payee === 'chase') : e.id.startsWith('partner:') ? d.payouts.find((x) => x.payee === 'partner' && x.partner_id === e.id.slice(8)) : null;
    const act = el('div', 'ax-pay-act');
    if (p) {
      const b = el('button', 'pill-btn ghost', 'Mark paid'); b.type = 'button'; b.disabled = writesOff(d);
      b.addEventListener('click', () => this.payForm(li, p, e.usd));
      act.append(b);
    }
    // A row the Worker dates on its UTC today (overdue, or due now) shows the owner's own day, the one Mark paid fills in:
    // in an American evening the UTC day is already tomorrow (review finding, 2026-12-06). Other dates are real dates.
    const shown = e.date === d.cash_needed?.today ? localDay() : e.date;
    li.append(this.dateCell(shown), who, el('span', 'ax-pay-usd', usd(e.usd)), this.left(e.left), act);
    return li;
  }

  releaseRow(e) {
    const li = el('li', 'ax-pay-row ax-pay-rel');
    const who = el('div', 'ax-pay-who'); who.append(el('span', 'ax-pay-name', 'Whop releases holds'), el('span', 'ax-note', `${e.payments} payments`));
    li.append(this.dateCell(e.date), who, el('span', 'ax-pay-usd ax-pos', `+${usd(e.usd)}`), el('span'), el('span'));
    return li;
  }

  // Earned, paid and still owed per person, all months: quiet, folded, with the payment history and Add payment.
  owed(d) {
    const { node, body: box } = fold('Still owed', 'All months');
    const rows = [];
    for (const p of d.payouts) {
      const r = el('tr');
      const name = el('td', null);
      const who = el('span', 'ax-strong', p.payee === 'partner' ? p.name : PAYEE[p.payee]);
      if (p.payee === 'partner') keep(who);
      name.append(who);
      if (p.rate_percent) name.append(el('span', 'ax-note ax-block', `${p.rate_percent}% of plans`));
      const add = el('button', 'pill-btn ghost', 'Add payment'); add.type = 'button'; add.disabled = writesOff(d);
      add.addEventListener('click', () => this.payForm(r, p));
      const act = el('td', 'ax-num'); act.append(add);
      r.append(name, el('td', 'ax-num', usd(p.earned_total_usd)), el('td', 'ax-num', usd(p.paid_usd)), el('td', cls('ax-num', 'ax-strong', p.still_owed_usd < 0 && 'ax-pos'), usd(p.still_owed_usd)), act);
      rows.push(r);
      for (const x of p.payouts) {
        const h = el('tr', 'ax-subrow');
        const del = el('button', 'pill-btn ghost', 'Delete'); del.type = 'button'; del.disabled = writesOff(d);
        del.addEventListener('click', () => this.deletePayout(p, x));
        const note = el('span', null, x.note || ''); keep(note);
        const c1 = el('td', null); c1.append(el('span', 'ax-note ax-block', shortDay(x.paid_on)), note);
        const c5 = el('td', 'ax-num'); c5.append(del);
        h.append(c1, el('td'), el('td', 'ax-num', usd(x.amount_usd)), el('td'), c5);
        rows.push(h);
      }
    }
    box.append(table(['Payee', 'Earned', 'Paid so far', 'Still owed', ''], rows, (i) => i > 0));
    return node;
  }

  // The payment form, under a table row (Still owed) or a timeline row (Mark paid, the amount filled in).
  payForm(after, p, amountUsd = null) {
    if (after.nextElementSibling?.classList.contains('ax-pay-form')) return;
    const row = after.tagName === 'TR';
    const r = el(row ? 'tr' : 'li', row ? 'ax-subrow ax-pay-form' : 'ax-pay-form');
    const c = row ? el('td') : r; if (row) c.colSpan = 5;
    const f = el('form', 'ax-form');
    const day = el('input', 'field st-date'); day.type = 'date'; day.value = localDay(); day.setAttribute('aria-label', 'Day you paid');
    const amount = el('input', 'field'); amount.type = 'number'; amount.step = '0.01'; amount.min = '0.01'; amount.placeholder = 'Amount in dollars';
    if (amountUsd != null) amount.value = Number(amountUsd).toFixed(2);
    const note = el('input', 'field'); note.maxLength = 200; note.placeholder = 'Note (optional)';
    const save = el('button', 'pill-btn primary', 'Save payment'); save.type = 'submit';
    f.append(day, amount, note, save);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      save.disabled = true;
      const body = { paid_on: day.value, amount_usd: Number(amount.value), note: note.value };
      try {
        const r = p.payee === 'partner' ? await api('POST', `/api/admin/partners/${p.partner_id}/payouts`, body) : await api('POST', '/api/admin/money/payouts', { ...body, payee: p.payee });
        await this.load();
        // Undo deletes the payment just saved, through the same soft delete as the Delete button in Still owed.
        const x = r?.payout;
        if (x?.id) toast(`Saved ${usd(x.amount_usd)} paid to ${p.payee === 'partner' ? p.name : PAYEE[p.payee]}`, 'Undo', () => this.undoPayout(p, x));
      } catch (err) { toast(err.message, null, null, { error: true }); save.disabled = false; }
    });
    c.append(f); if (row) r.append(c);
    after.after(r);
    amount.focus();
  }

  async deletePayout(p, x) {
    if (!confirm(`Delete the ${usd(x.amount_usd)} payment of ${shortDay(x.paid_on)}?`)) return;
    await this.undoPayout(p, x);
  }

  async undoPayout(p, x) {
    try {
      if (p.payee === 'partner') await api('POST', `/api/admin/partners/${p.partner_id}/payouts/${x.id}/delete`, {});
      else await api('POST', `/api/admin/money/payouts/${x.id}/delete`, {});
      await this.load();
    } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  credits(d) {
    const f = d.forecast;
    const s = section('KIE credits', f.read_at ? `Read ${clock(f.read_at)} UTC` : 'Not read yet');
    const grid = el('div', 'ax-two ax-two-credits');
    const card = el('div', 'ax-card');
    const head = el('div', 'ax-card-head');
    head.append(el('span', 'ax-card-label', 'KIE balance'), el('span', 'ax-card-value', f.balance_usd == null ? '–' : usd(f.balance_usd)));
    card.append(head);
    if (f.balance_usd != null) {
      // The balance against the auto top-up line: the bar is the balance, the mark the line it tops up under.
      const max = Math.max(f.balance_usd, f.top_up.below_usd) * 1.25 || 1;
      const meter = el('div', cls('ax-meter', f.balance_usd < f.top_up.below_usd && 'ax-low'));
      const fill = el('i'); fill.style.width = `${(f.balance_usd / max) * 100}%`;
      const mark = el('b'); mark.style.left = `${(f.top_up.below_usd / max) * 100}%`;
      meter.append(fill, mark);
      card.append(meter, el('span', 'ax-note', `Auto top-up under ${usd0(f.top_up.below_usd)}`));
    }
    grid.append(card);
    const p = f.paces[0];
    const charge = (c) => (c == null ? '–' : c.count ? `${usd0(c.usd)} (${c.count}×)` : '$0');
    const stats = el('div', 'ax-card ax-stats');
    if (p) {
      stats.append(
        stat('Credits used a day', p.in_house.per_day_usd == null ? '–' : usd(p.in_house.per_day_usd), `The last ${p.window_days} days`),
        stat('Days left', p.in_house.days_left == null ? '–' : String(p.in_house.days_left)),
        stat('Auto top-up, next 7 days', charge(p.in_house.next_7)),
        stat('Auto top-up, next 30 days', charge(p.in_house.next_30)),
      );
    }
    grid.append(stats);
    s.append(grid);

    const { node, body } = fold('At the pace of');
    const rows = [];
    for (const x of f.paces) rows.push([`The last ${x.window_days} days`, x.in_house]);
    for (const x of f.paces) rows.push([`The last ${x.window_days} days, if every own-keys member switched`, x.all_switched]);
    body.append(table(['At the pace of', 'Credits used a day', 'Days left', 'Auto top-up, next 7 days', 'Auto top-up, next 30 days'], rows.map(([label, q]) => [label, q.per_day_usd == null ? '–' : usd(q.per_day_usd), q.days_left == null ? '–' : String(q.days_left), charge(q.next_7), charge(q.next_30)]), (i) => i > 0));
    body.append(el('p', 'ax-line', `This assumes each auto top-up charges ${usd0(f.top_up.pack_usd)} and adds ${usd0(f.top_up.credit_usd)} of credit when the balance falls under ${usd0(f.top_up.below_usd)}. If your KIE auto refill setting is different, change KIE_TOP_UP in worker/money.js.`));
    s.append(node);
    return s;
  }

  // The rest, folded: open only what needs attention.
  details(d) {
    const s = section('Details');
    s.append(this.months(d), this.running(d), this.packs(d));
    return s;
  }

  months(d) {
    const { node, body } = fold('Payouts by month', d.months[0] ? monthName(d.months[0].month) : null);
    body.append(table(['Month', 'Kept after Whop', 'Partners', 'Provider credits', 'Running costs', 'Chase', 'Dispute fees', 'Profit', 'Clark (25%)'], d.months.map((m) => [
      monthName(m.month), usd(m.kept_usd), usd(m.partners_usd), usd(m.provider_cost_usd), usd(m.running_costs_usd), usd(m.chase_usd), usd(m.dispute_fees_usd),
      el('span', cls('ax-strong', m.profit_usd < 0 && 'ax-neg'), usd(m.profit_usd)), usd(m.clark_usd),
    ]), (i) => i > 0));
    body.append(el('p', 'ax-line', 'Profit is what Rendr kept after Whop, less partners, provider credits, running costs, Chase and dispute fees. Clark gets 25% of a month\'s profit; a loss is not carried. Chase gets $600 plus 10% of plan and seat money above $3,000, after refunds and without sales tax.'));
    return node;
  }

  running(d) {
    const { node, body } = fold('Running costs', `${usd(d.running_this_month_usd)} this month`, d.running_this_month_usd === 0);
    const rows = d.costs_list.map((c) => {
      const name = el('span', null, c.label); keep(name);
      const note = el('span', null, c.note || ''); keep(note);
      const end = el('button', 'pill-btn ghost', c.to_month ? 'Reopen' : 'End'); end.type = 'button'; end.disabled = writesOff(d);
      end.addEventListener('click', () => this.endCost(c));
      const del = el('button', 'pill-btn ghost', 'Delete'); del.type = 'button'; del.disabled = writesOff(d);
      del.addEventListener('click', () => this.deleteCost(c));
      const act = el('span', 'ax-actions'); act.append(end, del);
      return [name, usd(c.amount_usd), monthName(c.from_month), c.to_month ? monthName(c.to_month) : 'Still running', note, act];
    });
    body.append(table(['Name', 'Per month', 'From', 'To', 'Note', ''], rows, (i) => i === 1 || i === 5));
    const f = el('form', 'ax-form ax-gap');
    const label = el('input', 'field'); label.maxLength = 60; label.placeholder = 'Name, like Cloudflare';
    const amount = el('input', 'field'); amount.type = 'number'; amount.step = '0.01'; amount.min = '0.01'; amount.placeholder = 'Per month in dollars';
    const from = el('input', 'field'); from.type = 'month'; from.value = localDay().slice(0, 7); from.setAttribute('aria-label', 'From month');
    const to = el('input', 'field'); to.type = 'month'; to.setAttribute('aria-label', 'To month (empty if it keeps running)');
    const note = el('input', 'field'); note.maxLength = 200; note.placeholder = 'Note (optional)';
    const add = el('button', 'pill-btn primary', 'Add a cost'); add.type = 'submit';
    f.append(label, amount, from, to, note, add);
    if (writesOff(d)) for (const x of f.elements) x.disabled = true;
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      add.disabled = true;
      try { await api('POST', '/api/admin/money/costs', { label: label.value, amount_usd: Number(amount.value), from_month: from.value, to_month: to.value || null, note: note.value }); await this.load(); } catch (err) { toast(err.message, null, null, { error: true }); add.disabled = false; }
    });
    body.append(f);
    return node;
  }

  async endCost(c) {
    const to = c.to_month ? null : localDay().slice(0, 7);
    try { await api('POST', `/api/admin/money/costs/${c.id}`, { to_month: to }); await this.load(); } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  async deleteCost(c) {
    if (!confirm(`Delete the running cost ${c.label}?`)) return;
    try { await api('POST', `/api/admin/money/costs/${c.id}/delete`, {}); await this.load(); } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  packs(d) {
    const n = d.packs_uncredited.length;
    const { node, body } = fold('Packs not credited', n ? String(n) : null, n > 0);
    if (!n) { body.append(el('p', 'ax-line', 'Every Rendr Dollar pack payment has its credit.')); return node; }
    node.classList.add('ax-fold-alert');
    body.append(el('p', 'ax-alert', 'These pack payments have no Rendr Dollars credited. Check each one in Whop.'));
    body.append(table(['Paid', 'Member', 'Pack', 'Amount'], d.packs_uncredited.map((p) => {
      const who = el('span', null, p.member || p.payment_id); keep(who);
      return [shortDay(p.paid_at.slice(0, 10)), who, p.pack, usd(p.amount_usd)];
    }), (i) => i === 3));
    return node;
  }
}

let view = null;
export function loadMoney() {
  const root = document.getElementById('admin-money');
  if (!view) { view = new MoneyView(root); view.start(); }
  return view.load();
}
