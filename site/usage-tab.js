// Rendr in-house usage billing in the browser (PRD inhouse-usage-billing §9.3, D-210 to D-214): the banner of a tab
// that didn't go through, the How billing works window, the pop-up of a charge that didn't go through, the lock on the
// files that tab paid for, and Settings' Rendr Dollars section. Only in-house accounts get `usage_tab` from /api/me,
// so for everyone else none of this ever shows.
import { api } from './api.js';
import { toast } from './grid.js';
import { rdText, chargeUsd } from './shared/pricing.js';
import { autoRefillBlock } from './auto-refill-ui.js';
import { billingMode } from './billing-mode.js';
import { setMark } from './shared/terms-mark.js';
import { toTop } from './scroll-top.js';
import { leftBeforeBilled } from './shared/spend-left.js';

const $ = (id) => document.getElementById(id);
const money = (v) => `$${Number(v || 0).toFixed(2)}`;
const longDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
let tab = null;

export const usageTab = () => tab;

// The account's tab as /api/me (or GET /api/billing/tab) sends it; null for an own-keys account.
export function setUsageTab(next) {
  tab = next && next.mode === 'in_house' ? next : null;
  if (tab?.consent === true) setMark();
  if ($('open-usage')) $('open-usage').hidden = !tab; // the Usage tab (web/usage.js): in-house owners only
  if ($('open-billing-how')) $('open-billing-how').hidden = !tab; // "How does billing work?": the same people
  drawBanner();
  drawSettings();
  drawTopMoney();
  tabPopup();
  watchCharges();
}

// The top bar's money chip: the balance, then what is left to spend before the card is charged (the Usage tab's own
// numbers, web/shared/spend-left.js). Hidden for anyone not in-house. A click opens the Usage tab.
export function drawTopMoney() {
  const chip = $('top-money');
  if (!chip) return;
  chip.hidden = !tab;
  if (!tab) return;
  const { left, balance } = leftBeforeBilled(tab);
  $('top-money-balance').textContent = rdText(balance);
  $('top-money-left').textContent = rdText(left);
  chip.onclick = () => $('open-usage')?.click();
}

// The words and labels for a tab that didn't go through, shared by the banner and the pop-up.
const payLabel = (amount) => (tab.card ? `Pay ${amount} with card ending ${tab.card.last4}` : `Pay ${amount}`);

// A tab that didn't go through also opens a pop-up when the app opens, once per browser session (Christian,
// 2026-12-05), with the banner's two actions. Only an in-house account with an unpaid tab ever gets it.
export const TAB_POPUP_KEY = 'rendr-tab-popup';
export function tabPopup() {
  const modal = $('tab-modal');
  const failed = tab?.state === 'past_due' ? tab.failed_charge : null;
  if (!modal) return false;
  if (!failed) { modal.hidden = true; return false; }
  try { if (sessionStorage.getItem(TAB_POPUP_KEY)) return false; sessionStorage.setItem(TAB_POPUP_KEY, '1'); } catch { /* no storage: show it */ }
  const amount = money(failed.amount_usd);
  $('tab-modal-text').textContent = `Your Rendr tab of ${amount} didn't go through. Making new things is paused and the files it paid for are locked until it is paid.`;
  const close = () => { modal.hidden = true; };
  const pay = $('tab-modal-pay'); const card = $('tab-modal-card');
  pay.textContent = payLabel(amount);
  pay.onclick = () => { close(); payTab(pay); };
  card.onclick = () => { close(); anotherCard(card); };
  $('tab-modal-later').onclick = close;
  modal.hidden = false;
  return true;
}

// "How does billing work?" from the account menu (in-house display milestone, Christian 2026-12-05): a short page in
// fifth-grade words for a member who forgot or is still confused. Its lines come from GET /api/usage/how
// (worker/billing-how.js takes every rule and number from the code that runs the billing); each is its own paragraph,
// so the translator finds it whole. Only an in-house owner has the row, so nobody else ever opens it.
export async function openBillingHow() {
  const modal = $('billing-how-modal');
  if (!modal || !tab) return false;
  let view;
  try { view = await api('GET', '/api/usage/how'); } catch (e) { toast(e.message, null, null, { error: true }); return false; }
  const items = (view.items || []).map((lines) => {
    const li = document.createElement('li');
    for (const t of lines) { const p = document.createElement('p'); p.textContent = t; li.append(p); }
    return li;
  });
  $('billing-how-list').replaceChildren(...items);
  // The link is in the page with its address (r2: it used to wait for this answer and stayed hidden without it).
  const terms = $('billing-how-terms');
  if (terms && view.terms_url) terms.href = view.terms_url;
  $('billing-how-close').onclick = () => { modal.hidden = true; };
  modal.hidden = false;
  return true;
}

