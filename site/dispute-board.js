// The Disputes view in Admin, beside Money (Christian, 2026-12-05: "view any disputes, like our win rate, all that
// stuff"). Owner only. One GET per range (GET /api/admin/disputes?from=&to=, worker/dispute-board.js). Redesigned
// 2026-12-05 to be read at a glance: a hero row (open cases and the money at stake, the win rate, the money disputed,
// won and lost, and the dispute rate against Whop's line), where the cases ended as one bar, then every case as a row
// with its status, its due date (close ones marked), its evidence PDF and the same File it now and Hold it buttons as
// the dispute emails (POST /api/admin/disputes/:id/approve and /hold). Cases still being fought come first, soonest due
// on top. The look is ax-* in theme.css, the shared pieces web/admin-kit.js.
import { api } from './api.js';
import { getToken } from './auth.js';
import { toast } from './grid.js';
import { keep } from './shared/i18n-core.js';
import { presetRange, segmented } from './money.js';
import { el, cls, heroTile, section, skeleton } from './admin-kit.js';

const DAY = 86400e3;
const usd = (v) => `$${Math.abs(Number(v || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (v, d = 1) => (v == null ? '–' : `${(v * 100).toFixed(d)}%`);
const shortDay = (t) => (t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '–');
const span = (a, b) => (a === b ? shortDay(`${a}T00:00:00Z`) : `${shortDay(`${a}T00:00:00Z`)} – ${shortDay(`${b}T00:00:00Z`)}`);

const PRESETS = [['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['last_month', 'Last month'], ['custom', 'Custom']];
const KIND = { dispute: 'Dispute', alert: 'Dispute alert', resolution: 'Resolution case' };
const STATUS = { open: 'Open', drafted: 'Draft ready', submitted: 'Filed', error: 'Sent back', won: 'Won', lost: 'Lost', closed: 'Closed' };
const ACTION = { file: 'File it now', hold: 'Hold it', release: 'Let it file on its own' };
// Where cases ended, in the bar and its legend.
const OUTCOMES = [['won', 'Won'], ['lost', 'Lost'], ['open', 'Open'], ['refunded', 'Refunded'], ['closed', 'Closed']];
const HEADS = ['Amount', 'Member', 'Status', 'Due', 'Evidence'];

// Days from now to a due date, counted in whole UTC days (0 is today, below 0 is past).
const daysTo = (t, now = Date.now()) => Math.floor((Date.parse(t) - Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`)) / DAY);

export class DisputeBoard {
  constructor(root) {
    this.root = root;
    this.preset = '30d';
    this.custom = presetRange('30d');
    this.data = null;
  }

  async load() {
    const r = this.preset === 'custom' ? this.custom : presetRange(this.preset);
    this.root.classList.add('ax');
    if (!this.data) this.root.replaceChildren(skeleton(4, [90, 300]));
    else this.root.classList.add('ax-busy');
    try { this.data = await api('GET', `/api/admin/disputes?from=${r.from}&to=${r.to}`); } catch (e) { toast(e.message, null, null, { error: true }); this.root.classList.remove('ax-busy'); return; }
    this.root.classList.remove('ax-busy');
    this.render();
  }

  render() {
    const d = this.data;
    this.root.classList.toggle('ax-enter', !this.drawn);
    this.drawn = true;
    this.root.replaceChildren(this.bar(d), this.hero(d), this.outcomes(d), this.table(d));
  }

  bar(d) {
    const wrap = el('div', 'ax-bar');
    wrap.append(el('h2', 'ax-title', 'Disputes'));
    const side = el('div', 'ax-bar-side');
    if (d.env === 'sandbox') side.append(el('span', 'ax-note', 'Whop sandbox'));
    if (this.preset === 'custom') {
      const c = el('span', 'ax-custom');
      const from = el('input', 'field st-date'); from.type = 'date'; from.value = this.custom.from; from.setAttribute('aria-label', 'Start date');
      const to = el('input', 'field st-date'); to.type = 'date'; to.value = this.custom.to; to.setAttribute('aria-label', 'End date');
      const go = () => { if (from.value && to.value) { this.custom = { from: from.value, to: to.value }; this.load(); } };
      from.addEventListener('change', go); to.addEventListener('change', go);
      c.append(from, to);
      side.append(c);
    }
    side.append(segmented(PRESETS, this.preset, (id) => { this.preset = id; if (id !== 'custom') this.load(); else this.render(); }));
    wrap.append(side);
    return wrap;
  }

