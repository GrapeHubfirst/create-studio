// The Usage tab (Christian, 2026-12-05): an in-house account owner's tab and limit, this month against their plan,
// where their Rendr Dollars went, every ledger line, every charge with its receipt, and what Rendr saved them. One
// request when it opens (GET /api/usage?month=), then a page of lines per "Show more" (GET /api/usage/lines).
// Own-keys accounts never see the tab (web/usage-tab.js shows its entries only when /api/me sends usage_tab).
// The redesign (Christian tested staging on 2026-12-05: "a jumbled mess", nobody knows what to read first): one centered
// column read top to bottom, (a) what you owe now (your tab against its limit), (b) your trust level and exactly what
// gets you to the next one (web/trust-ring.js), (c) what you saved, in US dollars, (d) your usage history. Each section
// says one thing in a few large plain lines; the rest sits behind a quiet "Details". A skeleton holds the shape while
// the month loads, sections rise in as they scroll into view and the big numbers count up (none of it with reduced
// motion). The look stays the app's: the display caps, the chrome bar, the grey glass cards (.us-* in theme.css).
// The declutter (Christian, 2026-12-07, after the Earn window: "so cluttered, nothing sticks out"): five sections in the
// order of what a member does, (1) what you can spend now, (2) Auto-refill, (3) the packs, (4) what you saved, one number,
// (5) history, each with one headline, one number that matters and at most one grey line; every explanation, the trust
// level, the ladder, the tables and the per-saving cards sit behind a plain disclosure (.us-details).
import { api } from './api.js';
import { toast } from './grid.js';
import { keep } from './shared/i18n-core.js';
import { rdText, chargeUsd } from './shared/pricing.js';
import { packsBlock, refillSection } from './packs-ui.js';
import { trustSection, trustLevel, fillRing } from './trust-ring.js';
import { payTab } from './usage-tab.js';
import { leftBeforeBilled, chatAllowance } from './shared/spend-left.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const usd = (v) => `$${Number(v || 0).toFixed(2)}`;
const usd0 = (v) => (Number(v) % 1 ? usd(v) : `$${Number(v)}`);
// An auto-refill's R$ are whole (rounded down), so its history line says "$100, R$105".
const rd0 = (v) => `R$${Number(v || 0)}`;
// What is left, a tab or a balance in Rendr Dollars: two decimals; a limit is whole when it is whole ("R$25").
const rd2 = (v) => `R$${Number(v || 0).toFixed(2)}`;
const rd0v = (v) => (Number(v) % 1 ? rd2(v) : `R$${Number(v)}`);
const shortDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shiftMonth = (m, by) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + by, 1)); return d.toISOString().slice(0, 7); };
const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// A saving in dollars: the Worker sends `usd` (worker/usage-view.js withUsd); R$1 is $1 to the cent otherwise.
const savedUsd = (x) => (x?.usd != null ? Number(x.usd) : chargeUsd(x?.rd || 0));

export const KIND_WORDS = { image: 'Images', video: 'Videos', song: 'Songs', voiceover: 'Voiceovers', upscale: 'Upscales', render: 'Finished ads', repair: 'Repairs', ai: "Rendr's AI", link_fetch: 'Link fetches', other: 'Other' };
const KIND_ONE = { image: 'Image', video: 'Video', song: 'Song', voiceover: 'Voiceover', upscale: 'Upscale', render: 'Finished ad', repair: 'Repair', ai: "Rendr's AI", link_fetch: 'Link fetch', other: 'Other' };
export const STATUS_WORDS = { charged: 'Charged', running: 'Running', failed: 'Failed, not charged', stopped: 'Stopped, not charged', canceled: 'Canceled, not charged', free_start: 'Free start', free_repair: 'Free repair', included: 'Included in your plan', free: 'Free' };
const CHARGE_KIND = { tab: 'Tab', upfront: 'Ad charged before it ran', pack: 'Rendr Dollar pack', auto_refill: 'Auto-refill' };
const CHARGE_STATUS = { paid: 'Paid', failed: "Didn't go through", charging: 'Going through', canceled: 'Canceled' };
const SAVED_TITLE = { failed: 'Failed generations, never charged', free_repairs: 'Free repairs', free_start: 'Free starting ads', wallets: 'No money paid up front' };
const COMPARE_TITLE = { higgsfield: 'Next to Higgsfield', makers: 'Next to buying from each AI company' };
const AD_BUCKET = { single: 'Single generations', ai: "Rendr's AI", rest: 'Everything else' };
// A Home chat's row (8.5): the chat whose lines these are was deleted, and how many messages the member sent in it this month.
const DELETED_CHAT = 'Deleted chat';
const messagesText = (n) => (Number(n) === 1 ? 'One message' : `${Number(n) || 0} messages`);

