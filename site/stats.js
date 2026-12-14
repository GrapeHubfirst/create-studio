// The Ad Stats tab (D-164): a person's winners and every metric from Meta, next to the Ad Uploader. Nothing here talks
// to Meta. The person's own AI agent reads the numbers through Meta's connector and saves them (worker/meta-stats.js);
// this page asks for a pull, shows the saved one, and works out every rate from the raw counts with
// web/shared/meta-stats-spec.js. The range, the columns and the sort are kept per browser. Your numbers (D-183) are the
// person's costs per ad account, saved in the Worker: they give the break-even ROAS and CPA, the estimated profit, and
// the winner line, so a winner is an ad a set % over break-even rather than at 2x.
import { api } from './api.js';
import { HIDDEN_CODE } from './shared/hide-brands.js';
import { toast } from './grid.js';
import { loadFailed } from './reveal.js';
import { SENT_TOAST, requestLine, sayRow } from './shared/waiting.js';
import { keep } from './shared/i18n-core.js';
import { metaCardState } from './shared/meta-connect-spec.js';
import { metaCard } from './meta-card.js';
import {
  PRESETS, DEFAULT_PRESET, METRICS, METRIC, TILES, DEFAULT_SORT, MISSING_TIP, isDate, todayIn, rangeFor, previousOf,
  cleanColumns, sortAds, metricOf, changeOf, changeTone, cleanCosts, profitOf, estProfit, roasTier, winnersOf,
} from './shared/meta-stats-spec.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ago = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const KEYS = { cols: 'cs_stats_cols', range: 'cs_stats_range', sort: 'cs_stats_sort', account: 'cs_stats_account' };
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* the page works without it */ } };
const shortDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const span = (since, until) => (since === until ? shortDate(since) : `${shortDate(since)} – ${shortDate(until)}`);
const COST_FIELDS = ['price', 'product_cost', 'shipping', 'fee_pct', 'winner_pct'];
// Costs that give a margin (saved, and either breaking even or not) are what the profit numbers need.
const hasMargin = (p) => p?.state === 'ok' || p?.state === 'loss';

export class StatsTab {
  constructor(root, { openConnect } = {}) {
    this.root = root;
    this.openConnect = openConnect || (() => {});
    this.data = null;
    this.cols = cleanColumns(read(KEYS.cols));
    const r = read(KEYS.range) || {};
    this.preset = PRESETS.some((p) => p.id === r.preset) ? r.preset : DEFAULT_PRESET;
    this.custom = { since: isDate(r.since) ? r.since : '', until: isDate(r.until) ? r.until : '' };
    const s = read(KEYS.sort) || {};
    this.sort = (s.key === 'name' || METRIC[s.key]) && ['asc', 'desc'].includes(s.dir) ? s : { ...DEFAULT_SORT };
    this.account = typeof read(KEYS.account) === 'string' ? read(KEYS.account) : '';
    this.sig = '';
    this.build();
    setInterval(() => this.tick(), 5000);
  }

