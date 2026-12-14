// The trial window (home_chat_revamp 4.12, round 8 B4; Christian, 12-10 8:05 pm: "Before they are able to do anything they have
// to click and make a trial. If they click Generate or if they click Make a Plan, they have to make a trial first. A pop-up
// comes up, prompting them to make a trial and bringing them through that process."). A guest in the studio (web/api.js
// setGuest) sees this box the first time they would make, save, upload or spend anything: the three plans and their free
// trial, each button the Whop checkout the pricing page points at. One source of prices and words: the plans are read from the
// landing page's own Pricing block (web/index.html #pricing, fetched once), the month and year prices from web/shared/new-plans.js
// as that page's switch reads them, and the checkout links from /config.js through the same referral rules (web/shared/referral.js),
// so an affiliate's visitor still credits the affiliate. The guest's message and typed draft are kept in this browser by
// web/home.js (GUEST_MSG_KEY, GUEST_DRAFT_KEY) and sent again after the trial starts, so the chat picks up where they were.
import { newPlanBill, NEW_PLAN_KEY } from './shared/new-plans.js';
import { REF_KEY, currentRef, trialHref, SEO_KEY, SEO_TRIAL_URL, fromSeo } from './shared/referral.js';
import { GRANDFATHER_LINE } from './shared/plan-table.js';