// What an in-house member was charged for one result, in R$ (contract C9); null when it is not priced.
export const chargedText = (item) => (item?.charged_rd == null ? null : rdText(item.charged_rd));

// A file made at or after the oldest line of a tab that didn't go through is locked until it is paid (D-213).
export function isLocked(item) {
  return Boolean(tab?.state === 'past_due' && tab.locked_from && item?.created_at && Date.parse(item.created_at) >= Date.parse(tab.locked_from));
}

// The lock on one tile: a badge, and its Download opens the banner instead of the file.
export function lockTile(el, download) {
  el.classList.add('locked');
  const b = document.createElement('span');
  b.className = 'tile-badge badge-locked';
  b.innerHTML = '<i></i>';
  b.append('Locked until your tab is paid');
  el.append(b);
  if (download) lockLink(download);
}

// A Download link that opens the banner instead of the file (the file itself answers 402 file_locked anyway).
export function lockLink(a) {
  const locked = a.cloneNode(true);
  locked.removeAttribute('href');
  locked.removeAttribute('download');
  locked.title = 'Locked until your tab is paid';
  locked.classList.add('is-locked');
  locked.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); showUsageBanner(); });
  a.replaceWith(locked);
  return locked;
}

// Brings the banner into view (a locked Download, a locked full-size view).
export function showUsageBanner() {
  const el = $('usage-banner');
  if (!el || el.hidden) return;
  toTop(true);
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

function drawBanner() {
  const el = $('usage-banner');
  if (!el) return;
  const failed = tab?.state === 'past_due' ? tab.failed_charge : null;
  el.hidden = !failed;
  if (!failed) { el.replaceChildren(); return; }
  const amount = money(failed.amount_usd);
  const text = document.createElement('span');
  text.textContent = `Your Rendr tab of ${amount} didn't go through. Making new things is paused and the files it paid for are locked.`;
  const pay = button(payLabel(amount), 'pill-btn primary', payTab);
  const other = button('Use another card', 'pill-btn', anotherCard);
  el.replaceChildren(text, pay, other);
}

function button(label, cls, onClick) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = cls; b.textContent = label;
  b.addEventListener('click', () => onClick(b));
  return b;
}

// Pay now: the tab tried again on the card the member picked (`card`: the one just saved on Whop's page), else the
// one picked before, else the newest saved card. A bank step goes to the bank and comes back to #billing.
export async function payTab(btn = null, card = null) {
  if (btn) btn.disabled = true;
  try {
    const r = card ? await api('POST', '/api/billing/tab/pay', card) : await api('POST', '/api/billing/tab/pay');
    if (r.redirect_url) { location.href = r.redirect_url; return; }
    // Back from saving a card with no tab to pay (a charge for an ad didn't go through, r2): the card is ready.
    if (r.paid && r.none) { toast('Your card is saved. Try again.'); return; }
    if (r.paid) { toast('Your tab is paid. Everything is unlocked.'); setTimeout(() => location.reload(), 1200); return; }
    toast('Your payment is going through. It shows here in a minute.');
  } catch (e) {
    toast(e.message, e.data?.checkout_url ? 'Use another card' : undefined, e.data?.checkout_url ? () => { location.href = e.data.checkout_url; } : undefined, { error: true });
  } finally {
    if (btn) btn.disabled = false;
  }
}

// Use another card: Whop's page for saving a card, which comes back to #billing-card and pays the tab with it.
async function anotherCard(btn) {
  btn.disabled = true;
  try { location.href = (await api('POST', '/api/billing/tab/card')).url; } catch (e) { toast(e.message, null, null, { error: true }); btn.disabled = false; }
}