// The one plain line under each saving: what it is, in a sentence.
function savedLine(x) {
  const v = usd(savedUsd(x));
  if (x.id === 'free_start') return x.count === 1 ? `1 ad we made free when you signed up, worth ${v} at our prices.` : `${x.count} ads we made free when you signed up, worth ${v} at our prices.`;
  if (x.id === 'failed') return x.count === 1 ? '1 generation failed, and you paid nothing for it.' : `${x.count} generations failed, and you paid nothing for them.`;
  if (x.id === 'free_repairs') return x.count === 1 ? '1 repair was free with your plan.' : `${x.count} repairs were free with your plan.`;
  if (x.id === 'wallets') return 'Other AI sites make you load money before you can make anything. Here you only pay for what you make.';
  return null;
}

// What the big total is made of, one short phrase per saving that is really in it (the same items worker/usage-view.js
// savingsOf adds up). The comparisons are not in the total, so they are not named here.
export function madeOfPhrases(saved) {
  const out = [];
  for (const x of saved || []) {
    const c = x.count;
    if (x.id === 'failed') out.push(c === 1 ? '1 failed generation you did not pay for' : `${c} failed generations you did not pay for`);
    else if (x.id === 'free_repairs') out.push(c === 1 ? '1 free repair from your plan' : `${c} free repairs from your plan`);
    else if (x.id === 'free_start') out.push(c === 1 ? '1 free starting ad' : `${c} free starting ads`);
    else if (x.id === 'wallets') out.push('an estimate of the unused money other AI sites make you load first');
  }
  return out;
}