  hero(d) {
    const c = d.counts; const m = d.money;
    const row = el('div', 'ax-hero');
    const pair = (...parts) => { const s = el('span', 'ax-hero-sub'); parts.forEach((p, i) => { if (i) s.append(el('span', 'ax-dot')); s.append(p); }); return s; };
    const bit = (label, value) => { const s = el('span'); s.append(el('span', null, label), ' ', el('b', null, value)); return s; };

    row.append(heroTile({ label: 'Open', key: 'dz-open', value: c.open, format: (v) => String(Math.round(v)), tone: c.open ? 'due' : null, sub: pair(bit('Money at stake', usd(m.at_stake_usd))) }));
    const decided = c.won + c.lost;
    row.append(heroTile(d.win_rate == null
      ? { label: 'Win rate', text: '–', sub: 'None decided yet' }
      : { label: 'Win rate', key: 'dz-win', value: d.win_rate * 100, format: (v) => `${Math.round(v)}%`, tone: d.win_rate < 0.5 ? 'loss' : 'win', sub: `${c.won} won of ${decided} decided` }));
    row.append(heroTile({ label: 'Disputed in all', key: 'dz-all', value: m.disputed_usd, format: usd, sub: pair(bit('Won', usd(m.won_usd)), bit('Lost', usd(m.lost_usd))) }));

    // The dispute rate on a scale that always shows Whop's line, the line marked.
    const r = d.rate;
    if (!r) row.append(heroTile({ label: 'Dispute rate', text: '–', sub: 'Not checked yet.' }));
    else {
      const sub = el('div', 'ax-rate');
      const max = Math.max(d.limit * 2, r.rate * 1.2) || 1;
      const meter = el('div', cls('ax-meter', r.over && 'ax-low'));
      const fill = el('i'); fill.style.width = `${Math.min(100, (r.rate / max) * 100)}%`;
      const mark = el('b'); mark.style.left = `${(d.limit / max) * 100}%`;
      meter.append(fill, mark);
      meter.setAttribute('role', 'img');
      meter.setAttribute('aria-label', `${pct(r.rate, 2)} / ${pct(d.limit, 1)}`);
      const line = el('span', 'ax-hero-sub');
      line.append(el('span', null, 'Whop\'s line'), ' ', el('b', null, pct(d.limit, 1)), el('span', 'ax-dot'), el('span', r.over ? 'ax-neg' : 'ax-pos', r.over ? 'Over the line' : 'Under the line'));
      sub.append(meter, line, el('span', 'ax-note', `${r.disputes} disputes in ${r.paid} paid charges`));
      if (r.day) sub.lastChild.title = `Checked ${shortDay(r.at)}.`;
      row.append(heroTile({ label: 'Dispute rate', key: 'dz-rate', value: r.rate * 100, format: (v) => `${v.toFixed(2)}%`, tone: r.over ? 'loss' : 'win', sub }));
    }
    return row;
  }

  // Where every case in the range ended, as one bar with its counts and money.
  outcomes(d) {
    const c = d.counts; const m = d.money;
    if (!c.total) return document.createDocumentFragment();
    const s = section('Cases', span(d.range.from, d.range.to), d.rate ? 'Last 30 days, checked once a day' : null);
    const card = el('div', 'ax-card');
    const bar = el('div', 'ax-stack ax-stack-tall');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', OUTCOMES.map(([k, l]) => `${l} ${c[k]}`).join(', '));
    for (const [k] of OUTCOMES) { if (!c[k]) continue; const i = el('i', `ax-out-${k}`); i.style.flexGrow = String(c[k]); bar.append(i); }
    card.append(bar);
    const legend = el('div', 'ax-legend');
    for (const [k, label] of OUTCOMES) {
      const item = el('div', cls('ax-legend-item', !c[k] && 'ax-zero'));
      const name = el('span', 'ax-legend-name'); name.append(el('i', cls('ax-sw', `ax-out-${k}`)), el('span', null, label));
      item.append(name, el('span', 'ax-legend-value', String(c[k])), el('span', 'ax-note', k === 'closed' ? 'Alerts and closed cases' : usd(k === 'open' ? m.at_stake_usd : m[`${k}_usd`])));
      legend.append(item);
    }
    card.append(legend);
    if (d.rate?.day) card.append(el('p', 'ax-line', `Checked ${shortDay(d.rate.at)}.`));
    s.append(card);
    return s;
  }

  table(d) {
    const s = section('Every case');
    if (!d.cases.length) {
      const empty = el('div', 'ax-card ax-empty');
      empty.append(el('i', 'ax-empty-mark'), el('p', 'ax-empty-title', 'No cases in these dates.'), el('p', 'ax-note', 'Nothing to answer. Every charge in these dates stands.'));
      s.append(empty);
      return s;
    }
    // Cases still being fought first, soonest due on top; the rest newest first, as the API sends them.
    const open = d.cases.filter((c) => c.bucket === 'open').sort((a, b) => (a.due_at || '9') < (b.due_at || '9') ? -1 : 1);
    const list = el('div', 'ax-cases');
    const head = el('div', 'ax-case ax-case-head');
    for (const h of [...HEADS, '']) head.append(el('span', null, h));
    list.append(head);
    for (const c of [...open, ...d.cases.filter((x) => x.bucket !== 'open')]) list.append(this.row(c));
    s.append(list);
    return s;
  }