  build() {
    this.root.innerHTML = `
      <div class="library-bar">
        <div class="dash-tools st-range">
          <label class="st-acct" id="st-acct" hidden><span>Ad account</span><select class="field pick up-account st-ctl" id="st-account"></select></label>
          <select class="field pick st-preset st-ctl" id="st-preset" aria-label="Date range"></select>
          <span class="st-custom" id="st-custom" hidden>
            <input type="date" class="field st-date st-ctl" id="st-since" aria-label="Start date">
            <input type="date" class="field st-date st-ctl" id="st-until" aria-label="End date">
          </span>
        </div>
        <div class="dash-tools">
          <span class="up-fresh st-fresh" id="st-fresh"></span>
          <div class="st-cols-wrap">
            <button type="button" class="pill-btn st-ctl" id="st-cols" aria-haspopup="true" aria-expanded="false">Columns</button>
            <div class="st-cols-menu" id="st-cols-menu" hidden></div>
          </div>
          <button type="button" class="pill-btn primary st-refresh" id="st-refresh">Refresh</button>
        </div>
      </div>
      <div class="edit-status up-note" id="st-status" hidden></div>
      <div id="st-body">
        <section class="st-costs" id="st-costs">
          <button type="button" class="st-costs-head" id="st-costs-toggle" aria-expanded="true" aria-controls="st-costs-body">
            <h2 class="st-h">Your numbers</h2>
            <span class="st-costs-sum" id="st-costs-sum"></span>
            <span class="st-costs-act" id="st-costs-act"><span id="st-costs-act-t">Close</span><span class="st-costs-chev" aria-hidden="true"></span></span>
          </button>
          <div class="st-costs-body" id="st-costs-body">
            <p class="st-costs-intro">Your full costs per order. They turn ROAS into profit and decide which ads are winners.</p>
            <div class="st-costs-in">
              <label class="st-in-lbl"><span class="st-in-name">Selling price</span><small>Per order. Blank uses your average order from Meta</small>
                <span class="st-in"><span class="st-unit st-cur"></span><input class="field st-ctl" id="st-c-price" type="number" min="0" step="0.01" inputmode="decimal" autocomplete="off"></span></label>
              <label class="st-in-lbl"><span class="st-in-name">Product cost</span><small>Per order</small>
                <span class="st-in"><span class="st-unit st-cur"></span><input class="field st-ctl" id="st-c-product_cost" type="number" min="0" step="0.01" inputmode="decimal" autocomplete="off"></span></label>
              <label class="st-in-lbl"><span class="st-in-name">Shipping</span><small>Per order</small>
                <span class="st-in"><span class="st-unit st-cur"></span><input class="field st-ctl" id="st-c-shipping" type="number" min="0" step="0.01" inputmode="decimal" autocomplete="off"></span></label>
              <label class="st-in-lbl"><span class="st-in-name">Payment and app fees</span><small>% of the price</small>
                <span class="st-in pct"><input class="field st-ctl" id="st-c-fee_pct" type="number" min="0" max="100" step="0.1" inputmode="decimal" autocomplete="off"><span class="st-unit">%</span></span></label>
              <label class="st-in-lbl"><span class="st-in-name">Winner definition</span><small>% over break-even ROAS</small>
                <span class="st-in pct"><input class="field st-ctl" id="st-c-winner_pct" type="number" min="0" max="500" step="1" inputmode="decimal" autocomplete="off"><span class="st-unit">%</span></span></label>
            </div>
            <dl class="st-costs-out" id="st-costs-out"></dl>
            <div class="st-costs-foot">
              <span class="st-costs-msg" id="st-costs-msg"></span>
              <button type="button" class="pill-btn primary" id="st-costs-save">Save</button>
            </div>
          </div>
        </section>
        <p class="st-period" id="st-period"></p>
        <div class="st-sum" id="st-tiles"></div>
        <section class="st-sec st-wins" id="st-wins">
          <div class="st-sec-head"><h2 class="st-h">Winners</h2><span class="st-sec-note" id="st-wins-note"></span></div>
          <div class="st-win-list" id="st-win-list"></div>
        </section>
        <section class="st-sec">
          <div class="st-sec-head"><h2 class="st-h">All ads</h2><span class="st-sec-note" id="st-count"></span></div>
          <div class="st-table-wrap"><table class="st-table" id="st-table"></table></div>
        </section>
      </div>
      <div class="empty-note st-empty" id="st-empty" hidden></div>`;
    const preset = $('st-preset');
    preset.replaceChildren(...PRESETS.map((p) => Object.assign(document.createElement('option'), { value: p.id, textContent: p.label })));
    preset.value = this.preset;
    preset.addEventListener('change', () => { this.preset = preset.value; this.saveRange(); this.picked(); });
    for (const id of ['st-since', 'st-until']) $(id).addEventListener('change', () => {
      this.custom = { since: $('st-since').value, until: $('st-until').value };
      this.saveRange();
      if (isDate(this.custom.since) && isDate(this.custom.until) && this.custom.since <= this.custom.until) this.picked();
    });
    $('st-account').addEventListener('change', (e) => { this.account = e.target.value; write(KEYS.account, this.account); this.picked(); });
    $('st-refresh').addEventListener('click', () => this.refresh());
    $('st-cols').addEventListener('click', (e) => { e.stopPropagation(); this.toggleCols(); });
    $('st-costs-toggle').addEventListener('click', () => { this.costsOpen = !this.costsOpen; this.renderCostsOpen(); });
    for (const f of COST_FIELDS) $(`st-c-${f}`).addEventListener('input', () => { this.costsDirty = true; this.renderCostsLive(); });
    $('st-costs-save').addEventListener('click', () => this.saveCosts());
    document.addEventListener('click', (e) => { if (!$('st-cols-menu').hidden && !e.target.closest('.st-cols-wrap')) this.toggleCols(false); });
    this.renderColsMenu();
  }