// A number that counts up from zero when its section comes into view. The text is the final value from the start, so
// a reader with no motion, a screen reader or a test reads the real number.
function countEl(cls, value, text) {
  const e = el('span', cls, text);
  e.dataset.count = String(value);
  e.setAttribute('translate', 'no');
  return e;
}
function countUp(e) {
  const to = Number(e.dataset.count);
  const final = e.textContent;
  if (!Number.isFinite(to) || to <= 0 || !/\$/.test(final)) return;
  const pre = final.slice(0, final.indexOf('$') + 1);
  const start = performance.now(); const dur = 900;
  const step = (t) => {
    const k = Math.min(1, (t - start) / dur);
    const eased = 1 - (1 - k) ** 3;
    e.textContent = k >= 1 ? final : `${pre}${(to * eased).toFixed(2)}`;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export class UsageTab {
  constructor(root) {
    this.root = root;
    this.month = null;
    this.data = null;
    this.nextOffset = null;
    // A pack bought in another tab, or credited on the return from the checkout: the tab is read again if it is open.
    document.addEventListener('rendr:packs', () => { if (this.data && this.root.isConnected && !this.root.closest('[hidden]')) this.load(this.month); });
  }

  async show() { await this.load(this.month); }

  async load(month) {
    // The first open shows the page's shape while it loads; a month switch keeps the page and dims it.
    if (!this.data) this.root.replaceChildren(skeleton());
    else this.root.querySelector('.us-wrap')?.classList.add('us-busy');
    let d;
    try { d = await api('GET', `/api/usage${month ? `?month=${encodeURIComponent(month)}` : ''}`); } catch (e) {
      this.root.querySelector('.us-wrap')?.classList.remove('us-busy');
      if (!this.data) this.root.replaceChildren(failed(e.message, () => this.load(month)));
      else toast(e.message, null, null, { error: true });
      return;
    }
    this.data = d;
    this.month = d.month;
    this.nextOffset = d.lines.next_offset;
    this.render();
  }

  render() {
    const d = this.data;
    const wrap = el('div', 'us-wrap');
    const nav = el('div', 'us-month');
    const prev = el('button', 'us-mbtn', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', 'Previous month');
    const next = el('button', 'us-mbtn', '›'); next.type = 'button'; next.setAttribute('aria-label', 'Next month');
    next.disabled = d.current;
    prev.addEventListener('click', () => this.load(shiftMonth(this.month, -1)));
    next.addEventListener('click', () => this.load(shiftMonth(this.month, 1)));
    nav.append(prev, el('span', 'us-mname', monthName(d.month)), next);
    // What you saved stays first and big (Christian, 2026-12-08: "That still needs to be at the top"), then what you can
    // spend, Auto-refill above the packs, the packs and history.
    wrap.append(nav, ...[this.savedSection(d), this.spendSection(d), this.trustCard(d), this.chatSection(d), refillSection(d.now), packsBlock(d.now), this.historySection(d)].filter(Boolean));
    this.root.replaceChildren(wrap);
    this.animate(wrap);
    document.dispatchEvent(new CustomEvent('rendr:usage-drawn')); // the dock's Top up scrolls to Add Rendr Dollars once the page is drawn (app.js)
  }

  // Sections rise in as they come into view, the ring fills and the big numbers count up. Only with motion allowed and
  // a browser that can tell what is in view; otherwise everything is simply there.
  animate(wrap) {
    if (reduceMotion() || typeof IntersectionObserver !== 'function') return;
    wrap.classList.add('us-anim');
    let batch = 0; let timer = null;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        const s = e.target;
        s.style.transitionDelay = `${Math.min(batch, 4) * 80}ms`;
        batch++;
        clearTimeout(timer); timer = setTimeout(() => { batch = 0; }, 120);
        s.classList.add('in');
        setTimeout(() => { s.querySelectorAll('[data-count]').forEach(countUp); if (s.querySelector('.tr-fill')) fillRing(s); }, 120 + Math.min(batch, 4) * 80);
      }
    }, { threshold: 0.08 });
    wrap.querySelectorAll('.us-sec').forEach((s) => io.observe(s));
  }

  section(title, cls = '') {
    const s = el('section', 'us-sec'); if (cls) s.classList.add(...cls.split(' '));
    s.append(el('h2', 'us-h', title));
    return s;
  }

  sub(title, note) {
    const head = el('div', 'us-subhead');
    head.append(el('h3', 'us-h3', title));
    if (note) head.append(el('span', 'us-note', note));
    return head;
  }

  // (1) What you can spend: the one big number is what is left before you're billed (Christian, 2026-12-11: "If I have a $25
  // limit and I spent $20, I see that I can only spend $5 more"): the limit, less the tab, plus any Rendr Dollars, which are
  // spent first (web/shared/spend-left.js). Under it, smaller, the tab against the limit and when the card is charged; the
  // Rendr Dollars balance on its own row only above zero. The monthly bar, the card, the charge rule and the trust level are
  // secondary, in full text colour. Past due, "Pay my tab" is the one bold action here.
  spendSection(d) {
    const now = d.now;
    const m = d.month_limits || {};
    const s = this.section('What you can spend', 'us-owe');
    const { left, tab, limit, balance } = leftBeforeBilled(now);
    const num = el('div', 'us-owe-num');
    num.append(countEl('us-big', left, rd2(left)), el('span', 'us-left', "left before you're billed"));
    s.append(num);
    s.append(el('p', 'us-plain us-tabline', `Your tab: ${rd2(tab)} of your ${rd0v(limit)} limit. Your card is charged when it reaches the limit.`));
    if (balance > 0) {
      const row = el('div', 'us-balrow');
      row.append(el('span', 'us-balrow-l', 'Your Rendr Dollars'), el('span', 'us-balrow-v', rd2(balance)));
      s.append(row);
    }
    const r = now.charge_rule || {};
    if (now.state === 'past_due') {
      s.append(el('p', 'us-plain us-warn', "Your last charge didn't go through. Making new things is paused until it is paid."));
      const pay = el('button', 'pill-btn primary us-pay', 'Pay my tab'); pay.type = 'button';
      pay.addEventListener('click', () => payTab(pay));
      s.append(pay);
    } else {
      s.append(el('p', 'us-small', 'Rendr Dollars you add are spent first. Your tab only starts when they run out.'));
    }
    if (m.spent_rd != null) {
      const bar = el('div', 'us-bar');
      const fill = el('i');
      fill.style.width = `${m.monthly_rd > 0 ? Math.min(100, (m.spent_rd / m.monthly_rd) * 100) : 0}%`;
      bar.append(fill);
      s.append(bar);
      s.append(el('p', 'us-bar-text', m.monthly_rd == null ? `${rdText(m.spent_rd)} spent this month, no monthly limit` : `${rdText(m.spent_rd)} of ${rdText(m.monthly_rd)} spent this month`));
    }
    const facts = el('div', 'us-facts');
    const fact = (label, value) => { const f = el('div', 'us-fact'); f.append(el('span', 'us-fact-l', label), el('span', 'us-fact-v', value)); return f; };
    facts.append(fact('Card', now.card ? `•••• ${now.card.last4}` : 'The card on your plan'));
    if (now.upfront_ads_left > 0) facts.append(fact('Ads paid up front', `${now.upfront_ads_left} left`));
    s.append(facts);

    const det = el('details', 'us-details');
    det.append(el('summary', null, 'How this works'));
    det.append(el('p', null, `${now.open_usd > 0 ? 'This is what you made that we have not charged yet.' : 'Nothing to pay right now.'} We charge your card when your tab reaches ${usd0(now.limit_usd)}, or after ${r.any_after_days ?? 7} days.`));
    if (now.upfront_ads_left > 0) {
      det.append(el('p', null, now.upfront_ads_left === 1
        ? "You're new, so your next full ad from the Plan tab is paid before it starts. After that, ads go on your tab too."
        : `You're new, so your next ${now.upfront_ads_left} full ads from the Plan tab are paid before they start. After that, ads go on your tab too.`));
    }
    const l = now.ladder || {};
    if (r.limit_usd != null) det.append(el('p', null, `Your card is charged when your tab reaches ${usd0(r.limit_usd)}, once it is a day old and at least ${usd0(r.floor_usd)}, or after ${r.any_after_days} days, whichever comes first.`));
    if (l.steps?.[1] != null) det.append(el('p', null, `A charge that doesn't go through puts your limit back to ${usd0(l.steps[1])}.`));
    det.append(el('p', null, 'An ad that costs more than your limit is charged in full before it runs.'));
    s.append(det);
    const how = el('a', 'us-how-link', 'How billing works'); how.href = '/billing.html'; how.target = '_blank'; how.rel = 'noopener';
    s.append(how);

    return s;
  }

  // (1a) The trust level, its own card right under what you can spend (Christian, 2026-12-11: "the trust score should be its
  // own section under what they have left to spend"). The ring, the limit and the one thing that reaches the next level
  // show at once; the four levels sit behind one fold, so the card stays a 3 second read.
  trustCard(d) {
    const now = d.now || {};
    if (!trustLevel(now.ladder)) return null;
    const s = this.section('Your trust level', 'us-trustcard');
    const body = trustSection(now);
    const levels = body.querySelector('.tr-levels');
    if (levels) {
      const fold = el('details', 'us-details us-trust');
      fold.append(el('summary', null, 'See the 4 levels'));
      fold.append(levels);
      body.append(fold);
    }
    s.append(body);
    setTimeout(() => fillRing(body), 0);
    return s;
  }

  // (1b) Rendr's AI chat, in the same card style right under it (Christian, 2026-12-11): how much of this month's usage the
  // chat was. The amount is the one big number; Starter and Pro also see how much of the chat their plan includes is used,
  // as a percent and about how many messages are left. Scale is unlimited, so only the amount. Never a price for a message.
  chatSection(d) {
    const c = d.month_limits?.ai_chat;
    if (!c) return null;
    const s = this.section("Rendr's AI chat", 'us-owe us-chat');
    const num = el('div', 'us-owe-num');
    num.append(countEl('us-big', c.spent_rd, rd2(c.spent_rd)), el('span', 'us-left', 'used in chat this month'));
    s.append(num);
    const a = chatAllowance(c);
    if (a) {
      const bar = el('div', 'us-bar');
      const fill = el('i'); fill.style.width = `${a.percent}%`; bar.append(fill);
      s.append(bar);
      s.append(el('p', 'us-bar-text', `${a.percent}% of your included chat is used`));
      if (a.used_up) s.append(el('p', 'us-plain', 'Your included chat is used up. More chat goes on your tab.'));
      else if (d.current && a.messages_left != null) s.append(el('p', 'us-plain', `About ${a.messages_left} messages left this month.`));
    }
    return s;
  }

  // (0) What you saved, first and big: the number, one line and what it is counted from. Each saving and the
  // comparisons are behind "See what's in it". An estimate says "about".
  savedSection(d) {
    const s = this.section('What you saved', 'us-hero');
    const saved = d.saved || [];
    const total = d.saved_total || { rd: 0, estimate: false };
    const t = savedUsd(total);
    s.append(countEl('us-hero-num', t, usd(t)), el('p', 'us-hero-line', !saved.length ? 'Nothing to show yet this month.' : total.estimate ? 'Saved with Rendr this month. Part of it is an estimate.' : 'Saved with Rendr this month.'));
    // Say plainly what the total adds up (D-333): shown, not hidden.
    const made = madeOfPhrases(saved);
    if (made.length) {
      const line = el('p', 'us-hero-made');
      line.append(el('span', 'us-made-lead', 'Counted from:'));
      made.forEach((m, i) => { line.append(i ? ' · ' : ' ', el('span', 'us-made-item', m)); });
      s.append(line);
    }
    const vs = d.compare || [];
    if (!saved.length && !vs.length) return s;
    const det = el('details', 'us-details us-saved-more');
    det.append(el('summary', null, "See what's in it"));
    if (saved.length) {
      const list = el('div', 'us-saved');
      for (const x of saved) list.append(this.savedCard(SAVED_TITLE[x.id] || x.id, `${x.estimate ? 'about ' : ''}${usd(savedUsd(x))}`, x, savedLine(x), savedUsd(x)));
      det.append(list);
    }
    if (vs.length) {
      det.append(this.sub('Next to other ways to make the same things'));
      const list = el('div', 'us-saved us-vs');
      for (const x of vs) list.append(this.savedCard(COMPARE_TITLE[x.id] || x.id, `about ${usd(savedUsd(x))} less`, x, (x.count === 1 ? `You paid ${usd(x.paid_usd ?? chargeUsd(x.paid_rd))} here for this thing.` : `You paid ${usd(x.paid_usd ?? chargeUsd(x.paid_rd))} here for these ${x.count} things.`), null));
      det.append(list, el('p', 'us-note', "These aren't in the total above. Each one is another way you could have made the same things."));
    }
    s.append(det);
    return s;
  }

  // One saving: its title, its number and one plain line; how it is counted is a grey paragraph (the section's own
  // disclosure is already closed around it).
  savedCard(title, value, x, line, count) {
    const card = el('div', 'us-card');
    card.append(el('span', 'us-card-t', title), count != null ? countEl('us-card-v', count, value) : el('span', 'us-card-v', value));
    if (line) card.append(el('p', 'us-card-line', line));
    if (x.packs) for (const p of x.packs) card.append(el('span', 'us-sub', `Others ask for ${usd0(p.min_usd)} up front. You spent ${usd(chargeUsd(p.spent_rd))}.`));
    if (x.how) card.append(el('p', 'us-card-how', x.how));
    return card;
  }

  // (5) History: your plan this month, spending by day, every charge with its receipt, every line. Each block has its
  // title and its one number; the tables are behind "See all ...".
  historySection(d) {
    const s = this.section('History', 'us-history');
    s.append(...[this.limitsBlock(d.month_limits), this.spendBlock(d.spend), this.chargesBlock(d.charges), this.linesBlock(d.lines)].filter(Boolean));
    return s;
  }

  // This month against the plan, without the Rendr Dollars spent (the first section shows that): finished ads, free
  // repairs, Rendr's AI on Scale, jobs at once.
  limitsBlock(m) {
    const meters = [];
    const meter = (label, used, max, valueText) => {
      const b = el('div', 'us-meter');
      b.append(el('span', 'us-card-t', label), el('span', 'us-meter-value', valueText));
      if (max) { const track = el('div', 'us-bar'); const fill = el('i'); fill.style.width = `${Math.min(100, (used / max) * 100)}%`; track.append(fill); b.append(track); }
      return b;
    };
    if (m.ads) meters.push(m.ads.limit == null ? meter('Finished ads', 0, 0, 'Unlimited') : meter('Finished ads', m.ads.used, m.ads.limit, `${m.ads.used} of ${m.ads.limit}`));
    if (m.repairs.included) meters.push(meter('Free repairs', m.repairs.used, m.repairs.included, `${m.repairs.used} of ${m.repairs.included}`));
    // Rendr's AI chat has its own card under "What you can spend" (chatSection), so no meter for it here.
    if (m.jobs_at_once) meters.push(meter('Jobs at once', 0, 0, String(m.jobs_at_once)));
    const box = el('div', 'us-block');
    box.append(this.sub('Your plan this month', m.plan ? `${{ starter: 'Starter', pro: 'Pro', scale: 'Scale' }[m.plan]}${m.grandfathered ? ' (your original plan)' : ''}` : null));
    if (meters.length) { const grid = el('div', 'us-meters'); grid.append(...meters); box.append(grid); }
    appendRepairsLeft(box, m.repairs);
    if (m.running_rd > 0) box.append(el('p', 'us-note', `${rdText(m.running_rd)} more is running now and is charged only if it finishes.`));
    return box;
  }

  // Spending: charged R$ by day (bars), by kind and by ad.
  spendBlock(sp) {
    const box = el('div', 'us-block');
    box.append(this.sub('Spending', `${rdText(sp.total_rd)} charged`));
    const max = Math.max(...sp.by_day.map((x) => x.rd), 0);
    const days = el('div', 'us-days');
    const cap = el('p', 'us-note us-day-cap', 'Tap a bar to see that day.');
    for (const x of sp.by_day) {
      const col = el('div', 'us-day');
      const label = `${shortDay(`${x.day}T00:00:00Z`)}: ${rdText(x.rd)}`;
      col.title = label;
      col.tabIndex = 0; col.setAttribute('role', 'button'); col.setAttribute('aria-label', label);
      const show = () => { cap.textContent = label; };
      col.addEventListener('click', show); col.addEventListener('focus', show);
      const b = el('i'); b.style.height = max ? `${Math.max(x.rd > 0 ? 3 : 0, (x.rd / max) * 100)}%` : '0';
      col.append(b, el('span', 'us-day-n', String(Number(x.day.slice(8)))));
      days.append(col);
    }
    box.append(days, cap);
    const more = el('details', 'us-details');
    more.append(el('summary', null, 'See what it went on'));
    const two = el('div', 'us-two');
    const rows = (title, items) => {
      const card = el('div', 'us-card');
      card.append(el('span', 'us-card-t', title));
      const top = Math.max(...items.map((i) => i.rd), 0);
      for (const i of items) {
        const r = el('div', 'us-row');
        const name = el('span', 'us-row-name');
        name.append(i.label);
        r.append(name, el('span', 'us-row-n', i.sub ?? `${i.count} made`), el('span', 'st-value', rdText(i.rd)));
        const track = el('div', 'us-bar thin'); const fill = el('i'); fill.style.width = top ? `${(i.rd / top) * 100}%` : '0'; track.append(fill);
        card.append(r, track);
      }
      if (!items.length) card.append(el('p', 'us-note', 'Nothing yet this month.'));
      return card;
    };
    two.append(
      rows('By kind', sp.by_kind.map((k) => ({ label: KIND_WORDS[k.kind] || k.kind, rd: k.rd, count: k.count }))),
      // A Home chat is one row (8.5): its title (or "Deleted chat"), the messages sent in it this month and one R$ total.
      rows('By ad', sp.by_ad.map((a) => ({ label: a.name ? keep(el('span', '', a.name)) : a.deleted ? DELETED_CHAT : AD_BUCKET[a.id] || a.id, rd: a.rd, count: a.count, ...(a.chat ? { sub: messagesText(a.messages) } : {}) }))),
    );
    more.append(two);
    box.append(more);
    return box;
  }

  // Every line this month, newest first, 50 at a time.
  linesBlock(lines) {
    const box = el('div', 'us-block');
    box.append(this.sub('Every line', `${lines.total} this month`));
    if (!lines.items.length) { box.append(el('p', 'us-note', 'Nothing yet this month.')); return box; }
    const det = el('details', 'us-details');
    det.append(el('summary', null, 'See every line'));
    const wrap = el('div', 'st-table-wrap');
    const table = el('table', 'st-table us-table');
    const head = el('tr');
    for (const [t, num] of [['Date', false], ['What', false], ['Ad', false], ['R$', true], ['Status', false]]) { const th = el('th', num ? 'st-num' : ''); th.append(el('span', 'st-sort', t)); head.append(th); }
    const thead = el('thead'); thead.append(head);
    this.tbody = el('tbody');
    table.append(thead, this.tbody);
    wrap.append(table);
    det.append(wrap);
    this.addLines(lines.items);
    this.more = el('button', 'pill-btn ghost us-more', 'Show more'); this.more.type = 'button';
    this.more.hidden = this.nextOffset == null;
    this.more.addEventListener('click', () => this.loadMore());
    det.append(this.more);
    box.append(det);
    return box;
  }

  addLines(items) {
    for (const l of items) {
      const tr = el('tr');
      const what = el('td');
      what.append(el('span', '', KIND_ONE[l.kind] || l.kind));
      if (l.model) what.append(el('span', 'us-sub', l.model));
      const ad = el('td'); if (l.ad) ad.append(keep(el('span', '', l.ad))); else if (l.ad_gone) ad.append(el('span', '', DELETED_CHAT));
      const rd = el('td', 'st-num');
      rd.append(el('span', 'st-value', rdText(l.rd)));
      if ((l.status === 'failed' || l.status === 'canceled' || l.status.startsWith('free')) && l.list_rd > 0) rd.append(el('span', 'us-sub', `would be ${rdText(l.list_rd)}`));
      const status = el('td', 'us-status', STATUS_WORDS[l.status] || l.status);
      status.classList.add(l.status);
      tr.append(el('td', '', shortDay(l.at)), what, ad, rd, status);
      this.tbody.append(tr);
    }
  }

  async loadMore() {
    if (this.nextOffset == null) return;
    this.more.disabled = true;
    try {
      const r = await api('GET', `/api/usage/lines?month=${encodeURIComponent(this.month)}&offset=${this.nextOffset}`);
      this.addLines(r.items);
      this.nextOffset = r.next_offset;
    } catch (e) { toast(e.message, null, null, { error: true }); } finally { this.more.disabled = false; this.more.hidden = this.nextOffset == null; }
  }

  // Every charge this month, with its receipt.
  chargesBlock(charges) {
    const box = el('div', 'us-block');
    box.append(this.sub('Charges and receipts', charges.length ? `${charges.length} this month` : null));
    if (!charges.length) { box.append(el('p', 'us-note', 'No charges this month.')); return box; }
    const det = el('details', 'us-details');
    det.append(el('summary', null, 'See all charges'));
    const wrap = el('div', 'st-table-wrap');
    const table = el('table', 'st-table');
    const head = el('tr');
    for (const [t, num] of [['Date', false], ['What', false], ['Amount', true], ['Card', false], ['Status', false], ['Receipt', false]]) { const th = el('th', num ? 'st-num' : ''); th.append(el('span', 'st-sort', t)); head.append(th); }
    const thead = el('thead'); thead.append(head);
    const body = el('tbody');
    for (const c of charges) {
      const tr = el('tr');
      const amt = el('td', 'st-num'); amt.append(el('span', 'st-value', usd(c.total_usd ?? c.amount_usd)));
      if (c.tax_usd) amt.append(el('span', 'us-sub', `${usd(c.tax_usd)} tax`));
      const rec = el('td');
      if (c.receipt) { const b = el('button', 'link-btn', 'Receipt'); b.type = 'button'; b.addEventListener('click', () => this.receipt(c.id, rec, b)); rec.append(b); }
      tr.append(el('td', '', shortDay(c.at)), el('td', '', c.kind === 'auto_refill' ? `Auto-refill: ${usd0(c.amount_usd)}, ${rd0(c.rd)}` : (CHARGE_KIND[c.kind] || c.kind)), amt, el('td', '', c.card_last4 ? `•••• ${c.card_last4}` : ''), el('td', '', CHARGE_STATUS[c.status] || c.status), rec);
      body.append(tr);
    }
    table.append(thead, body);
    wrap.append(table);
    det.append(wrap);
    box.append(det);
    return box;
  }

  async receipt(id, cell, btn) {
    btn.disabled = true;
    // The window opens inside the click, before the wait: a browser blocks one opened after a slow answer (like buyPack).
    const win = window.open('about:blank', '_blank');
    if (win) { try { win.opener = null; } catch { /* read-only in some engines */ } }
    try {
      const r = await api('GET', `/api/billing/receipt/${id}`);
      if (r.pdf_url) { if (win) win.location.href = r.pdf_url; else location.href = r.pdf_url; return; }
      win?.close();
      cell.querySelector('.ub-lines')?.remove();
      const list = el('ul', 'ub-lines');
      // A click of several items comes with them under it (worker/usage-billing.js receiptView).
      for (const l of r.lines) {
        const li = el('li', '', `${l.label}: ${l.text}`);
        if (l.items?.length) { const sub = el('ul', 'ub-lines'); for (const x of l.items) sub.append(el('li', '', `${x.label}: ${x.text}`)); li.append(sub); }
        list.append(li);
      }
      cell.append(list);
    } catch (e) { win?.close(); toast(e.message, null, null, { error: true }); } finally { btn.disabled = false; }
  }
}