// How billing works (r2 billing, Christian 2026-12-06: "make the billing terms obvious"): the window an in-house member
// agrees in, once. It opens by itself the first time the studio opens after setup (firstTerms), on every paid click
// until they agree (web/api.js sends the request again after Yes), and from the AI's link /app#billing-terms
// (`fromLink`: after Yes it says to go back to the AI chat and say continue). Its words come from GET
// /api/billing/consent (web/shared/consent-text.js): 4 short lines, the full terms folded under them, the small print
// with the Billing Terms and the Refund Policy, one big Yes, I agree and a small Not now. Yes sends back the version and
// the card it showed, so the record keeps the exact words agreed to. Resolves true once they agreed; Not now (or Escape)
// resolves false, and nothing paid is made until they agree.
let consentOpen = null;
export async function askConsent({ fromLink = false } = {}) {
  const modal = $('consent-modal');
  if (!modal) return false;
  if (consentOpen) return consentOpen;
  let view;
  try { view = await api('GET', '/api/billing/consent'); } catch (e) { toast(e.message, null, null, { error: true }); return false; }
  const ok = $('consent-ok'); const cancel = $('consent-cancel'); const msg = $('consent-msg');
  const lines = $('consent-lines'); const ask = $('consent-ask'); const doneBox = $('consent-done');
  const para = (t) => { const p = document.createElement('p'); p.textContent = t; return p; };
  const item = (t) => { const li = document.createElement('li'); li.textContent = t; return li; };
  const ul = document.createElement('ul');
  ul.append(...(view.bullets || []).map(item));
  if (view.heading) $('consent-title').textContent = view.heading;
  lines.replaceChildren(...(view.shortLines || []).map(item));
  if (view.details) $('consent-more').textContent = view.details;
  $('consent-text').replaceChildren(para(view.intro || ''), ul, para(view.limitRule || ''), ...(view.tabMeaning ? [para(view.tabMeaning)] : []), para(view.outro || ''));
  // Collapsed by default; whether they opened it is kept with the record.
  const details = $('consent-details');
  details.open = false;
  let opened = false;
  details.ontoggle = () => { if (details.open) opened = true; };
  modal.dataset.version = view.version;
  const showDone = () => { lines.hidden = true; ask.hidden = true; doneBox.hidden = false; $('consent-done-close').focus(); };
  if (view.consent) {
    if (tab) tab.consent = true;
    setMark();
    if (!fromLink) return true;
  }
  lines.hidden = false; ask.hidden = false; doneBox.hidden = true;
  msg.textContent = ''; ok.disabled = false;
  modal.hidden = false;
  if (view.consent) showDone(); else ok.focus();
  consentOpen = new Promise((resolve) => {
    const onKey = (e) => { if (e.key === 'Escape' && !ok.disabled) done(view.consent === true || tab?.consent === true); };
    const done = (v) => {
      modal.hidden = true; ok.onclick = null; cancel.onclick = null; details.ontoggle = null; $('consent-done-close').onclick = null;
      document.removeEventListener('keydown', onKey);
      consentOpen = null;
      resolve(v);
    };
    document.addEventListener('keydown', onKey);
    cancel.onclick = () => done(false);
    $('consent-done-close').onclick = () => done(true);
    ok.onclick = async () => {
      ok.disabled = true; msg.textContent = '';
      try {
        await api('POST', '/api/billing/consent', { version: view.version, card_last4: view.card_last4 || null, agreed: true, details_opened: opened });
        if (tab) tab.consent = true;
        setMark();
        ok.disabled = false;
        if (fromLink) showDone(); else done(true);
      } catch (e) { msg.textContent = e.message; ok.disabled = false; }
    };
  });
  return consentOpen;
}

// The first time the studio opens after setup, for an in-house owner who hasn't agreed yet: the window by itself, once
// per browser session (Not now holds until the next visit; every paid click still opens it). True when it opened.
export const TERMS_ASKED_KEY = 'rendr-terms-asked';
export function firstTerms() {
  if (!tab || tab.consent !== false) return false;
  try { if (sessionStorage.getItem(TERMS_ASKED_KEY)) return false; sessionStorage.setItem(TERMS_ASKED_KEY, '1'); } catch { /* no storage: show it */ }
  askConsent();
  return true;
}

// Before the app sends an in-house member to a Whop payment page by a plain link (the lock screen's checkout, Come back
// on Starter, Start Starter), the terms window comes up first (terms gate audit, 2026-12-08). True when they may go on:
// own-keys accounts at once, in-house ones once they have agreed. Every payment that starts at the server (api()) is
// already covered by the billing_consent_required refusal.
// Once accepted (the account's stored billing_consent_at, as the tab reports it) it never asks again: no request, no window.
export const termsFirst = () => (billingMode() !== 'in_house' || tab?.consent === true ? Promise.resolve(true) : askConsent());