  row(c) {
    const r = el('div', cls('ax-case', c.bucket === 'open' && 'ax-case-open'));
    r.dataset.case = c.id;

    const money = el('div', 'ax-case-money');
    money.append(el('span', 'ax-case-amount', usd(c.amount_usd)), el('span', 'ax-note', KIND[c.kind] || c.kind));

    const who = el('div', 'ax-case-who');
    const name = el('span', 'ax-case-name', c.member || c.whop_id); keep(name);
    const reason = el('span', 'ax-note', c.reason ? c.reason.replace(/_/g, ' ') : '–'); keep(reason);
    const opened = el('span', 'ax-note'); opened.append(el('span', null, 'Opened'), ` ${shortDay(c.opened_at)}`);
    who.append(name, reason, opened);

    let status = STATUS[c.status] || c.status;
    if (c.held) status = `${status}, on hold`;
    else if (c.waiting_approval) status = `${status}, needs your approval`;
    else if (c.file_at && c.status === 'drafted') status = `${status}, files ${shortDay(c.file_at)}`;
    const st = el('div', 'ax-case-status');
    const pill = el('span', cls('ax-pill', { won: 'ax-pill-win', lost: 'ax-pill-loss', open: 'ax-pill-open' }[c.bucket] || 'ax-pill-flat', c.status === 'error' && 'ax-pill-loss'), status);
    if (c.error) pill.title = c.error;
    st.append(pill);
    // Whop's outcome, when it says more than the status pill already does.
    if (c.outcome && c.outcome.toLowerCase() !== String(STATUS[c.status] || '').toLowerCase()) { const outcome = el('span', 'ax-note', c.outcome); keep(outcome); st.append(outcome); }

    // Due: the date, and for a case still open how close it is (3 days or less is marked).
    const due = el('div', 'ax-case-due');
    due.append(el('span', 'ax-case-date', shortDay(c.due_at)));
    if (c.due_at && c.bucket === 'open') {
      const n = daysTo(c.due_at);
      if (n < 0) { due.append(el('span', 'ax-pill ax-pill-loss', 'Past due')); r.classList.add('ax-urgent'); }
      else if (n === 0) { due.append(el('span', 'ax-pill ax-pill-loss', 'Due today')); r.classList.add('ax-urgent'); }
      else if (n === 1) { due.append(el('span', 'ax-pill ax-pill-loss', 'Due tomorrow')); r.classList.add('ax-urgent'); }
      else if (n <= 3) { due.append(el('span', 'ax-pill ax-pill-loss', `${n} days left`)); r.classList.add('ax-urgent'); }
      else due.append(el('span', 'ax-note', `${n} days left`));
    }

    const pdf = el('div', 'ax-case-pdf');
    if (c.pdf) {
      const b = el('button', 'pill-btn ghost', 'PDF'); b.type = 'button';
      b.addEventListener('click', () => openPdf(c.id));
      pdf.append(b);
    } else pdf.append(el('span', 'ax-note', '–'));

    const act = el('div', 'ax-case-actions');
    for (const a of c.actions) {
      const b = el('button', cls('pill-btn', a === 'file' ? 'primary' : 'ghost'), ACTION[a]); b.type = 'button'; b.dataset.action = a;
      b.addEventListener('click', () => this.act(c, a, b));
      act.append(b);
    }
    r.append(money, who, st, due, pdf, act);
    return r;
  }

  // The same commands as the email's signed links (worker/disputes.js approveCase and holdCase).
  async act(c, action, btn) {
    if (action === 'file' && !confirm(`File the evidence for ${c.whop_id} with Whop now?`)) return;
    btn.disabled = true;
    try {
      const path = action === 'file' ? `/api/admin/disputes/${c.id}/approve` : `/api/admin/disputes/${c.id}/hold`;
      await api('POST', path, action === 'file' ? {} : { on: action === 'hold' });
      toast(action === 'file' ? 'Sent to Whop' : action === 'hold' ? 'On hold' : 'It files on its own again');
    } catch (e) { toast(e.message, null, null, { error: true }); }
    await this.load();
  }
}

// The PDF is behind the owner's login, so it is fetched with the session and opened from memory in a new tab.
async function openPdf(id) {
  const tab = window.open('', '_blank');
  try {
    const res = await fetch(`/api/admin/disputes/${id}/pdf`, { headers: { Authorization: `Bearer ${await getToken()}` } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'The PDF did not open');
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location = url; else window.open(url, '_blank');
  } catch (e) { tab?.close(); toast(e.message, null, null, { error: true }); }
}

let view = null;
export function loadDisputeBoard() {
  const root = document.getElementById('admin-disputes');
  if (!view) view = new DisputeBoard(root);
  return view.load();
}