  saveRange() { write(KEYS.range, { preset: this.preset, ...this.custom }); }

  get accountRow() { return this.data?.accounts?.find((a) => a.id === this.account) || null; }

  get range() {
    const today = todayIn(this.accountRow?.timezone);
    return rangeFor(this.preset, today, this.custom);
  }

  async show() { await this.load(true); }

  tick() {
    if (document.hidden || this.root.hidden) return;
    this.load().catch(() => {});
  }

  async load(first = false) {
    const { since, until } = this.range;
    const q = new URLSearchParams({ since, until });
    if (this.account) q.set('account', this.account);
    let d;
    try { d = await api('GET', `/api/meta-stats?${q}`); } catch (e) {
      // Hide brands is on: every ad name here can show a brand, so the tab says so instead of loading.
      if (e.code === HIDDEN_CODE) {
        if (!this.brandsHidden) { this.brandsHidden = true; const box = el('div', 'empty-note', e.message); this.root.replaceChildren(box); }
        return;
      }
      if (first && !this.data) { $('st-body').hidden = true; $('st-refresh').disabled = true; loadFailed($('st-empty'), e.message, () => this.load(true)); }
      else if (first) toast(e.message, null, null, { error: true });
      return;
    }
    // The first load may not know the account yet: pick the saved one, or the first, and read its stats.
    if (!d.accounts.some((a) => a.id === this.account) && d.accounts.length) {
      this.account = d.accounts[0].id;
      this.data = d;
      return this.load(first);
    }
    this.data = d;
    this.renderBar();
    this.renderStatus();
    this.renderStats();
  }

  // The person picked another range or ad account: show what is saved, and ask the agent when nothing is.
  async picked() {
    this.renderCustom();
    await this.load();
    if (this.data?.accounts?.length && !this.data.stats && !this.waitingForThis()) await this.refresh({ quiet: true });
  }

  waitingForThis() {
    const r = this.data?.request;
    const { since, until } = this.range;
    return r?.status === 'open' && r.plan?.ad_account_id === this.account && r.plan?.since === since && r.plan?.until === until;
  }