// /app#billing-terms, the link the member's AI sends before their first paid step (worker/billing-gate.js termsLink).
export const openTerms = () => askConsent({ fromLink: true });

// ---- Make ad (r2 billing, Christian 2026-12-06: one yes and one charge for the whole ad) ----
// How Make ad's yes pays for the ad, as worker/usage-billing.js admitRun decides it, read from the tab view (`t`):
// from the Rendr Dollars balance when it covers the ad; on the card now while their first ads are paid when started,
// or when the ad costs more than their limit; else on the tab, which is charged first when the ad takes it past the
// limit. Empty when the tab view isn't loaded.
export function makeAdPaysLine(rd, t = tab) {
  if (!t) return '';
  const price = rdText(rd);
  const balance = Math.max(0, Number(t.balance_rd) || 0);
  if (balance >= rd) return `${price} comes off your Rendr Dollars balance.`;
  const first = Number(t.upfront_ads_left) > 0;
  const big = chargeUsd(rd - balance) > Number(t.limit_usd);
  if ((first || big) && balance > 0) return 'Your balance pays part of it, and your card is charged the rest now.';
  if (first) return `Your first ads are paid when you start them, so your card is charged ${price} now.`;
  if (big) return `This ad costs more than your limit, so your card is charged ${price} now.`;
  if (Number(t.open_usd) + chargeUsd(rd) > Number(t.limit_usd)) return `${price} goes on your tab. Your tab is charged to your card first, because this takes it past your limit.`;
  return `${price} goes on your tab.`;
}

// The one confirm before Make ad's yes (web/plan.js makeAd): the whole ad's price, that every step runs from this one
// yes, how it is paid, and `note` (a redo costs extra). Resolves true on Make ad, false on Cancel or Escape. With no
// window on the page it resolves true: the button pressed already named the price.
let makeAdOpen = null;
export function confirmMakeAd(rd, note = '') {
  const modal = $('makead-modal');
  if (!modal) return Promise.resolve(true);
  if (makeAdOpen) return makeAdOpen;
  const price = rdText(rd);
  const ok = $('makead-ok'); const cancel = $('makead-cancel');
  const pays = makeAdPaysLine(rd);
  $('makead-title').textContent = `Make this ad for ${price}?`;
  $('makead-text').textContent = 'You say yes once, and every step runs without asking you again.';
  $('makead-pay').textContent = pays;
  $('makead-pay').hidden = !pays;
  $('makead-note').textContent = note;
  ok.textContent = `Make ad · ${price}`;
  modal.hidden = false;
  ok.focus();
  makeAdOpen = new Promise((resolve) => {
    const onKey = (e) => { if (e.key === 'Escape') done(false); };
    const done = (v) => { modal.hidden = true; ok.onclick = null; cancel.onclick = null; document.removeEventListener('keydown', onKey); makeAdOpen = null; resolve(v); };
    document.addEventListener('keydown', onKey);
    ok.onclick = () => done(true);
    cancel.onclick = () => done(false);
  });
  return makeAdOpen;
}

