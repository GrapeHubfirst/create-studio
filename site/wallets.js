// The Wallets view in Admin, beside Money (the Home chat revamp, mega prompt 8.9; package N, "two wallets, one view").
// Owner only. One GET (GET /api/admin/wallets?month=YYYY-MM, worker/wallets.js) draws it all, top to bottom in the
// order the owner asks:
//   1. the hero row: one tile a wallet, its balance, about how many days it has left and the float it must keep (round 7:
//      "Keep at least $X here: a refill can take up to 30 minutes and the busiest 10 minutes we have seen spent $Y");
//      the OpenAI tile never shows a negative number: past the typed figure it says the figure is stale and links the
//      Admin field;
//   1b. Refills, routes and the float: a card a wallet with the provider's auto top-up rule in plain words, which models
//      route there, Sume's reservation rule, the dashboard link, the float with where each of its numbers comes from
//      (round 8, part 6), the two numbers to set on the provider ("Set on KIE: top up $1,000 when the balance is under
//      $450") with the billing link, what the 30 minute snapshots have measured, and the owner's refill gap and float
//      threshold (PUT /api/admin/wallets/float, kept in app_settings);
//   2. This month: what each provider cost (settled and failed apart), what members paid, what plans and the free start
//      covered, the margin; with the month picker;
//   3. Reconcile: our ledger against the provider's own figure, red above 2 percent, the lines that likely explain a
//      gap, a field to type a figure the provider's API doesn't give, and the month's lines as CSV;
//   4. The last 7 days: each wallet's burn a day;
//   5. The chat's provider: the HOME_CHAT_PROVIDER setting beside round 5's measured numbers (R4), and the earlier provider's run
//      before it for the switch to read side by side;
//   6. How we pay for it: the Whop side (paid, fees, holds, cases, balance and payouts where our key may read them),
//      the route the money takes, the per-dollar margin table and the 100-members scenario, every row computed in
//      web/shared/cash-map.js.
// The look is ax-* in theme.css, the shared pieces web/admin-kit.js. This page is the owner's alone and is not
// translated (scripts/i18n-harvest.mjs skips it).
import { api } from './api.js';
import { toast } from './grid.js';
import { keep } from './shared/i18n-core.js';
import { el, cls, heroTile, section, fold, skeleton, table } from './admin-kit.js';
import { linesCsv, utcMonth, isMonth } from './shared/wallets-math.js';