  async refresh({ quiet = false } = {}) {
    if (!this.account) { this.openConnect(); return; }
    try {
      await api('POST', '/api/meta-stats/refresh', { ad_account_id: this.account, ...this.range });
      if (!quiet) toast(SENT_TOAST);
      await this.load();
    } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  // ---- The bar ----

  renderCustom() {
    const on = this.preset === 'custom';
    $('st-custom').hidden = !on;
    if (on) {
      const { since, until } = this.range;
      if (!$('st-since').value) $('st-since').value = since;
      if (!$('st-until').value) $('st-until').value = until;
      const today = todayIn(this.accountRow?.timezone);
      $('st-since').max = today; $('st-until').max = today;
    }
  }

  renderBar() {
    const accounts = this.data.accounts;
    const sig = JSON.stringify(accounts.map((a) => [a.id, a.name]));
    if (sig !== this.accountSig) {
      this.accountSig = sig;
      const s = $('st-account');
      s.replaceChildren(...accounts.map((a) => { const o = Object.assign(document.createElement('option'), { value: a.id, textContent: a.name }); o.setAttribute('translate', 'no'); return o; }));
      s.value = this.account;
    }
    // Always shown, so it is clear which ad account the stats are from and how to switch (Christian, 2026-12-03).
    $('st-acct').hidden = !accounts.length;
    this.renderCustom();
    const st = this.data.stats;
    $('st-fresh').textContent = st ? `Updated ${ago(st.refreshed_at)}` : '';
    $('st-refresh').disabled = !accounts.length || this.waitingForThis();
  }

  renderStatus() {
    const s = $('st-status');
    const r = this.data.request;
    if (r?.status === 'open') {
      s.hidden = false;
      s.replaceChildren(el('strong', '', 'Waiting for your AI agent'), el('span', 'muted', requestLine(r.id)));
      const cancel = el('button', 'pill-btn ghost', 'Cancel');
      cancel.type = 'button';
      cancel.addEventListener('click', async () => { try { await api('POST', `/api/launch-requests/${r.id}/dismiss`, { reason: 'Cancelled' }); await this.load(); } catch (e) { toast(e.message, null, null, { error: true }); } });
      s.append(sayRow(r.id, cancel));
    } else if (metaCardState({ tab: 'stats', accounts: this.data.accounts, request: r }) === 'reconnect') {
      // Meta's login expired: the card comes back first (2026-12-11).
      s.hidden = false;
      s.replaceChildren(metaCard('reconnect', () => this.openConnect()));
    } else if (r?.status === 'dismissed' && r.dismiss_reason !== 'Cancelled' && !this.data.stats?.fresh) {
      s.hidden = false;
      const again = el('button', 'pill-btn ghost', 'Reconnect Meta');
      again.type = 'button';
      again.addEventListener('click', () => this.openConnect());
      const reason = el('span', 'muted', r.dismiss_reason || '');
      s.replaceChildren(el('strong', '', 'Your AI agent could not read your stats'), keep(reason), again);
    } else s.hidden = true;
  }

  // ---- The numbers ----

  renderStats() {
    const { accounts, stats } = this.data;
    const empty = $('st-empty');
    const body = $('st-body');
    if (!accounts.length) {
      body.hidden = true; empty.hidden = false;
      empty.replaceChildren(metaCard('connect', () => this.openConnect()));
      this.sig = '';
      return;
    }
    if (!stats) {
      body.hidden = true; empty.hidden = false;
      const nodes = [el('strong', '', 'No stats for these dates yet')];
      if (!this.waitingForThis()) {
        nodes.push(el('p', '', 'Your AI agent reads them from Meta for you. Nothing in your account changes.'));
        const go = el('button', 'pill-btn primary', 'Load my stats');
        go.type = 'button';
        go.addEventListener('click', () => this.refresh());
        nodes.push(go);
      }
      empty.replaceChildren(...nodes);
      this.sig = '';
      return;
    }
    body.hidden = false; empty.hidden = true;
    this.p = profitOf(this.data.costs, stats.totals.now);
    this.renderCosts(stats);
    const sig = JSON.stringify([stats.ad_account_id, stats.since, stats.until, stats.refreshed_at, this.cols, this.sort, this.data.costs || null]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.renderColsMenu();
    // The dates first and plainly, then what every arrow on the page is measured against.
    const prev = previousOf(stats);
    this.vs = span(prev.since, prev.until);
    const vs = el('span', 'st-vs');
    vs.append(el('span', '', 'Compared with'), el('span', '', ' '), keep(el('b', '', this.vs)));
    $('st-period').replaceChildren(keep(el('span', 'st-span', span(stats.since, stats.until))), vs);
    this.renderTiles(stats);
    this.renderWinners(stats);
    this.renderTable(stats);
  }

  money(v, currency) {
    try {
      const big = Math.abs(v) >= 1000;
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD', maximumFractionDigits: big ? 0 : 2, minimumFractionDigits: big ? 0 : 2 }).format(v);
    } catch { return v.toFixed(2); }
  }

  fmt(key, v, currency) {
    if (v == null) return '–';
    const f = METRIC[key].fmt;
    if (f === 'money') return this.money(v, currency);
    if (f === 'x') return `${v.toFixed(2)}x`;
    if (f === 'pct') return `${v.toFixed(2)}%`;
    return Math.round(v).toLocaleString();
  }

  // The change as a chip: green when it moved the good way for that metric (lower is better for CPA, CPM and CPC), red
  // when it moved the bad way, grey when the metric has no better side or barely moved.
  change(key, now, before) {
    const c = changeOf(now, before);
    const out = el('span', 'st-delta');
    out.classList.add(changeTone(key, c));
    if (c == null) return out;
    const pct = Math.abs(c * 100);
    out.textContent = `${c >= 0 ? '▲' : '▼'} ${pct >= 100 ? Math.round(pct) : pct.toFixed(1)}%`;
    out.setAttribute('translate', 'no');
    return out;
  }

  thumb(a, cls = 'st-thumb') {
    const box = el('div', cls);
    if (a.thumbnail_url) {
      const img = Object.assign(document.createElement('img'), { src: a.thumbnail_url, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
      img.addEventListener('error', () => img.remove());
      box.append(img);
    }
    return box;
  }

  tip(key) { return METRIC[key].tip; }

  // The account in one card: the first two (spend and ROAS) large, the rest beside them. With costs saved, a row under
  // them gives the estimated profit, the break-even ROAS and CPA, and the winner line.
  renderTiles(stats) {
    const { now, before } = stats.totals;
    const p = this.p;
    const tiles = TILES.map((key, i) => {
      const m = METRIC[key];
      const v = metricOf(key, now);
      const tile = el('div', `st-tile${i < 2 ? ' big' : ''}`);
      tile.title = this.tip(key);
      const cue = key === 'roas' ? roasTier(v, p) : null;
      const value = keep(el('div', `st-tile-value${cue ? ` st-${cue}` : ''}`, this.fmt(key, v, stats.currency)));
      tile.append(el('div', 'st-tile-label', m.label), value, this.change(key, v, metricOf(key, before)));
      return tile;
    });
    if (hasMargin(p)) {
      const row = el('div', 'st-sum-profit');
      const cell = (label, text, tip, cls = '', extra = null) => {
        const t = el('div', 'st-tile');
        t.title = tip;
        t.append(el('div', 'st-tile-label', label), keep(el('div', `st-tile-value${cls}`, text)));
        if (extra) t.append(extra);
        return t;
      };
      const pv = estProfit(now, p);
      const none = p.state === 'loss' ? 'Your costs are the price or more, so no ROAS breaks even.' : '';
      row.append(
        cell('Est. profit', this.money(pv, stats.currency), this.tip('profit'), pv < 0 ? ' st-loss' : '', this.change('profit', pv, estProfit(before, p))),
        cell('Break-even ROAS', p.be_roas ? `${p.be_roas.toFixed(2)}x` : '–', none || 'The ROAS where an order pays for itself: your price divided by your profit per order before ads'),
        cell('Break-even CPA', p.be_cpa ? this.money(p.be_cpa, stats.currency) : '–', none || 'The most an order can cost in ads before you lose money: your profit per order before ads'),
        cell('Winner ROAS', p.win_roas ? `${p.win_roas.toFixed(2)}x` : '–', none || `Your winner definition: ${p.winner_pct}% over break-even ROAS`),
      );
      tiles.push(row);
    }
    $('st-tiles').replaceChildren(...tiles);
  }

  // ---- Your numbers (D-183) ----

  get costsMoneyUnit() {
    const cur = this.data?.stats?.currency || this.accountRow?.currency || 'USD';
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).formatToParts(0).find((x) => x.type === 'currency')?.value || cur; } catch { return '$'; }
  }

  costsInput() { return Object.fromEntries(COST_FIELDS.map((f) => [f, $(`st-c-${f}`).value])); }

  // Keeps the card in step with what is saved, without touching what the person is typing. Open until they have saved
  // costs for this ad account once.
  renderCosts(stats) {
    const saved = this.data.costs || null;
    const sig = JSON.stringify([this.account, saved]);
    if (sig !== this.costsSig) {
      this.costsSig = sig;
      if (!this.costsDirty) {
        for (const f of COST_FIELDS) $(`st-c-${f}`).value = saved?.[f] != null ? String(saved[f]) : (f === 'winner_pct' ? '30' : '');
        this.costsOpen = !saved;
      }
    }
    const unit = this.costsMoneyUnit;
    for (const u of document.querySelectorAll('#st-costs .st-cur')) { u.textContent = unit; u.setAttribute('translate', 'no'); }
    const n = stats.totals.now;
    const aov = n?.purchases && n.purchase_value ? n.purchase_value / n.purchases : null;
    $('st-c-price').placeholder = aov ? `Average order: ${this.money(aov, stats.currency)} from Meta` : 'Type your price';
    this.renderCostsOpen();
    this.renderCostsLive();
  }

  renderCostsOpen() {
    const p = this.p;
    $('st-costs-body').hidden = !this.costsOpen;
    $('st-costs-toggle').setAttribute('aria-expanded', String(Boolean(this.costsOpen)));
    $('st-costs').classList.toggle('open', Boolean(this.costsOpen));
    // A worded button, so it is plain how to fold the card away and open it again (Christian, 2026-12-03).
    $('st-costs-act-t').textContent = this.costsOpen ? 'Close' : 'Edit';
    const sum = $('st-costs-sum');
    const cur = this.data?.stats?.currency;
    sum.textContent = p?.state === 'ok' ? `Break-even ROAS ${p.be_roas.toFixed(2)}x · Break-even CPA ${this.money(p.be_cpa, cur)} · Winners at ${p.win_roas.toFixed(2)}x or more`
      : p?.state === 'loss' ? 'Your costs are the price or more, so no ROAS breaks even.'
        : p?.state === 'no_price' ? 'No orders in these dates to take an average from. Type your selling price.'
          : 'Add your costs to find your real winners';
    sum.classList.toggle('warn', p?.state === 'loss' || p?.state === 'no_price');
  }

  // The worked-out numbers as the person types, from the inputs (not what is saved).
  renderCostsLive() {
    const stats = this.data?.stats;
    if (!stats) return;
    let p; let problem = '';
    const blank = !$('st-c-product_cost').value.trim();
    try { p = profitOf(cleanCosts(this.costsInput()), stats.totals.now); } catch (e) { p = { state: 'unset' }; problem = blank ? '' : e.message; }
    const cur = stats.currency;
    const x = (v) => (v == null ? '–' : `${v.toFixed(2)}x`);
    const m = (v) => (v == null ? '–' : this.money(v, cur));
    const items = [
      ['Profit per order before ads', m(p.profit), 'Your price minus product cost, shipping and fees', p.profit < 0 ? ' st-loss' : ''],
      ['Margin', p.margin == null ? '–' : `${(p.margin * 100).toFixed(1)}%`, 'Profit per order before ads divided by your price', p.margin < 0 ? ' st-loss' : ''],
      ['Break-even ROAS', x(p.be_roas), 'The ROAS where an order pays for itself: your price divided by your profit per order before ads', '', 'key'],
      ['Break-even CPA', m(p.be_cpa), 'The most an order can cost in ads before you lose money: your profit per order before ads', '', 'key'],
      ['Winner ROAS', x(p.win_roas), 'Break-even ROAS plus your winner definition. Ads at this ROAS or more are winners', ''],
      ['Target CPA', m(p.target_cpa), 'Break-even CPA divided by the same winner definition', ''],
    ];
    $('st-costs-out').replaceChildren(...items.map(([label, text, tip, cls, key]) => {
      const d = el('div', key || '');
      d.title = tip;
      d.append(el('dt', '', label), keep(el('dd', cls.trim(), text)));
      return d;
    }));
    const msg = $('st-costs-msg');
    msg.textContent = problem
      || (blank ? 'Type your product cost to work these out.'
        : p.state === 'no_price' ? 'No orders in these dates to take an average from. Type your selling price.'
        : p.state === 'loss' ? 'Your costs are the price or more, so no ROAS breaks even.'
          : p.price_from === 'aov' && p.price ? `Using your average order from Meta for these dates: ${this.money(p.price, cur)}`
            : '');
    msg.classList.toggle('warn', Boolean(problem) || p.state === 'loss' || p.state === 'no_price');
  }

  openCosts() {
    this.costsOpen = true;
    this.renderCostsOpen();
    $('st-costs').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('st-c-product_cost').focus({ preventScroll: true });
  }

  async saveCosts() {
    let costs;
    try { costs = cleanCosts(this.costsInput()); } catch (e) { toast(e.message, null, null, { error: true }); return; }
    const btn = $('st-costs-save');
    btn.disabled = true;
    try {
      const r = await api('PUT', '/api/meta-stats/costs', { ad_account_id: this.account, ...costs });
      this.data.costs = r.costs;
      this.costsDirty = false;
      this.costsSig = '';
      this.sig = '';
      this.renderStats();
      toast('Your numbers are saved. Winners now use your break-even ROAS.');
    } catch (e) { toast(e.message, null, null, { error: true }); } finally { btn.disabled = false; }
  }

  // The first thing to look at: the ads at the winning ROAS, the ones with the most spend behind them first.
  renderWinners(stats) {
    const p = this.p;
    const { list: wins, line, by } = winnersOf(stats.ads, p);
    const note = $('st-wins-note');
    note.replaceChildren(by === 'costs'
      ? `${wins.length} of ${stats.ads.length} ads at ${line.toFixed(2)}x ROAS or more (${p.winner_pct}% over break-even)`
      : `${wins.length} of ${stats.ads.length} ads at ${line}x ROAS or more`);
    if (by !== 'costs') {
      const go = el('button', 'st-link', p?.state === 'loss' ? 'Your costs are the price or more: check your numbers' : 'Add your costs to find your real winners');
      go.type = 'button';
      go.addEventListener('click', () => this.openCosts());
      note.append(go);
    }
    $('st-wins').hidden = !stats.ads.length;
    $('st-win-list').replaceChildren(...wins.slice(0, 3).map((a) => {
      const card = el('article', 'st-win-card');
      const words = keep(el('div', 'st-win-words'));
      words.append(el('div', 'st-win-name', a.name));
      if (a.adset_name) words.append(el('div', 'st-ad-sub', a.adset_name));
      if (a.campaign_name) words.title = a.campaign_name;
      const roas = metricOf('roas', a.now);
      const big = el('div', 'st-win-roas');
      big.title = this.tip('roas');
      big.append(keep(el('span', 'st-win-x', this.fmt('roas', roas, stats.currency))), el('span', 'st-win-unit', 'ROAS'), this.change('roas', roas, metricOf('roas', a.before)));
      const facts = el('dl', 'st-win-facts');
      for (const k of hasMargin(p) ? ['spend', 'purchases', 'cpa', 'profit'] : ['spend', 'purchases', 'cpa']) {
        const f = el('div');
        f.title = this.tip(k);
        const v = metricOf(k, a.now, p);
        f.append(el('dt', '', METRIC[k].label), keep(el('dd', k === 'profit' && v < 0 ? 'st-loss' : '', this.fmt(k, v, stats.currency))));
        facts.append(f);
      }
      const body = el('div', 'st-win-body');
      body.append(words, big, facts);
      card.append(this.thumb(a, 'st-win-thumb'), body);
      return card;
    }));
  }

  renderTable(stats) {
    const t = $('st-table');
    const p = this.p;
    // A column that needs costs (Est. profit) waits until they are saved.
    const cols = this.cols.filter((k) => !METRIC[k].costs || hasMargin(p));
    const head = el('tr');
    const th = (key, label, tip) => {
      const c = el('th', key === 'name' ? 'st-name-col' : '');
      const b = el('button', 'st-sort', label);
      b.type = 'button';
      if (tip) b.title = tip;
      const on = this.sort.key === key;
      if (on) { b.classList.add('on'); b.append(el('span', 'st-arrow', this.sort.dir === 'desc' ? '↓' : '↑')); }
      c.setAttribute('aria-sort', on ? (this.sort.dir === 'desc' ? 'descending' : 'ascending') : 'none');
      b.addEventListener('click', () => {
        this.sort = on ? { key, dir: this.sort.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'name' ? 'asc' : 'desc' };
        write(KEYS.sort, this.sort);
        this.renderStats();
      });
      c.append(b);
      return c;
    };
    head.append(th('name', 'Ad'), ...cols.map((k) => th(k, METRIC[k].label, this.tip(k))));
    const rows = sortAds(stats.ads, this.sort, p).map((a) => {
      const tr = el('tr');
      const name = el('td', 'st-name-col');
      const wrap = el('div', 'st-ad');
      const thumb = this.thumb(a);
      // The ad set under the name (every ad in one campaign showed the same campaign line), the campaign on hover.
      const words = keep(el('div', 'st-ad-words'));
      words.append(el('div', 'st-ad-name', a.name));
      if (a.adset_name) words.append(el('div', 'st-ad-sub', a.adset_name));
      if (a.campaign_name) words.title = a.campaign_name;
      wrap.append(thumb, words);
      name.append(wrap);
      tr.append(name, ...cols.map((k) => {
        const v = metricOf(k, a.now, p);
        const td = el('td', 'st-num');
        // No real 3-second plays or ThruPlays for this ad: a dash that says why, never a stand-in number.
        if (v == null && MISSING_TIP[k]) td.title = MISSING_TIP[k];
        // ROAS: green at or over the winner line, red under break-even (with no costs, today's 2x and 1x). A loss is red.
        const cue = k === 'roas' ? roasTier(v, p) : k === 'profit' && v < 0 ? 'loss' : null;
        const value = keep(el('div', `st-value${cue ? ` st-${cue}` : ''}`, this.fmt(k, v, stats.currency)));
        td.append(value, this.change(k, v, metricOf(k, a.before, p)));
        return td;
      }));
      return tr;
    });
    const thead = el('thead'); thead.append(head);
    const tbody = el('tbody'); tbody.append(...rows);
    t.replaceChildren(thead, tbody);
    $('st-count').textContent = stats.ads.length === 1 ? '1 ad' : `${stats.ads.length} ads`;
    if (!rows.length) { const tr = el('tr'); const td = el('td', 'muted', 'No ads had impressions in these dates'); td.colSpan = cols.length + 1; tr.append(td); tbody.append(tr); }
  }

  // ---- The column picker ----

  toggleCols(on = $('st-cols-menu').hidden) {
    $('st-cols-menu').hidden = !on;
    $('st-cols').setAttribute('aria-expanded', String(on));
  }

  renderColsMenu() {
    $('st-cols-menu').replaceChildren(...METRICS.map((m) => {
      const label = el('label', 'st-col-row');
      const off = m.costs && !hasMargin(this.p);
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: this.cols.includes(m.key), disabled: off });
      box.addEventListener('change', () => {
        const next = box.checked ? [...this.cols, m.key] : this.cols.filter((k) => k !== m.key);
        this.cols = cleanColumns(next);
        write(KEYS.cols, this.cols);
        this.sig = '';
        if (this.data) this.renderStats();
      });
      label.append(box, el('span', '', m.label));
      label.title = off ? 'Save your numbers above to see it' : m.tip;
      if (off) label.classList.add('off');
      return label;
    }));
  }
}