// A paid request refused because a charge didn't go through (r2 billing, Christian 2026-12-06: "every declined or
// failed charge shows in the app at once, with one button"): the pop-up says what happened, with one button. Pay with
// another card opens Whop's page for the card (the refusal's checkout_url, else POST /api/billing/tab/card), which
// comes back to #billing-card; Confirm with your bank opens the bank's step; Try again resolves true, and web/api.js
// sends the request once more. Close resolves false. Each charge's pop-up shows once (shownCharge).
const REFUSED = {
  card_declined: { title: "Your card didn't go through", go: 'Pay with another card' },
  card_action: { title: 'Your bank wants to confirm this payment', go: 'Confirm with your bank' },
  tab_unpaid: { title: "Your tab didn't go through", go: 'Pay with another card' },
  payment_pending: { title: 'Your payment is going through', go: 'Try again' },
};
const SHOWN_KEY = 'rendr-charge-alerts';
const shownList = () => { try { return JSON.parse(localStorage.getItem(SHOWN_KEY) || '[]'); } catch { return []; } };
const shownCharge = (id) => Boolean(id) && shownList().includes(id);
const markShown = (id) => { try { localStorage.setItem(SHOWN_KEY, JSON.stringify([...shownList().filter((x) => x !== id), id].slice(-20))); } catch { /* the pop-up may show again */ } };
let refusedOpen = null;
export function billingRefused(data) {
  const kind = REFUSED[data?.error];
  const modal = $('refused-modal');
  if (!kind || !modal) return Promise.resolve(false);
  if (refusedOpen) return refusedOpen;
  if (data.charge_id) markShown(data.charge_id);
  const go = $('refused-go'); const close = $('refused-close'); const text = $('refused-text');
  $('refused-title').textContent = kind.title;
  text.textContent = data.message || '';
  go.textContent = kind.go; go.disabled = false;
  modal.hidden = false;
  go.focus();
  refusedOpen = new Promise((resolve) => {
    const done = (v) => { modal.hidden = true; go.onclick = null; close.onclick = null; refusedOpen = null; resolve(v); };
    close.onclick = () => done(false);
    go.onclick = async () => {
      if (data.error === 'payment_pending') { done(true); return; }
      if (data.error === 'card_action' && data.redirect_url) { location.href = data.redirect_url; return; }
      if (data.error === 'card_declined' && data.checkout_url) { location.href = data.checkout_url; return; }
      go.disabled = true;
      try { location.href = (await api('POST', '/api/billing/tab/card')).url; } catch (e) { text.textContent = e.message; go.disabled = false; }
    };
  });
  return refusedOpen;
}

// A charge that failed with nobody's request waiting on it (the daily tab charge, or a payment that was going through):
// GET /api/billing/alert names it, and the same pop-up shows once for it. A tab's banner is drawn again behind it.
export function showBillingAlert(alert) {
  if (!alert?.charge_id || shownCharge(alert.charge_id) || refusedOpen) return false;
  const amount = money(alert.amount_usd);
  const isTab = alert.kind === 'tab';
  billingRefused({
    error: isTab ? 'tab_unpaid' : 'card_declined', charge_id: alert.charge_id,
    message: isTab ? `Your Rendr tab of ${amount} didn't go through. Making new things is paused and the files it paid for are locked until it is paid.` : `A charge of ${amount} didn't go through, so nothing was made. Use another card, then try again.`,
  });
  if (isTab) {
    try { sessionStorage.setItem(TAB_POPUP_KEY, '1'); } catch { /* the tab pop-up may show too */ }
    api('GET', '/api/billing/tab').then((v) => setUsageTab(v)).catch(() => {});
  }
  return true;
}

// The studio asks every 30 seconds while it is in view whether a charge just failed, for an in-house owner only; it
// stops for an account the Worker refuses (a team member, an account back on its own keys).
const ALERT_EVERY_MS = 30_000;
let alertTimer = null;
function watchCharges() {
  if (alertTimer || !tab) return;
  alertTimer = setInterval(async () => {
    if (!tab || document.hidden) return;
    try { const r = await api('GET', '/api/billing/alert'); if (r?.alert) showBillingAlert(r.alert); }
    catch (e) { if (e?.status === 403 || e?.status === 404) { clearInterval(alertTimer); alertTimer = null; } }
  }, ALERT_EVERY_MS);
}

// Settings' Rendr Dollars card (Christian, 2026-12-11): the balance, big, then only what needs saying. What the tab is against its
// limit is on the Usage tab ("What you can spend"), so it is not repeated here. The charges sit under "More".
function drawSettings() {
  const sec = $('settings-billing');
  if (!sec) return;
  sec.hidden = !tab;
  if ($('ub-more')) $('ub-more').hidden = !tab;
  if (!tab) return;
  if ($('ub-balance')) $('ub-balance').textContent = tab.balance_text || rdText(tab.credit_usd || 0);
  // One black button on the page: a tab that is past due makes Pay my tab the one, and Change plan a white pill.
  $('plan-change')?.classList.toggle('primary', tab.state !== 'past_due');
  // Plain words for a new member (Christian, 2026-12-05: "Your next 5 ads are charged before they run" read as if we
  // were about to make 5 ads): what the tab is, and that a new account's first full ads are paid up front.
  const parts = [];
  if (tab.upfront_ads_left === 1) parts.push("You're new, so your next full ad from the Plan tab is paid before it starts.");
  else if (tab.upfront_ads_left > 0) parts.push(`You're new, so your next ${tab.upfront_ads_left} full ads from the Plan tab are paid before they start.`);
  if (tab.state === 'past_due' && tab.locked_from) parts.push(`Files made since ${longDay(tab.locked_from)} are locked until your tab is paid.`);
  $('ub-line').textContent = parts.join(' ');
  $('ub-line').hidden = !parts.length;
  $('ub-actions').hidden = tab.state !== 'past_due';
  // Auto-refill (web/auto-refill-ui.js): drawn again with every change of the tab, in its own box.
  $('ub-refill')?.replaceChildren(...[autoRefillBlock(tab, { big: true, white: true })].filter(Boolean));
}