export const TRIAL_TITLE = 'Start free to make this.';
export const TRIAL_SUB = 'Pick a plan. Your first 3 days are free, and your message comes with you.';
export const TRIAL_CTA = 'Start free trial';
export const BILL_LABEL = { month: 'Monthly', year: 'Yearly' };
export const YEAR_BADGE = 'Up to 21% off';
// The foot carries the grandfathering line like the pricing page and Settings (round 9 part 4).
export const TRIAL_FOOT = `3 days free on every plan. Your card is charged when the 3 days end, unless you cancel before then. You see the price of every image and clip before you click. ${GRANDFATHER_LINE}`;
const ORDER = ['starter', 'pro', 'scale'];
const FAMILY = { starter: 'Starter', pro: 'Pro', scale: 'Scale' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

// The plans as the landing page's Pricing block lists them: each card's family, name and the new era's feature lines (the lines a
// member reads once in-house is live; the old era's lines are today's keys plans). `doc` is that page, parsed.
export function readPlans(doc) {
  const out = [];
  for (const card of doc.querySelectorAll('#pricing [data-card]')) {
    const family = card.dataset.card;
    if (!FAMILY[family]) continue;
    const list = card.querySelector('.pr-list[data-era="new"]') || card.querySelector('.pr-list:not([data-era="old"])') || card.querySelector('.pr-list');
    const features = [...(list?.querySelectorAll('li') || [])].map((li) => ({ head: li.querySelector('b')?.textContent.trim() || (li.querySelector('span') ? '' : li.textContent.trim()), note: li.querySelector('span')?.textContent.trim() || '' })).filter((f) => f.head || f.note);
    out.push({ family, name: card.querySelector('.pr-name')?.textContent.trim() || FAMILY[family], features });
  }
  out.sort((a, b) => ORDER.indexOf(a.family) - ORDER.indexOf(b.family));
  return out;
}

// Where a plan's button goes: its own checkout from /config.js (cfg.plans by the plan's key, else the one checkout), through
// the referral rules the landing page uses (an affiliate's code, an SEO visitor's tagged link); /login when nothing is set.
export function planHref(plan, cfg = {}, { search = '', ref: storedRef = null, seo: storedSeo = null, now = Date.now() } = {}) {
  const url = cfg.plans?.[plan] || cfg.checkoutUrl;
  if (!url) return '/login';
  const ref = currentRef(search, storedRef, now);
  const seo = fromSeo(search, storedSeo, now);
  return trialHref(url, ref, cfg.referralPromo, cfg.plans ? plan : null, cfg.promoPlans) || (seo && cfg.checkoutUrl ? `${SEO_TRIAL_URL}${seo.tool ? `&tool=${seo.tool}` : ''}&plan=${plan}` : url);
}

// The box's inner markup for one billing interval: the switch, the three cards and the terms line.
export function renderPlans(plans, bill, { cfg = {}, hrefOf = (plan) => planHref(plan, cfg) } = {}) {
  const BILL = newPlanBill();
  const sw = ['month', 'year'].map((b) => `<button type="button" class="gp-sw${b === bill ? ' on' : ''}" role="tab" aria-selected="${b === bill}" data-bill="${b}">${BILL_LABEL[b]}${b === 'year' ? ` <span class="gp-badge">${YEAR_BADGE}</span>` : ''}</button>`).join('');
  const cards = plans.map((p) => {
    const b = BILL[bill]?.[p.family];
    if (!b) return '';
    const best = p.family === 'pro';
    const lines = p.features.map((f) => `<li>${f.head ? `<b>${esc(f.head)}</b>` : ''}${f.note ? `<span>${esc(f.note)}</span>` : ''}</li>`).join('');
    return `<article class="gp-card${best ? ' best' : ''}" data-card="${esc(p.family)}">
      <h3 class="gp-name wide">${esc(p.name)}</h3>
      <div class="gp-price"><b data-price>${esc(b.price)}</b><span data-per>${esc(b.per)}</span></div>
      <p class="gp-sub" data-sub>${esc(b.sub)}</p>
      <a class="pill-btn ${best ? 'primary' : 'ghost'} gp-cta" data-trial data-plan="${esc(b.plan)}" href="${esc(hrefOf(b.plan))}">${TRIAL_CTA}</a>
      <ul class="gp-list">${lines}</ul>
    </article>`;
  }).join('');
  return `<div class="gp-switch" role="tablist" aria-label="Billing">${sw}</div><div class="gp-grid">${cards}</div><p class="gp-foot">${TRIAL_FOOT}</p>`;
}

export class PlansBox {
  // `root` is the dialog (#guest-plans in web/app.html); `fetchPage` answers the landing page's HTML (fetch('/') by default).
  constructor(root, { fetchPage = () => fetch('/', { credentials: 'omit' }).then((r) => r.text()), cfg = () => (typeof window !== 'undefined' ? window.CS_CONFIG || {} : {}), onOpen = null } = {}) {
    Object.assign(this, { root, fetchPage, cfg, onOpen, plans: null, bill: 'month', lastFocus: null, loading: null });
    this.body = root?.querySelector('.gp-body') || null;
    if (!root) return;
    root.querySelector('.gp-x')?.addEventListener('click', () => this.close());
    root.addEventListener('click', (e) => {
      if (e.target === root) return this.close();
      const sw = e.target.closest?.('[data-bill]');
      if (sw && sw.dataset.bill !== this.bill) { this.bill = sw.dataset.bill; this.draw(); return; }
      const a = e.target.closest?.('a[data-trial]');
      if (a && typeof window !== 'undefined' && window.fbq) window.fbq('track', 'InitiateCheckout');
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden) { e.preventDefault(); this.close(); } });
  }

  get isOpen() { return Boolean(this.root) && !this.root.hidden; }

  // The plans are read once from the landing page; until they land the box shows its heading alone, and a page that cannot be
  // read leaves one button to the plans page itself, so the visitor is never stuck.
  async load() {
    if (this.plans) return this.plans;
    this.loading ||= (async () => {
      try {
        const html = await this.fetchPage();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const plans = readPlans(doc);
        if (!plans.length) throw new Error('no plans on the page');
        this.plans = plans;
      } catch { this.plans = []; }
      return this.plans;
    })();
    return this.loading;
  }

  draw() {
    if (!this.body) return;
    if (!this.plans) { this.body.innerHTML = '<p class="gp-wait">Reading the plans…</p>'; return; }
    if (!this.plans.length) { this.body.innerHTML = `<p class="gp-wait"><a class="pill-btn primary" href="/#pricing">See the plans</a></p>`; return; }
    const cfg = this.cfg();
    const hrefOf = (plan) => planHref(plan, cfg, { search: typeof location !== 'undefined' ? location.search : '', ref: read(REF_KEY), seo: read(SEO_KEY) });
    // The switch shows only when the new plans are sold (their month and year keys in /config.js); until then monthly alone.
    const bill = cfg.plans?.[NEW_PLAN_KEY.year.starter] ? this.bill : 'month';
    this.body.innerHTML = renderPlans(this.plans, bill, { cfg, hrefOf });
    if (!cfg.plans?.[NEW_PLAN_KEY.year.starter]) this.body.querySelector('.gp-switch')?.remove();
  }

  async open() {
    if (!this.root || !this.root.hidden) return;
    this.lastFocus = typeof document !== 'undefined' ? document.activeElement : null;
    try { this.onOpen?.(); } catch { /* the box opens anyway */ }
    this.root.hidden = false;
    document.body.classList.add('gp-open');
    this.draw();
    this.root.querySelector('.gp-x')?.focus();
    await this.load();
    if (!this.root.hidden) this.draw();
  }

  close() {
    if (!this.root || this.root.hidden) return;
    this.root.hidden = true;
    document.body.classList.remove('gp-open');
    this.lastFocus?.focus?.();
  }
}