export const WALLETS_TAB = 'Wallets';
const usd = (v) => (v == null ? '–' : `${Number(v) < 0 ? '−' : ''}$${Math.abs(Number(v || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const rd = (v) => (v == null ? '–' : `R$${Math.abs(Number(v || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const pct = (v, d = 1) => (v == null ? '–' : `${Number(v).toFixed(d)}%`);
const shortDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthName = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shiftMonth = (month, n) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const line = (text, tone) => el('p', cls('ax-line', tone), text);

// Where a wallet stands, in one short line under its balance.
function walletSub(w) {
  if (w.balance_usd == null) return w.note || 'Balance not read.';
  if (w.runway_days == null) return 'Nothing spent on it in the last 7 days.';
  return `About ${w.runway_days} days left at ${usd(w.burn.per_day_usd)} a day`;
}
// Opens the Admin page's OpenAI balance field (the `set-openai` button in the account panel); the Console when the page
// has none in view.
function openTypedField(w) {
  const b = document.getElementById('set-openai');
  if (b) { b.click(); return; }
  window.open(w.console_url, '_blank', 'noopener');
}
// The lines under a tile's balance: where it stands, the float, and (OpenAI) the stale sentence with its link.
function tileSub(w) {
  const box = el('span', 'ax-hero-sub');
  box.dataset.walletSub = w.provider;
  box.append(el('span', 'ax-wallet-state', walletSub(w)));
  if (w.report?.usd != null) box.append(el('span', 'ax-wallet-report', w.report.note));
  if (w.float) { const f = el('span', 'ax-wallet-float', w.float.line); f.dataset.float = w.provider; box.append(f); }
  if (w.stale) {
    const a = el('button', 'ax-link-btn', 'Type today\'s balance'); a.type = 'button'; a.dataset.typedField = w.provider;
    a.addEventListener('click', () => openTypedField(w));
    box.append(a);
  }
  return box;
}

export class WalletsView {
  constructor(root) {
    this.root = root;
    this.month = utcMonth();
    this.typed = {};
    this.data = null;
  }

  async load() {
    this.root.classList.add('ax');
    if (!this.data) this.root.replaceChildren(skeleton(3, [220, 200, 260]));
    else this.root.classList.add('ax-busy');
    const typed = Object.entries(this.typed).filter(([, v]) => v != null && v !== '').map(([p, v]) => `&${p}_usd=${encodeURIComponent(v)}`).join('');
    let d;
    try { d = await api('GET', `/api/admin/wallets?month=${this.month}${typed}`); } catch (e) {
      toast(e.message, null, null, { error: true });
      this.root.classList.remove('ax-busy');
      return;
    }
    this.data = d;
    this.root.classList.remove('ax-busy');
    this.render();
  }

  render() {
    const d = this.data;
    const frag = document.createDocumentFragment();
    frag.append(this.hero(d), this.specsSection(d), this.monthSection(d), this.reconcileSection(d), this.burnSection(d), this.chatSection(d), this.paySection(d));
    this.root.replaceChildren(frag);
  }

  hero(d) {
    const row = el('div', 'ax-hero');
    if (!d.wallets.length) row.append(heroTile({ label: 'No wallets', text: '–', sub: 'No provider key is set on this Worker.' }));
    for (const w of d.wallets) {
      // Never a negative number: a stale typed figure shows as "Stale" with the sentence under it (brief section I item 6).
      const t = heroTile(w.balance_usd == null
        ? { label: `${w.name} balance`, text: w.stale ? 'Stale' : '–', sub: tileSub(w), tone: w.stale ? 'due' : null }
        : { label: `${w.name} balance`, key: `wa-${w.provider}`, value: w.balance_usd, format: usd, sub: tileSub(w), tone: w.low ? 'due' : null });
      t.dataset.wallet = w.provider;
      row.append(t);
    }
    for (const m of d.no_key || []) {
      const t = heroTile({ label: `${m.name} balance`, text: 'No key yet', sub: `Set ${m.key_name} on this Worker and this wallet shows up.`, tone: null });
      t.dataset.noKey = m.provider;
      row.append(t);
    }
    return row;
  }

  // One card a wallet: the provider's auto top-up rule, which models route there, Sume's reservation rule, the dashboard,
  // the float's parts and the owner's two typed figures.
  specsSection(d) {
    const fd = d.float_defaults || { gap_min: 30, floor_usd: 40, window_min: 10, days: 30, safety: 3, tick_min: 30 };
    const s = section('Refills, routes and the float', `${fd.safety || 3} times the spend of one refill gap at the busiest pace seen, never under one whole ad`);
    const grid = el('div', 'ax-two');
    const cards = [...d.wallets.map((w) => ({ w, spec: w.spec, name: w.name, provider: w.provider })), ...(d.no_key || []).map((m) => ({ w: null, spec: m.spec, name: m.name, provider: m.provider }))];
    for (const c of cards) {
      if (!c.spec) continue;
      const card = el('div', 'ax-card');
      card.dataset.spec = c.provider;
      const head = el('div', 'ax-card-head');
      head.append(el('span', 'ax-card-label', c.name));
      const link = el('a', 'ax-pill ax-pill-open', 'Dashboard'); link.href = c.spec.console_url; link.target = '_blank'; link.rel = 'noopener';
      head.append(link);
      card.append(head);
      const fact = (label, text, cls2) => { const p = el('p', cls('ax-line', cls2)); p.append(el('b', null, `${label}. `), document.createTextNode(text)); return p; };
      card.append(fact('Auto top-up', c.spec.auto_top_up, 'ax-spec-topup'));
      card.append(fact('Routes here', c.spec.pricing, 'ax-spec-pricing'));
      if (c.spec.reservation) card.append(fact('Reservation', c.spec.reservation, 'ax-spec-reservation'));
      if (!c.w) { card.append(line(`No key yet: set ${c.spec.key_name} on this Worker and the balance, the float and the month's figures show here.`)); grid.append(card); continue; }
      const w = c.w; const f = w.float;
      const win = f.window_min || f.gap_min;
      const seen = f.burst_seen_usd > 0 ? `${usd(f.burst_seen_usd)}${f.burst_at ? ` (${f.burst_at.slice(0, 16).replace('T', ' ')} UTC)` : ''}` : `${usd(0)} in the last ${fd.days} days`;
      card.append(fact('Float', `${f.line} Busiest ${win} minutes seen here: ${seen}; under ${usd(f.burst_usd)} we count ${usd(f.burst_usd)}. Computed float ${usd(f.computed_usd)} at a ${f.gap_min} minute gap${f.override?.float_usd != null ? `; you set ${usd(f.override.float_usd)}` : ''}. The daily email fires while the balance is under it.`, 'ax-spec-float'));
      // Where the numbers come from, in plain words (round 8, part 6).
      if (f.source) { const p = line(f.source, 'ax-spec-source'); p.dataset.floatSource = c.provider; card.append(p); }
      // The two numbers to copy onto the provider's dashboard, with the link.
      if (f.set_on?.line) {
        const p = el('p', 'ax-line ax-spec-set-on'); p.dataset.setOn = c.provider;
        p.append(el('b', null, f.set_on.line.split(':')[0] + ': '));
        const a = el('a', null, f.set_on.line.slice(f.set_on.line.indexOf(':') + 2)); a.href = f.set_on.url || c.spec.console_url; a.target = '_blank'; a.rel = 'noopener';
        p.append(a);
        card.append(p);
      }
      // What the 30 minute snapshots have measured so far.
      if (f.measured) {
        const p = line(f.measured.line || `No ${fd.tick_min || 30} minute snapshots yet${c.spec.float?.gap_words && /no API|which no API/.test(c.spec.float.gap_words) ? ' (this wallet gives no balance to read)' : ''}. Once there are 2 or more, the gap and the top-up are read from them here.`, 'ax-spec-measured');
        p.dataset.measured = c.provider; card.append(p);
      }
      if (w.typed) card.append(fact('Typed figure', w.typed.usd == null ? `None yet. ${w.typed.source === 'costs_api' ? "OpenAI's costs report gives the spend." : 'The ledger gives the spend.'}` : `${usd(w.typed.usd)} on ${w.typed.at.slice(0, 10)}; ${usd(w.typed.spent_since_usd)} spent since, ${w.typed.source === 'costs_api' ? "per OpenAI's costs report (OPENAI_ADMIN_KEY)" : 'per our ledger (set OPENAI_ADMIN_KEY and OpenAI\'s own costs report is used instead)'}.`, 'ax-spec-typed'));
      const form = el('div', 'ax-bar-side');
      form.dataset.floatForm = c.provider;
      const gap = el('input', 'field'); gap.type = 'number'; gap.min = '1'; gap.max = '1440'; gap.step = '1'; gap.placeholder = `Refill gap, minutes (${fd.gap_min})`; gap.setAttribute('aria-label', `${c.name} refill gap in minutes`);
      gap.value = f.override?.gap_min ?? '';
      const thr = el('input', 'field'); thr.type = 'number'; thr.min = '0'; thr.step = '0.01'; thr.placeholder = `Float, dollars (${usd(f.computed_usd)} computed)`; thr.setAttribute('aria-label', `${c.name} float in dollars`);
      thr.value = f.override?.float_usd ?? '';
      const save = el('button', 'pill-btn ghost', 'Save'); save.type = 'button';
      if (d.view_only) { gap.disabled = thr.disabled = save.disabled = true; save.title = 'View only on this account'; }
      save.addEventListener('click', async () => {
        save.disabled = true;
        try {
          await api('PUT', '/api/admin/wallets/float', { provider: c.provider, gap_min: gap.value === '' ? null : Number(gap.value), float_usd: thr.value === '' ? null : Number(thr.value) });
          toast(`Saved. ${c.name}'s float uses your figures now.`);
          await this.load();
        } catch (e) { toast(e.message, null, null, { error: true }); } finally { save.disabled = false; }
      });
      form.append(keep(gap), keep(thr), save);
      card.append(line('Your figures: the refill gap you read off the provider\'s dashboard, and a float of your own. Empty means the default.'), form);
      grid.append(card);
    }
    s.append(grid);
    return s;
  }

  monthPicker() {
    const bar = el('div', 'ax-sec-side');
    const prev = el('button', 'pill-btn ghost', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', 'Month before');
    const next = el('button', 'pill-btn ghost', '›'); next.type = 'button'; next.setAttribute('aria-label', 'Month after');
    const pick = el('input', 'field st-date'); pick.type = 'month'; pick.value = this.month; pick.setAttribute('aria-label', 'Month');
    pick.max = utcMonth();
    const go = (m) => { if (!isMonth(m)) return; this.month = m; this.load(); };
    prev.addEventListener('click', () => go(shiftMonth(this.month, -1)));
    next.addEventListener('click', () => go(shiftMonth(this.month, 1)));
    pick.addEventListener('change', () => go(pick.value));
    next.disabled = this.month >= utcMonth();
    bar.append(prev, keep(pick), next);
    return bar;
  }

  monthSection(d) {
    const s = section(`This month: ${monthName(d.month)}`, this.monthPicker());
    const rows = d.wallets.map((w) => {
      const m = w.month;
      const margin = el('span', cls(m.margin_usd < 0 ? 'ax-neg' : null), `${usd(m.margin_usd)}${m.margin_pct == null ? '' : ` (${pct(m.margin_pct)})`}`);
      return [w.name, usd(m.settled_cost_usd), `${usd(m.failed_cost_usd)} on ${m.failed_lines}`, rd(m.charged_rd), rd(m.included_rd), rd(m.free_start_rd), margin];
    });
    if (!rows.length) rows.push(['No wallets', '–', '–', '–', '–', '–', '–']);
    s.append(table(['Provider', 'We spent', 'Failed lines', 'Members paid', 'Included in plans', 'Free start', 'Margin'], rows, (i) => i > 0));
    s.append(line('"We spent" is the ledger\'s settled cost at the provider\'s price, which is what we really pay now that no provider gives a top-up bonus. Failed lines are what the provider may still bill us for clips and turns that failed. Members paid is the R$ on priced lines; included in plans and free start are the list R$ of lines a plan or the free start covered. The margin is members paid less what we spent.'));
    return s;
  }

  reconcileSection(d) {
    const s = section('Reconcile', `Red above ${d.red_pct}% apart`);
    const grid = el('div', 'ax-two');
    for (const r of d.reconciliation) {
      const w = d.wallets.find((x) => x.provider === r.provider) || { name: r.provider };
      const card = el('div', cls('ax-card', r.red && 'ax-due'));
      card.dataset.reconcile = r.provider;
      const head = el('div', 'ax-card-head');
      head.append(el('span', 'ax-card-label', w.name));
      const pill = el('span', cls('ax-pill', r.provider_usd == null ? 'ax-pill-open' : r.red ? 'ax-pill-loss' : 'ax-pill-win'), r.provider_usd == null ? 'No figure yet' : r.red ? `${pct(r.diff_pct)} apart` : `${pct(r.diff_pct)} apart, fine`);
      head.append(pill);
      card.append(head);
      const facts = el('div', 'ax-legend');
      const stat = (label, value, tone) => { const it = el('div', cls('ax-stat', tone)); it.append(el('span', 'ax-stat-label', label), el('span', 'ax-stat-value', value)); return it; };
      facts.append(stat('Our ledger', usd(r.ours_usd)), stat(`${w.name} says`, usd(r.provider_usd)), stat('Difference', r.diff_usd == null ? '–' : usd(r.diff_usd), r.red ? 'loss' : null));
      card.append(facts);
      if (r.note) card.append(line(r.note));
      if (r.can_type) {
        const form = el('div', 'ax-bar-side');
        const inp = el('input', 'field'); inp.type = 'number'; inp.step = '0.01'; inp.min = '0'; inp.placeholder = `${w.name}'s figure for the month, in dollars`;
        inp.value = this.typed[r.provider] ?? ''; inp.setAttribute('aria-label', `${w.name}'s own figure`);
        const b = el('button', 'pill-btn ghost', 'Compare'); b.type = 'button';
        b.addEventListener('click', () => { this.typed[r.provider] = inp.value; this.load(); });
        form.append(keep(inp), b);
        card.append(line(`${w.name} gives no figure through its API here. Type the month's spend from its Console to compare.`), form);
      }
      const sus = r.suspects;
      if (sus.failed_with_cost.length || sus.no_provider.length) {
        const f = fold('Lines that likely explain a gap', `${sus.failed_with_cost.length + sus.no_provider.length}`, r.red);
        if (sus.failed_with_cost.length) f.body.append(line(`Failed lines that still carry a cost (the provider billed them; our settled total leaves them out):`), table(['When', 'Kind', 'Model', 'Cost'], sus.failed_with_cost.map((l) => [l.created_at.slice(0, 16).replace('T', ' '), l.kind, l.model_key || '–', usd(l.cost_usd)]), (i) => i === 3));
        if (sus.no_provider.length) f.body.append(line('Lines with no provider (we booked a cost no provider saw):'), table(['When', 'Kind', 'State', 'Cost'], sus.no_provider.map((l) => [l.created_at.slice(0, 16).replace('T', ' '), l.kind, l.state, usd(l.cost_usd)]), (i) => i === 3));
        card.append(f.node);
      }
      grid.append(card);
    }
    if (!d.reconciliation.length) grid.append(line('No wallets to reconcile.'));
    s.append(grid);
    const dl = el('button', 'pill-btn ghost', `Download ${monthName(d.month)}'s lines as CSV`); dl.type = 'button';
    dl.addEventListener('click', () => {
      const blob = new Blob([linesCsv(d.lines)], { type: 'text/csv' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `rendr-ledger-${d.month}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    const bar = el('div', 'ax-bar-side'); bar.append(dl, el('span', 'ax-note', `${d.lines.length} lines this month`));
    s.append(bar);
    return s;
  }

  burnSection(d) {
    const s = section('The last 7 days', 'What each wallet really paid, a day');
    const days = d.wallets[0]?.burn.days.map((x) => shortDay(x.day)) || [];
    const rows = d.wallets.map((w) => [w.name, ...w.burn.days.map((x) => usd(x.cost_usd)), usd(w.burn.per_day_usd), w.runway_days == null ? '–' : `${w.runway_days} days`]);
    if (!rows.length) rows.push(['No wallets']);
    s.append(table(['Provider', ...days, 'A day', 'Runway'], rows, (i) => i > 0));
    s.append(line(`The daily check emails you once a day while a wallet has under ${d.runway_alert_days} days left or sits under its float, and keeps one balance snapshot a provider a day for the reconciliation. Every ${d.float_defaults?.tick_min || 30} minutes a smaller snapshot is kept for ${d.float_defaults?.tick_keep_days || 60} days, so a top-up landing shows and the refill gap is read from data.`));
    if (!d.view_only) {
      const b = el('button', 'pill-btn ghost', 'Run the daily check now'); b.type = 'button';
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          const r = await api('POST', '/api/admin/wallets/daily');
          toast(r.skipped ? 'No wallet is set up.' : `Done. Snapshots written: ${r.snapshots.length}. Emails sent: ${r.alerted.length}.`);
          this.load();
        } catch (e) { toast(e.message, null, null, { error: true }); } finally { b.disabled = false; }
      });
      s.append(b);
    }
    return s;
  }

  chatSection(d) {
    const c = d.chat;
    const s = section('The chat\'s provider', `HOME_CHAT_PROVIDER is ${c.setting || 'not set'} (${c.provider} answers)`);
    const h = c.harness;
    const k = h.kie; const a = h.anthropic; const b = h.before;
    const secs = (v) => (v == null ? 'not measured yet' : `${v} s`);
    const inUse = (p, name) => (c.provider === p ? `${name} (in use)` : name);
    s.append(table(['Route', 'Cost a chat turn', 'One plan step', 'First word', 'Median call', 'Longest call', 'Cache'], [
      [inUse('kie', 'Claude through KIE'), usd(k.cost_per_turn_usd), usd(k.plan_step_usd), secs(k.first_token_s), secs(k.median_call_s), secs(k.longest_call_s), k.cache_share],
      [inUse('anthropic', 'Anthropic, direct'), usd(a.cost_per_turn_usd), usd(a.plan_step_usd), secs(a.first_token_s), secs(a.median_call_s), secs(a.longest_call_s), a.cache_share],
      [`${b.provider}, before (gone)`, usd(b.cost_per_turn_usd), usd(b.plan_step_usd), secs(b.first_token_s), '–', secs(b.longest_call_s), 'none'],
    ], (i) => i > 0 && i < 6));
    s.append(line(`Measured on staging on ${h.measured_on} (${h.run}): the same five chat turns and one plan step on each route, one run each. The page showed its first words at ${a.first_visible_s} s on the direct route. The KIE row is those same turns priced at KIE's Claude rates (${k.priced_from}), 40 percent of Anthropic's; its speed is measured on the next harness run. Members pay the turn's cost times 1.15 whichever wallet paid.`));
    s.append(line('HOME_CHAT_PROVIDER: unset or kie runs the chat on INHOUSE_KIE_KEY through KIE\'s Claude endpoint; anthropic runs it on ANTHROPIC_API_KEY. Both synced by name from the workspace .env.'));
    return s;
  }

  paySection(d) {
    const p = d.how_we_pay;
    const s = section('How we pay for it', p.env ? `Whop ${p.env}` : null);
    if (p.note) { s.append(line(p.note)); return s; }
    const facts = el('div', 'ax-legend');
    const stat = (label, value, sub) => { const it = el('div', 'ax-stat'); it.append(el('span', 'ax-stat-label', label), el('span', 'ax-stat-value', value)); if (sub) it.append(el('span', 'ax-note', sub)); return it; };
    facts.append(stat('Paid this month', usd(p.paid_usd), `${p.payments} payments${p.refunded_usd ? `, ${usd(p.refunded_usd)} refunded` : ''}`));
    facts.append(stat('Whop kept', usd(p.fees_usd), p.fees_unread ? `fees of ${p.fees_unread} payments not read yet` : null));
    facts.append(stat('On hold', usd(p.on_hold_usd), p.releases.length ? `next release ${shortDay(p.releases[0].date)}` : 'nothing held'));
    facts.append(stat('Cases', p.cases ? `${p.cases.open} open` : '–', p.cases ? `${p.cases.this_month} opened this month` : null));
    facts.append(stat('Whop balance', p.whop_balance ? usd(p.whop_balance.available_usd) : '–', p.whop_balance ? `${usd(p.whop_balance.pending_usd)} pending, ${usd(p.whop_balance.reserve_usd)} in reserve` : null));
    s.append(facts);
    for (const n of [p.cases_note, p.balance_note, p.payouts_note].filter(Boolean)) s.append(line(n));
    if (p.releases.length) s.append(table(['Releases on', 'Amount', 'Payments'], p.releases.map((r) => [shortDay(r.date), usd(r.amount_usd), String(r.payments)]), (i) => i > 0));
    if (p.payouts) s.append(p.payouts.length ? table(['Payout', 'Amount', 'Status'], p.payouts.map((x) => [x.date ? x.date.slice(0, 10) : '–', usd(x.amount_usd), x.status || '–']), (i) => i === 1) : line('No payouts yet.'));

    const route = fold('The route the money takes', null, false);
    route.body.append(
      line(`A member's tab charge lands at Whop. Whop keeps about ${p.fees.us_pct}% plus ${usd(p.fees.fixed_usd)} on a US card (about ${p.fees.foreign_pct}% on a foreign one), holds about a quarter of payments for a month against fraud, and pays the rest out to the bank in up to 5 business days.`),
      line(`Provider top-ups (KIE's auto refill, Anthropic's auto-reload) can be paid with the Whop Card from the Whop balance. Paying from money still pending costs ${p.fees.advance_pct}% more. Whether the card is turned on and whether KIE's and Anthropic's checkouts take it: Christian confirms.`),
    );
    s.append(route.node);

    const NAME = { kie: 'KIE', anthropic: 'Anthropic', openai: 'OpenAI', sume: 'Sume' };
    const m = fold('What stays of each $100 of usage', 'by markup and provider', false);
    m.body.append(table(['Markup', 'Provider', 'Whop keeps', 'We pay', 'Advance fee', 'Stays with Rendr'], d.cash_map.margin_rows.map((r) => [`${Math.round((r.markup - 1) * 100)}%`, `${NAME[r.provider] || r.provider}${r.advance ? ' (card from pending)' : ''}`, usd(r.whop_fee_usd), usd(r.real_cost_usd), usd(r.advance_fee_usd), `${usd(r.kept_usd)} (${pct(r.kept_pct)})`]), (i) => i > 1));
    m.body.append(line('Members pay $100 in one tab charge; the provider\'s price is $100 divided by the markup. No provider gives a top-up bonus now, so the KIE and Anthropic rows match; the table keeps both so a bonus on either shows the day it exists.'));
    s.append(m.node);

    const sc = d.cash_map.scenario;
    const chatRoute = Object.keys(sc.providers)[0];
    const x = sc.providers[chatRoute];
    const f = fold(`${sc.members} members, ${sc.turns} chat turns each`, `${sc.total_turns.toLocaleString('en-US')} turns a month at ${Math.round((sc.markup - 1) * 100)}%`, false);
    f.body.append(table(['Route', 'Members pay', 'We pay', 'Whop keeps', 'Stays with Rendr', 'Without the 30 cents', 'With the advance fee'], [[chatRoute === 'kie' ? 'Claude through KIE' : 'Anthropic, direct', usd(x.members_pay_usd), usd(x.real_cost_usd), usd(x.whop_fee_usd), usd(x.kept_usd), usd(x.kept_no_fixed_usd), usd(x.kept_with_advance_usd)]], (i) => i > 0));
    f.body.append(line(`A turn costs the member R$${x.rd_per_turn.toFixed(2)}; one member's ${sc.turns} turns cost Rendr about ${usd(x.per_member_turns_usd)}. "Without the 30 cents" is the chat's share when its charge rides on the same tab as the member's clips, which is the usual case.`));
    s.append(f.node);
    return s;
  }
}

let view = null;
export function loadWallets() {
  const root = document.getElementById('admin-wallets');
  if (!view) view = new WalletsView(root);
  return view.load();
}