// The page's shape while the first month loads: the month, the spend card, the auto-refill card, the pack row and the
// saved number, in the sizes they will have, so nothing jumps when the numbers arrive.
function skeleton() {
  const wrap = el('div', 'us-wrap us-skel');
  wrap.setAttribute('aria-busy', 'true');
  wrap.setAttribute('aria-label', 'Loading your usage');
  const bone = (...cls) => { const b = el('i', 'sk'); b.classList.add(...cls); return b; };
  const sec = (...kids) => { const s = el('div', 'us-sec'); s.append(...kids); return s; };
  const packs = el('div', 'sk-packs'); for (let i = 0; i < 5; i++) packs.append(bone('sk-card'));
  wrap.append(bone('sk-month'), sec(bone('sk-h'), bone('sk-big'), bone('sk-bar'), bone('sk-line', 'w75')), sec(bone('sk-h'), bone('sk-card')), sec(bone('sk-h'), packs), sec(bone('sk-h'), bone('sk-hero')));
  return wrap;
}

// The first load failed: say so in the page, with a way to try again, never a blank tab.
function failed(message, retry) {
  const wrap = el('div', 'us-wrap');
  const s = el('div', 'us-sec us-failed');
  s.append(el('h2', 'us-h', "Your usage didn't load"), el('p', 'us-plain', message || 'Try again in a moment.'));
  const b = el('button', 'pill-btn primary', 'Try again'); b.type = 'button';
  b.addEventListener('click', retry);
  s.append(b);
  wrap.append(s);
  return wrap;
}

// "X of N free repairs left this month", under the meters (worker/repair-billing.js counts them). `left` is null for a
// month that is over, and then nothing shows.
function appendRepairsLeft(section, r) {
  if (r?.included && r.left != null) section.append(el('p', 'us-note', `${r.left} of ${r.included} free repairs left this month (experimental)`));
}