// The charge list, read when Settings opens on an in-house account.
export async function loadCharges() {
  if (!tab || !$('ub-charges')) return;
  let view;
  try { view = await api('GET', '/api/billing/tab'); } catch { return; }
  const wasLocked = tab?.state === 'past_due';
  setUsageTab(view);
  // Paid in another tab or by the automatic retry: the locked tiles are drawn again unlocked.
  if (wasLocked && view.state === 'ok') { location.reload(); return; }
  const STATUS = { paid: 'Paid', failed: "Didn't go through", charging: 'Going through', canceled: 'Canceled' };
  const KIND = { tab: 'Tab', upfront: 'Ad charged before it ran' };
  const rows = (view.charges || []).map((c) => {
    const li = document.createElement('li');
    const day = c.paid_at || c.failed_at;
    const what = document.createElement('span');
    what.textContent = `${KIND[c.kind] || c.kind} · ${money(c.total_usd ?? c.amount_usd)} · ${STATUS[c.status] || c.status}${day ? ` · ${longDay(day)}` : ''}`;
    li.append(what);
    if (c.status === 'paid') li.append(button('Receipt', 'link-btn', (b) => openReceipt(c.id, li, b)));
    return li;
  });
  $('ub-charges').replaceChildren(...rows);
  $('ub-empty').hidden = rows.length > 0;
}

async function openReceipt(id, li, btn) {
  btn.disabled = true;
  // The window opens inside the click, before the wait: a browser blocks one opened after a slow answer (like buyPack).
  const win = window.open('about:blank', '_blank');
  if (win) { try { win.opener = null; } catch { /* read-only in some engines */ } }
  try {
    const r = await api('GET', `/api/billing/receipt/${id}`);
    if (r.pdf_url) { if (win) win.location.href = r.pdf_url; else location.href = r.pdf_url; return; }
    win?.close();
    li.querySelector('.ub-lines')?.remove();
    const list = document.createElement('ul');
    list.className = 'ub-lines';
    // A click of several items comes with them under it (worker/usage-billing.js receiptView).
    const item = (l) => { const x = document.createElement('li'); x.textContent = `${l.label}: ${l.text}`; return x; };
    for (const l of r.lines) {
      const x = item(l);
      if (l.items?.length) { const sub = document.createElement('ul'); sub.className = 'ub-lines'; sub.append(...l.items.map(item)); x.append(sub); }
      list.append(x);
    }
    li.append(list);
  } catch (e) { win?.close(); toast(e.message, null, null, { error: true }); } finally { btn.disabled = false; }
}

// Whop's return from the card page adds the card it saved to the link (?setup_intent_id=...&payment_method_id=...,
// sandbox 2026-12-05). They go to Pay now, so the tab is charged on that card, and leave the address.
const RETURN_KEYS = ['setup_intent_id', 'payment_method_id', 'checkout_status', 'status', 'state_id'];
export function savedCard() {
  const q = new URLSearchParams(location.search);
  const card = {};
  for (const k of ['setup_intent_id', 'payment_method_id']) if (q.get(k)) card[k] = q.get(k);
  RETURN_KEYS.forEach((k) => q.delete(k));
  const rest = q.toString();
  history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
  return Object.keys(card).length ? card : null;
}

// #billing (back from a bank step, the emails' link) and #billing-card (back from saving another card).
export async function usageHash(h, openSettings) {
  if (h === 'billing-card') { await payTab(null, savedCard()); return; }
  // Back from a bank step: the charge is read again first (the live cron does it within a minute too).
  try { await api('GET', '/api/me?refresh=billing'); } catch {}
  openSettings(); // which reads the charges again
  $('settings-billing')?.scrollIntoView({ block: 'center' });
}

// The banner's buttons in Settings.
export function wireSettings() {
  $('ub-pay')?.addEventListener('click', (e) => payTab(e.currentTarget));
  $('ub-card')?.addEventListener('click', (e) => anotherCard(e.currentTarget));
}
