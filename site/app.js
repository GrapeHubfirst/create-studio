// App shell: login gate, tabs, the page header, the membership card, a customer's setup and Settings, and the wiring
// between grids and the composer.
import { getToken, getUser, logout } from './auth.js';
import { api } from './api.js';
import { Feed, ProjectList, toast } from './grid.js';
import { clipName } from './shared/dashboard.js';
import { SENT_TOAST, setAgentApps, setAgent, LISTENING, NOT_LISTENING, LISTENING_SHORT, NOT_LISTENING_SHORT, LISTENING_TIP, NOT_LISTENING_TIP, ASKING, ASKING_MANY, ASKING_SHORT, ASKING_TIP } from './shared/waiting.js';
import { flipAuto, followSwitch, FIT_STEPS } from './shared/auto-switch.js';
import { makeZip, uniqueNames, zipFileName, zipName } from './shared/zip.js';
import { LIMITS } from './shared/edit-spec.js';
import { PENDING_SWIPE_KEY, pendingSwipe } from './shared/swipe-files-spec.js';
import { Composer } from './composer.js';
import { CREDIT_USD, IMAGE_MODEL_KEYS, VIDEO_MODEL_KEYS } from './shared/models.js';
import { quoteOfDay, quoteAt } from './shared/quotes.js';
import { revealQuote } from './reveal.js';
import { Viewer } from './viewer.js';
import { setMarks } from './marks.js';
import { mountClean } from './clean.js';
import { EditTab } from './edit.js';
import { PlanTab } from './plan.js';
import { BrandsTab } from './brands.js';
import { Setup } from './setup.js';
import { UploaderTab } from './uploader.js';
import { HIDE_KEY, savedSince } from './shared/hide-brands.js';
import { Tour } from './tour.js';
import { Tutorials } from './tutorials.js';
import { Support } from './support.js';
import { renderAssistants, renderHiggsfield } from './assistants.js';

// Logged out: go to the login page and stop here, so nothing below calls the API without a session.
if (!(await getToken())) { location.replace('/login'); await new Promise(() => {}); }

const $ = (id) => document.getElementById(id);

// Money: tabular, and a negative balance reads −$43.05, never $-43.05.
const fmt = (n, d = 0) => Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (n) => `${n < 0 ? '−' : ''}$${fmt(n, 2)}`;

// ---- The membership card (avatar) ----
const card = $('account-menu');
// On a short window the card scrolls inside itself (it holds the balances and their notes, D-87), so it always
// opens at its top, whatever it was scrolled to when it was last closed.
const setCard = (open) => { card.hidden = !open; if (open) card.scrollTop = 0; $('avatar').setAttribute('aria-expanded', String(open)); };
$('avatar').addEventListener('click', (e) => { e.stopPropagation(); setCard(card.hidden); });
card.addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', () => setCard(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden) { setCard(false); $('avatar').focus(); } });
$('logout').addEventListener('click', async () => { await logout(); location.replace('/login'); });
$('open-admin').addEventListener('click', () => { setCard(false); setTab('admin'); });

// Hide brands: while it is on, api() sends the moment it was turned on and every page gets only what is shown
// (web/shared/hide-brands.js, worker/hide-brands.js). Turning it on or off reloads, so every tab redraws from the
// filtered answers. The moment is the server's clock (a Date header), so work made right after it is never early.
const hidingBrands = Boolean(savedSince());
async function setHideBrands(on) {
  let at = Date.now();
  if (on) { try { at = Date.parse((await fetch('/api/health', { cache: 'no-store' })).headers.get('date')) || at; } catch {} }
  try { if (on) localStorage.setItem(HIDE_KEY, new Date(at).toISOString()); else localStorage.removeItem(HIDE_KEY); localStorage.removeItem('cs_dash_hide'); } catch {}
  location.reload();
}
const hideLabel = hidingBrands ? 'Show brands' : 'Hide brands';
$('hide-brands').firstElementChild.textContent = hideLabel;
$('dash-hide').textContent = hideLabel;
for (const id of ['hide-brands', 'dash-hide']) $(id).addEventListener('click', () => setHideBrands(!hidingBrands));
// Turned on or off in another tab of this browser: this one redraws too, so no open tab keeps showing brands.
window.addEventListener('storage', (e) => { if (e.key === HIDE_KEY) location.reload(); });

let myEmail = '';
let hasBalance = false; // the owner and customers; an editor spends the owner's balance and never sees it
api('GET', '/api/me').then((me) => {
  myEmail = me.email;
  $('avatar').textContent = (me.email || '?')[0];
  $('who').textContent = (me.email || '').split('@')[0];
  $('who').title = me.email;
  viewer.email = me.email;
  setMarks({ viewed: me.last_viewed_task_id, downloaded: me.last_downloaded_task_id });
  getUser().then((u) => {
    const name = u?.user_metadata?.full_name || u?.user_metadata?.name;
    if (name) { $('who').textContent = name; $('avatar').textContent = name.trim()[0]; }
    if (u?.created_at) { $('member-year').textContent = String(new Date(u.created_at).getFullYear()).slice(-2); $('member-since').hidden = false; }
  }).catch(() => {});
  showAuto(me.auto_mode);
  if (me.role === 'owner') {
    for (const id of ['tab-dashboard', 'tab-brands', 'tab-swipe', 'tab-plan', 'tab-edit', 'tab-uploader', 'tab-admin', 'listen', 'auto', 'set-openai', 'open-admin', 'acct-openai-row']) $(id).hidden = false;
    hasBalance = true;
    refreshBalance(); setInterval(refreshBalance, 60000);
  } else if (me.role === 'customer') {
    customerAccount = me.account;
    for (const id of ['tab-dashboard', 'tab-brands', 'tab-swipe', 'tab-plan', 'tab-edit', 'tab-uploader', 'listen', 'auto', 'open-keys', 'open-settings', 'acct-openai-row', 'open-affiliate']) $(id).hidden = false;
    $('acct-openai-label').textContent = 'GPT images this month';
    hasBalance = true;
    showAccount();
    refreshBalance(); setInterval(refreshBalance, 60000);
    let skipped = false;
    try { skipped = sessionStorage.getItem('cs_setup_skip') === '1'; } catch {}
    if (me.account?.paid && !setupDone() && !skipped) setup.open();
    billingAddress();
  } else $('acct-kie').parentElement.hidden = true; // editors spend the owner's balance and don't see it
  // Hide brands, the filming switch (PRD create-studio-hide-brands): the owner and the partners and creators the
  // Worker lists get it, in the account card and on the Dashboard. A choice saved in this browser is dropped for
  // everyone else, so nobody has their work hidden by a switch they can't see.
  if (me.hide_brands) { $('hide-brands').hidden = false; $('dash-hide').hidden = false; }
  else if (hidingBrands) setHideBrands(false);
  planAccount = planAccountOf(me);
  planTab?.setAccount(planAccount); swipeTab?.setAccount(planAccount);
  revealActiveTab(); // the owner's and customers' extra tabs just appeared
  fitTopBar(); // and so did the status and the switch
  refreshListening(); // owner and customers: is their AI here right now
  tour.start();
}).catch(() => {});

// Coming back to this tab (say, after connecting the assistant in another app, or paying in Whop) reads the account
// again, for every customer: the lapsed banner, Settings, the setup wizard and the Plan tab's connection line all follow.
// The Auto mode switch is read again for the owner too (D-88): it may have been turned on or off in another window.
window.addEventListener('focus', async () => {
  if ($('auto').hidden) return; // an editor has no account to read again and no switch
  try {
    const me = await api('GET', '/api/me');
    followAuto(me.auto_mode);
    if (!customerAccount || !me.account) return;
    const before = customerAccount;
    // Back from a Whop checkout this page opened: Whop is read again now, not at the next webhook (pricing tiers §9.7).
    if (billingPending) me.account = (await api('GET', '/api/me?refresh=billing')).account || me.account;
    customerAccount = me.account; showAccount(); setup.refresh();
    afterBilling(before);
    // The Plan tab redraws its page on a new account, so it is told only when something it shows has changed.
    const next = planAccountOf(me);
    if (JSON.stringify(next) !== JSON.stringify(planAccount)) { planAccount = next; planTab?.setAccount(planAccount); swipeTab?.setAccount(planAccount); }
  } catch {}
});

// ---- Auto mode (D-83): one switch in the top bar for the whole app, kept on the person's account ----
// On, the person's yes to a plan is their yes for every step after it, in the Plan tab (which draws the total and
// the yes) and in their AI chat (D-85). The owner and customers have it; editors have no Plan tab and never see it.
let autoMode = false;   // what the switch shows
let serverAuto = false; // what the server last said, which is the same thing except while a click is being settled
const AUTO_ON = 'Auto mode is on. Every step after the plan is approved automatically, in the Plan tab and in your AI chat.';
const AUTO_OFF = 'Auto mode is off. Every step waits for your yes.';
function showAuto(on) {
  autoMode = on === true;
  serverAuto = autoMode;
  $('auto-mode').setAttribute('aria-checked', String(autoMode));
}
// The Plan tab draws the yes box by the switch, so it is told whenever the switch changes.
function syncPlanAuto() {
  if (planAccount && planAccount.auto !== autoMode) { planAccount = { ...planAccount, auto: autoMode }; planTab?.setAccount(planAccount); swipeTab?.setAccount(planAccount); }
}
// The server's word on the switch (D-88), from the read the page makes every 10 seconds (GET /api/agent) and from
// coming back to the window (GET /api/me). The switch on screen follows it, so no window shows off while the account
// says on: with Auto mode on, a yes to a plan is a yes to the whole run. Anything but true or false means it could not
// be read (or the person has no switch), and the switch stays as it is. While a click is being settled the switch is
// left alone and only the value is kept, for Cancel in the pop-up.
function followAuto(on) {
  if (typeof on === 'boolean') serverAuto = on;
  const next = followSwitch(autoMode, on, $('auto-mode').disabled);
  if (next == null) return;
  showAuto(next);
  syncPlanAuto();
}
// Turning it on asks first, every time: the pop-up says what Auto mode does and that it can make more mistakes, and
// the switch is saved as on only after "Turn on Auto mode" (D-84). Cancel or Escape leaves it off.
function askAuto() {
  $('auto-modal').hidden = false;
  $('auto-ok').focus();
  return new Promise((done) => {
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    const close = (yes) => {
      $('auto-modal').hidden = true; $('auto-ok').onclick = null; $('auto-cancel').onclick = null;
      document.removeEventListener('keydown', onKey);
      done(yes);
    };
    $('auto-ok').onclick = () => close(true);
    $('auto-cancel').onclick = () => close(false);
    document.addEventListener('keydown', onKey);
  });
}
$('auto-mode').addEventListener('click', async () => {
  // Auto mode is part of Pro: a Starter's click opens the upgrade instead of the pop-up (pricing tiers §9.7).
  if (customerAccount?.plan === 'starter' && !autoMode) { openOffer('upgrade'); return; }
  const b = $('auto-mode');
  const was = autoMode;
  b.disabled = true;
  try {
    // Cancel saves nothing, so the switch then shows what the server last said, which another window may have changed
    // while the pop-up was open (flipAuto's `latest`).
    showAuto(await flipAuto(was, { confirm: askAuto, save: async (on) => (await api('PUT', '/api/settings/auto-mode', { on })).auto_mode, latest: () => serverAuto }));
    if (autoMode !== was) toast(autoMode ? AUTO_ON : AUTO_OFF);
  } catch (e) { showAuto(was); toast(e.message); } finally { b.disabled = false; $('auto-mode').focus(); }
  syncPlanAuto();
});
// ---- Is their AI listening right now? (D-86) ----
// The status beside the switch, on every tab. It is read from the Worker every 10 seconds while the page is in view
// (GET /api/agent: their agent called Create Studio in the last 70 seconds, worker/presence.js), and it turns itself
// off on time between two reads, so it never says "listening" longer than the Worker would. The waiting boxes say
// their one line from the same answer (web/shared/waiting.js).
const LISTEN_EVERY_MS = 10 * 1000;
let listenOff = null;
// Questions their agent is waiting on (asks, from ask_user) take the place of the listening words until they answer.
function showListening({ listening = false, listening_ms: left = 0, seen = null, asks = null } = {}) {
  const on = Boolean(listening);
  const asking = Array.isArray(asks) && asks.length ? asks : null;
  setAgent({ listening: on, seen, asks: asking });
  const long = asking ? (asking.length > 1 ? ASKING_MANY : ASKING) : on ? LISTENING : NOT_LISTENING;
  $('listen').dataset.state = asking ? 'ask' : on ? 'on' : 'off';
  $('listen').setAttribute('aria-label', long);
  $('listen-long').textContent = long;
  $('listen-short').textContent = asking ? ASKING_SHORT : on ? LISTENING_SHORT : NOT_LISTENING_SHORT;
  $('listen-tip-title').textContent = long;
  $('listen-tip-text').textContent = asking ? ASKING_TIP : on ? LISTENING_TIP : NOT_LISTENING_TIP;
  clearTimeout(listenOff);
  if (on) listenOff = setTimeout(() => showListening({ listening: false, seen: true, asks: asking }), left + 500);
}
async function refreshListening() {
  if ($('listen').hidden || document.hidden) return;
  // The same read carries the Auto mode switch, so every open window follows the server (followAuto, D-88).
  try { const a = await api('GET', '/api/agent'); showListening(a); followAuto(a.auto_mode); } catch { /* the last answer stands until the next read */ }
}
setInterval(refreshListening, LISTEN_EVERY_MS);
document.addEventListener('visibilitychange', refreshListening);

// The right side of the top bar holds the status, the Auto mode switch and the account icon (D-87: the balances live
// on the membership card). It must never run under the tab pill. The owner's bar is the tightest (eleven tabs), so where
// the status's full words do not fit beside the pill they give way, in the order of FIT_STEPS: to its short words,
// then to its dot alone (the words stay in its tip). On a window too narrow even for that (never at 1280 or 1440) the
// tab pill scrolls, as it does on a phone. The words "Auto mode" never leave the switch (D-84). Someone with no switch
// (an editor) is never touched by this.
function fitTopBar() {
  const bar = document.querySelector('.topbar');
  bar.classList.remove(...FIT_STEPS);
  if ($('auto').hidden) return;
  for (const step of FIT_STEPS) {
    if ($('listen').getBoundingClientRect().left >= document.querySelector('.tabs').getBoundingClientRect().right + 8) return;
    bar.classList.add(step);
  }
  revealActiveTab(); // the pill scrolls now, so the open tab is brought into view
}
window.addEventListener('resize', fitTopBar);
document.fonts?.ready.then(fitTopBar);

// ---- A customer's account: subscription, their own keys, connecting their AI assistant ----
let customerAccount = null;
const PAID_TEXT = { active: 'Active', trialing: 'Trial' };
// Ready means the KIE key, plus the assistant where this copy has the connector (claude_connected is null where it is off).
// The OpenAI and ElevenLabs keys are optional: GPT images run through KIE without an OpenAI key.
const setupDone = () => {
  const a = customerAccount;
  return Boolean(a && a.kie_key_last4 && a.claude_connected !== false);
};
const setup = new Setup($('setup'), {
  getAccount: () => customerAccount,
  setAccount: (a) => { customerAccount = { ...customerAccount, ...a }; showAccount(); refreshBalance(); },
  onFinish: () => { setTab('image'); composer.editor.focus(); },
  onClose: () => tour.poll(),
});
// The tutorial waits for the setup wizard, and for any modal or the viewer, so it never opens on top of them. A tab's
// tutorial video (web/tutorials.js) opens first, and closing it lets the text walkthrough start.
const tutorials = new Tutorials({ onClose: () => tour.poll() });
const tour = new Tour({
  currentTab: () => tab,
  canStart: () => !setup.isOpen && !document.querySelector('.modal-backdrop:not([hidden]), .viewer:not([hidden])'),
  videos: tutorials,
});
$('ph-tutorial').addEventListener('click', () => tutorials.open(tab));
$('open-videos').addEventListener('click', () => { setCard(false); tutorials.list(); });
// Help in the bottom-left corner (web/support.js): tutorial videos, a bug report, an idea or a question.
new Support({ tutorials, tab: () => tab });
$('open-tutorial').addEventListener('click', async () => {
  setCard(false);
  if (!Tour.has(tab)) setTab('image');
  try { await tour.replay(); } catch (e) { toast(e.message); }
});
// ---- Plans, the offer and packs (PRD create-studio-pricing-tiers §9.7) ----
// A customer's plan shows on the membership card and in Settings. A Starter gets an Upgrade row, a Pro tag on the Auto
// switch, the ads meter in Video Editing, and the offer: when out of ads (a 402 from Make ads, opening Video Editing,
// or the agent's link to /app#offer) it shows Pro on their interval and, behind a link, the two packs; #upgrade shows
// Pro alone. Each button asks the Worker for its Whop link and opens it in a new tab; coming back reads Whop again.
let billingPending = false;
const planWords = (a) => (!a?.plan ? '' : `${a.plan === 'starter' ? 'Starter' : 'Pro'}${a.billing?.interval ? ` (${a.billing.interval === 'year' ? 'yearly' : 'monthly'})` : ''}`);
function showPlan() {
  const a = customerAccount;
  const starter = a?.plan === 'starter';
  $('acct-plan').hidden = !a?.plan;
  $('acct-plan').textContent = a?.plan === 'starter' ? 'Starter' : a?.plan ? 'Pro' : '';
  $('acct-upgrade').hidden = !(starter && a.paid);
  $('auto-mode').toggleAttribute('data-pro', starter); // the Pro tag (theme.css), drawn so the switch's words stay "Auto mode"
  editTab?.showAds();
}
// What the offer shows. 'offer': out of ads (or asking for more than are left); 'upgrade': Pro alone.
function offerContent(a, mode) {
  const ads = a.billing?.ads;
  const usedUp = Boolean(ads) && ads.used >= ads.limit;
  const yearly = a.billing?.interval === 'year';
  const title = mode === 'upgrade' ? 'Upgrade to Pro' : usedUp ? `You've used your ${ads.limit} ads this month.` : 'That is more ads than you have left this month.';
  if (yearly) return { title, item: 'pro_year_offer', line: 'Upgrade to Pro for <b>$66</b>', then: 'Covers your first Pro year, then $474.50 a year. Unlimited ads and Auto mode.' };
  if (usedUp && mode !== 'upgrade') return { title, item: 'pro_month_offer', line: 'Upgrade to Pro for <b>$39.95</b> your first month', then: 'Then $49.95 a month. Unlimited ads and Auto mode.' };
  return { title, item: 'pro_month', line: 'Upgrade to Pro for <b>$49.95</b> a month', then: 'Unlimited ads and Auto mode.' };
}
function openOffer(mode = 'offer') {
  const a = customerAccount;
  if (!a || a.plan !== 'starter' || !a.paid) return;
  const c = offerContent(a, mode);
  $('of-title').textContent = c.title;
  $('of-line').innerHTML = c.line;
  $('of-then').textContent = c.then;
  $('of-go').dataset.buy = c.item;
  const packs = mode !== 'upgrade';
  $('of-alt').hidden = !packs; $('of-note').hidden = !packs;
  $('of-alt').setAttribute('aria-expanded', 'false'); $('of-packs').hidden = true;
  $('offer-modal').hidden = false;
  $('of-go').focus();
}
const closeOffer = () => { $('offer-modal').hidden = true; };
$('of-close').addEventListener('click', closeOffer);
$('offer-modal').addEventListener('click', (e) => { if (e.target === $('offer-modal')) closeOffer(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('offer-modal').hidden) closeOffer(); });
$('of-alt').addEventListener('click', () => {
  const open = $('of-alt').getAttribute('aria-expanded') !== 'true';
  $('of-alt').setAttribute('aria-expanded', String(open));
  $('of-packs').hidden = !open;
});
$('acct-upgrade').addEventListener('click', () => { setCard(false); openOffer('upgrade'); });
// The tab is opened at the click (a pop-up blocker allows that), then sent to the link the Worker hands back.
async function buy(item) {
  const tab = window.open('', '_blank');
  try {
    const { url } = await api('POST', '/api/billing/checkout', { item });
    billingPending = true;
    if (tab) tab.location.href = url; else location.href = url;
  } catch (e) { tab?.close(); toast(e.message); }
}
for (const b of document.querySelectorAll('#offer-modal [data-buy]')) b.addEventListener('click', () => buy(b.dataset.buy));
// After Whop was read again: a new plan or new pack ads close the offer and say so.
function afterBilling(before) {
  const a = customerAccount;
  if (!before || !a) return;
  const upgraded = before.plan === 'starter' && a.plan === 'pro';
  const added = (a.billing?.ads?.packs_left || 0) > (before.billing?.ads?.packs_left || 0);
  if (upgraded || added) { billingPending = false; closeOffer(); toast(upgraded ? 'You are on Pro now: unlimited ads and Auto mode.' : 'Your extra ads are added.'); }
}
// /app#offer and #upgrade (the agent's links) open the offer; #upgraded and #ads-added (Whop's return) read Whop again.
async function billingAddress() {
  const h = location.hash.slice(1);
  if (!['offer', 'upgrade', 'upgraded', 'ads-added'].includes(h)) return;
  history.replaceState(null, '', `#${tab}`);
  if (h === 'offer' || h === 'upgrade') { openOffer(h); return; }
  try {
    const me = await api('GET', '/api/me?refresh=billing');
    if (!me.account) return;
    customerAccount = me.account; showAccount();
    // Says only what the account shows now; otherwise the next return to this tab reads Whop again.
    const done = h === 'upgraded' ? me.account.plan === 'pro' : (me.account.billing?.ads?.packs_left || 0) > 0;
    billingPending = !done;
    toast(done ? (h === 'upgraded' ? 'You are on Pro now: unlimited ads and Auto mode.' : 'Your extra ads are added.') : 'Whop is still confirming your payment. It shows here in a minute.');
  } catch {}
}
window.addEventListener('hashchange', () => { if (customerAccount) billingAddress(); });

let assistantsDrawn = false;
function showAccount() {
  const a = customerAccount;
  if (!a) return;
  // Whop's page is for the card and receipts; cancelling goes through Cancel plan below (worker/retention.js).
  const manage = a.manage_url ? ` <a href="${a.manage_url}" target="_blank" rel="noopener">Payment method and invoices</a>.` : '';
  const longDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const paused = a.paused_until && Date.parse(a.paused_until) > Date.now();
  const renews = paused ? ` Paused until ${longDay(a.paused_until)}: nothing is charged and nothing can be made until then.` : a.current_period_end ? ` ${a.cancel_at_period_end ? 'Ends' : 'Renews'} ${longDay(a.current_period_end)}.` : '';
  $('sub-line').innerHTML = `Subscription: ${paused ? 'Paused' : PAID_TEXT[a.status] || 'Not active'}${planWords(a) ? `, ${planWords(a)}` : ''}.${renews}${manage}`;
  const starter = a.billing?.starter_offer || null;
  $('sub-resume').hidden = !paused;
  $('sub-starter').hidden = !starter;
  if (starter) $('sub-starter').href = starter;
  $('sub-cancel').hidden = !(a.manage_url && ['active', 'trialing'].includes(a.status) && !a.cancel_at_period_end);
  $('sub-actions').hidden = $('sub-resume').hidden && $('sub-starter').hidden && $('sub-cancel').hidden;
  showPlan();
  $('kie-last4').textContent = a.kie_key_last4 ? `saved, ends in ${a.kie_key_last4}` : 'not saved yet';
  $('openai-last4').textContent = a.openai_key_last4 ? `saved, ends in ${a.openai_key_last4}` : 'not saved yet';
  $('elevenlabs-last4').textContent = a.elevenlabs_key_last4 ? `saved, ends in ${a.elevenlabs_key_last4}` : 'not saved yet';
  composer.setHasOpenAI(Boolean(a.openai_key_last4));
  for (const b of document.querySelectorAll('[data-remove]')) b.hidden = !a[`${b.dataset.remove}_key_last4`];
  $('sub-banner').hidden = a.paid;
  // Whop keeps a browser signed in to one account, so a customer who paid with another email lands on the account
  // without the plan. The banner names the email they are logged in as and offers the switch sign-in.
  const who = document.createElement('span'); who.textContent = myEmail;
  const other = ` You're logged in as ${who.innerHTML || 'this account'}. Paid with a different email? <a href="/auth/whop/start?switch=1">Log in with that email</a>.`;
  if (!a.paid) $('sub-banner').innerHTML = `Your Create Studio subscription isn't active, so you can view and download your work but not make anything new.${manage}${other}`;
  const video = window.CS_CONFIG?.keysVideoUrl;
  if (video) { $('keys-video').href = video; $('keys-video').hidden = false; }
  $('settings-connect').hidden = a.claude_connected == null;
  $('settings-higgsfield').hidden = a.claude_connected == null;
  $('keys-higgsfield').hidden = a.claude_connected == null;
  $('claude-state').textContent = a.claude_connected ? 'Connected' : 'Not connected yet';
  if (!assistantsDrawn) { renderAssistants($('settings-asst')); renderHiggsfield($('settings-higgs')); assistantsDrawn = true; }
  // A waiting box can open this person's own chat app, when they have no chat yet (web/shared/waiting.js).
  setAgentApps(a.agent_apps);
  // A customer who skipped setup gets back to it from their membership card.
  $('acct-setup').hidden = setupDone();
}
function openSettings() { setCard(false); showAccount(); $('settings-modal').hidden = false; }
$('open-settings').addEventListener('click', openSettings);
const closeSettings = () => { $('settings-modal').hidden = true; };
for (const id of ['settings-close', 'settings-x']) $(id).addEventListener('click', closeSettings);
$('settings-modal').addEventListener('click', (e) => { if (e.target === $('settings-modal')) closeSettings(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !$('replace-modal').hidden) return;
  if (!$('keys-modal').hidden) closeKeys();
  else if (!$('settings-modal').hidden) closeSettings();
});
$('settings-form').addEventListener('submit', (e) => e.preventDefault());

// ---- Cancelling, with save offers (worker/retention.js) ----
// One step at a time: the intro ("Are you sure?", with Pause), then each offer, the last one leading with "Are you
// sure?". Stay (left, big) keeps the plan or takes the offer; leave (small) goes to the next offer, and on the last
// one (or the confirm, when no offers are left this year) cancels at the end of the period paid for.
let cx = null;
const cxBusy = (on) => { for (const id of ['cx-stay', 'cx-pause', 'cx-leave']) $(id).disabled = on; };
function drawCancel() {
  const { flow, at } = cx;
  const step = at < 0 ? flow.intro : flow.steps[at] || flow.confirm;
  $('cx-title').textContent = step.title;
  $('cx-line').textContent = step.line;
  $('cx-stay').textContent = step.yes;
  $('cx-leave').textContent = step.no;
  const pause = at < 0 && flow.can_pause;
  $('cx-pause').hidden = !pause;
  $('cx-pause-line').hidden = !pause;
  $('cx-pause-line').textContent = pause ? flow.pause_line : '';
  $('cx-msg').textContent = '';
  cxBusy(false);
  $('cx-stay').focus();
}
async function openCancel() {
  $('settings-modal').hidden = true;
  try { cx = { flow: await api('GET', '/api/billing/cancel'), at: -1 }; } catch (e) { toast(e.message); return; }
  $('cancel-modal').hidden = false;
  drawCancel();
}
const closeCancel = () => { $('cancel-modal').hidden = true; cx = null; };
async function afterPlanChange(message) {
  closeCancel();
  toast(message);
  try { const me = await api('GET', '/api/me?refresh=billing'); if (me.account) { customerAccount = me.account; showAccount(); } } catch {}
}
async function cancelPost(body) {
  cxBusy(true);
  try { const r = await api('POST', '/api/billing/cancel', body); await afterPlanChange(r.message); } catch (e) { $('cx-msg').textContent = e.message; cxBusy(false); }
}
$('sub-cancel').addEventListener('click', openCancel);
$('cx-stay').addEventListener('click', () => {
  const step = cx && cx.at >= 0 ? cx.flow.steps[cx.at] : null;
  if (step) cancelPost({ action: 'accept', offer: step.kind });
  else { closeCancel(); toast('Your plan stays as it is.'); }
});
$('cx-pause').addEventListener('click', () => cancelPost({ action: 'pause' }));
$('cx-leave').addEventListener('click', () => {
  if (!cx) return;
  if (cx.at >= 0 && cx.at >= cx.flow.steps.length - 1) cancelPost({ action: 'cancel' });
  else { cx.at += 1; drawCancel(); }
});
$('cancel-modal').addEventListener('click', (e) => { if (e.target === $('cancel-modal') && !$('cx-stay').disabled) closeCancel(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('cancel-modal').hidden && !$('cx-stay').disabled) closeCancel(); });
$('sub-resume').addEventListener('click', async () => {
  $('sub-resume').disabled = true;
  try { const r = await api('POST', '/api/billing/resume'); $('settings-modal').hidden = true; await afterPlanChange(r.message); } catch (e) { toast(e.message); }
  $('sub-resume').disabled = false;
});

// ---- A customer's API keys: paste to add or replace, Remove to forget one. Only the last 4 characters are ever shown. ----
function openKeys() { setCard(false); showAccount(); keysMsg(''); $('keys-modal').hidden = false; }
const keysMsg = (text, ok = true) => { $('keys-msg').classList.toggle('ok', ok); $('keys-msg').textContent = text; };
$('open-keys').addEventListener('click', openKeys);
// The Audio tab's voice menu (ElevenLabs) and the greyed Fidelity control (OpenAI) send a customer here, at that key's box.
document.addEventListener('cs:open-keys', (e) => {
  if (!customerAccount) return;
  openKeys();
  const box = e.detail?.focus && $(`${e.detail.focus}-key`);
  if (box) { box.scrollIntoView({ block: 'center' }); box.focus(); }
});
// The X at the top closes it as Close does, and so do Escape and a click outside (Christian, 2026-11-17: the only way out
// was scrolling down to Close).
const closeKeys = () => { $('keys-modal').hidden = true; };
for (const id of ['keys-close', 'keys-x']) $(id).addEventListener('click', closeKeys);
$('keys-modal').addEventListener('click', (e) => { if (e.target === $('keys-modal')) closeKeys(); });
// The Plan tab's connection line opens Settings at connecting the AI agent, and the Higgsfield links open it at
// Higgsfield's steps.
document.addEventListener('cs:open-settings', (e) => {
  if (!customerAccount) return;
  openSettings();
  $(e.detail?.section === 'higgsfield' ? 'settings-higgsfield' : 'settings-connect').scrollIntoView({ block: e.detail?.section === 'higgsfield' ? 'start' : 'center' });
});
$('keys-higgs-how').addEventListener('click', () => {
  $('keys-modal').hidden = true;
  document.dispatchEvent(new CustomEvent('cs:open-settings', { detail: { section: 'higgsfield' } }));
});
const keysChanged = (view) => { customerAccount = { ...customerAccount, ...view }; composer.voices = null; showAccount(); refreshBalance(); planAccount = planAccountOf({ role: 'customer', account: customerAccount }); if (planTab) { planTab.voices = null; planTab.setAccount(planAccount); } };
const KEY_NAMES = { kie: 'KIE', openai: 'OpenAI', elevenlabs: 'ElevenLabs' };
// A key pasted where one is already saved replaces it, so a pop-up says so first and nothing is sent until Replace.
function confirmReplace(providers) {
  const list = providers.map((p) => `${KEY_NAMES[p]} key (ends in ${customerAccount[`${p}_key_last4`]})`);
  const many = providers.length > 1;
  $('replace-title').textContent = many ? 'Replace your keys?' : `Replace your ${KEY_NAMES[providers[0]]} key?`;
  $('replace-text').textContent = `This will replace your current ${list.join(' and your ')}. The old ${many ? 'keys stop' : 'key stops'} being used in Create Studio.`;
  $('replace-modal').hidden = false;
  $('replace-ok').focus();
  return new Promise((done) => {
    const close = (yes) => { $('replace-modal').hidden = true; $('replace-ok').onclick = null; $('replace-cancel').onclick = null; done(yes); };
    $('replace-ok').onclick = () => close(true);
    $('replace-cancel').onclick = () => close(false);
  });
}
$('keys-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pasted = Object.fromEntries(Object.keys(KEY_NAMES).map((p) => [p, $(`${p}-key`).value.trim()]));
  const replacing = Object.keys(KEY_NAMES).filter((p) => pasted[p] && customerAccount?.[`${p}_key_last4`]);
  if (replacing.length && !(await confirmReplace(replacing))) { keysMsg('Nothing was changed.'); return; }
  keysMsg('Checking…');
  try {
    keysChanged(await api('PUT', '/api/account/keys', pasted));
    $('kie-key').value = ''; $('openai-key').value = ''; $('elevenlabs-key').value = '';
    keysMsg(replacing.length ? 'Replaced.' : 'Saved.');
  } catch (err) { keysMsg(err.message, false); }
});
// Remove asks once more on the same button, so a stray click never takes a key away.
for (const b of document.querySelectorAll('[data-remove]')) {
  b.addEventListener('click', async () => {
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Click again to remove'; setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Remove'; }, 4000); return; }
    b.dataset.armed = ''; b.textContent = 'Remove';
    const name = KEY_NAMES[b.dataset.remove];
    try {
      keysChanged(await api('DELETE', `/api/account/keys/${b.dataset.remove}`));
      keysMsg(`${name} key removed. Paste a new one any time to add it back.`);
    } catch (err) { keysMsg(err.message, false); }
  });
}
// A customer who skipped setup gets back to it from Finish setup on their membership card.
$('acct-setup').addEventListener('click', () => { setCard(false); if (customerAccount && !setupDone()) setup.open(); });

// ---- The balances (D-87): on the membership card only, at every width ----
// They sat in the top bar with a hover pop-up until 2026-11-14; the bar now keeps its right side for the status and
// the Auto mode switch. The card shows each balance with, under it, everything the pop-up said. The bar's number went
// red when KIE fell under 126 credits (one ten-second video) or the owner's OpenAI balance under $0.50, and a customer
// with no key read "Finish setup" there. So that none of that goes unseen with the card closed, the account icon
// carries a small dot, with the reason as its tooltip, and the number on the card is red as it was in the bar.
const LOW_KIE = 126;
const LOW_OPENAI = 0.5;
const note = (id, text) => { $(id).textContent = text; $(id).hidden = !text; };
function flagAccount(reasons) {
  const why = reasons.filter(Boolean).join(' ');
  $('avatar').classList.toggle('warn', Boolean(why));
  $('avatar').title = why;
  $('avatar').setAttribute('aria-label', why ? `Account. ${why}` : 'Account');
}
// A balance this page has read as empty or below zero would stop an Auto mode run on its first step with nobody
// there. The Plan tab's yes box says so before the yes, like a missing key (D-88). Nothing new is read for it: this
// is the balance the card already shows. A balance that could not be read is not called empty.
let knownEmpty = { kie_empty: false, openai_empty: false };
function setKnownEmpty(next) {
  if (next.kie_empty === knownEmpty.kie_empty && next.openai_empty === knownEmpty.openai_empty) return;
  knownEmpty = next;
  if (planAccount) { planAccount = { ...planAccount, ...knownEmpty }; planTab?.setAccount(planAccount); swipeTab?.setAccount(planAccount); }
}
async function refreshBalance() {
  if (!hasBalance) return;
  if (customerAccount) {
    try {
      const b = await api('GET', '/api/balance');
      const none = b.credits == null;
      // The key is saved but KIE didn't give a balance: say that, never "Finish setup".
      const down = none && b.kie_key_saved;
      const low = !none && b.credits < LOW_KIE;
      $('acct-kie').textContent = down ? 'Unavailable' : none ? 'No key saved' : `${fmt(Math.floor(b.credits))} credits`;
      $('acct-kie').classList.toggle('neg', low);
      note('acct-kie-note', down ? 'Your KIE key is saved, but KIE did not send your balance just now. This checks again every minute. If it stays, look at your key and credits on kie.ai.'
        : none ? 'One step left. Add your KIE key and everything works. About 5 minutes.'
        : `${fmt(b.credits, 2)} KIE credits left, about ${usd(b.credits_usd)} on your KIE account.`);
      $('acct-openai').textContent = usd(b.openai_month_usd || 0);
      note('acct-openai-note', "On your own OpenAI account, which doesn't share its balance with apps.");
      flagAccount([down ? 'KIE balance unavailable.' : none ? 'Finish setup: add your KIE key.' : low ? 'Your KIE balance is low.' : '']);
      // A customer's OpenAI balance is never known here, so nothing is said about it.
      setKnownEmpty({ kie_empty: !none && b.credits <= 0, openai_empty: false });
    } catch { $('acct-kie').textContent = '—'; }
    return;
  }
  try {
    const { credits, openai } = await api('GET', '/api/balance');
    const oa = openai?.usd_left ?? 0;
    $('acct-kie').textContent = `${fmt(Math.floor(credits))} credits`;
    $('acct-kie').classList.toggle('neg', credits < LOW_KIE);
    note('acct-kie-note', `${fmt(credits, 2)} KIE credits left, about ${usd(credits * CREDIT_USD)}. Nano Banana and video: about ${fmt(Math.floor(credits / 4))} Nano Banana 2.1 images at 1K, or ${fmt(Math.floor(credits / 126))} ten-second videos.${credits < 500 ? ' Running low: top up at kie.ai.' : ''}`);
    $('acct-openai').textContent = usd(oa);
    $('acct-openai').classList.toggle('neg', oa < LOW_OPENAI);
    const highImages = oa > 0 ? `About ${fmt(Math.floor(oa / 0.17))} High images at 2K.` : 'Top up at platform.openai.com to make GPT images.';
    note('acct-openai-note', `GPT images. ${highImages} Counted from the ${usd(openai?.set_usd ?? 0)} you set, minus ${usd(openai?.spent ?? 0)} spent since.${oa > 0 && oa < 2 ? ' Running low: top up at platform.openai.com.' : ''} Both balances update every minute.`);
    flagAccount([credits < LOW_KIE ? 'Your KIE balance is low.' : '', oa < LOW_OPENAI ? 'Your OpenAI balance is low.' : '']);
    // The OpenAI balance is the app's own count, known only once the owner has set it.
    setKnownEmpty({ kie_empty: credits <= 0, openai_empty: Date.parse(openai?.set_at) > 0 && oa <= 0 });
  } catch { $('acct-kie').textContent = '—'; }
}
$('set-openai').addEventListener('click', () => { setCard(false); $('openai-modal').hidden = false; $('openai-msg').textContent = ''; $('openai-usd').focus(); });
$('openai-cancel').addEventListener('click', () => { $('openai-modal').hidden = true; });
// ---- Affiliate: a customer's own link and what Whop says they earned (PRD create-studio-affiliates) ----
const offerText = (o) => `${fmt(o.percent, o.percent % 1 ? 1 : 0)}% off${o.months ? ` their first ${o.months} month${o.months === 1 ? '' : 's'}` : ''}`;
async function copyText(btn, text) {
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1200); } catch {}
}
$('open-affiliate').addEventListener('click', async () => {
  setCard(false);
  $('affiliate-modal').hidden = false;
  $('affiliate-msg').textContent = '';
  try {
    const a = await api('GET', '/api/affiliate');
    $('affiliate-link').value = a.link;
    $('affiliate-rate').textContent = `${a.offer ? `Anyone who signs up through your link gets ${offerText(a.offer)}. ` : ''}You earn ${fmt(a.rate_percent, a.rate_percent % 1 ? 1 : 0)}% of every payment they make. Whop pays it into your Whop account 30 days after each payment.`;
    $('affiliate-paying').textContent = fmt(a.paying);
    $('affiliate-earned').textContent = usd(a.earned_usd);
  } catch (err) { $('affiliate-rate').textContent = ''; $('affiliate-msg').textContent = err.message; }
});
$('affiliate-copy').addEventListener('click', (e) => { if ($('affiliate-link').value) copyText(e.target, $('affiliate-link').value); });
$('affiliate-close').addEventListener('click', () => { $('affiliate-modal').hidden = true; });

$('openai-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('PUT', '/api/settings/openai-balance', { usd: Number($('openai-usd').value) }); $('openai-modal').hidden = true; refreshBalance(); }
  catch (err) { $('openai-msg').textContent = err.message; }
});

// ---- The page header: the title, a plain line, and the quote of the day ----
const HEAD = {
  image: ['Image', `${IMAGE_MODEL_KEYS.length} image models · newest first`],
  video: ['Video', `${VIDEO_MODEL_KEYS.length} video models · newest first`],
  audio: ['Audio', 'Songs and voiceovers · newest first'],
  library: ['Library', 'Everything you have made, Dashboard batches included'],
  clean: ['Clean', 'Strips hidden AI tags from any file. Nothing leaves this computer.'],
  dashboard: ['Dashboard', 'Batches your AI makes, one project per batch'],
  brands: ['Brands', 'Everything about each brand, set up once for every plan'],
  swipe: ['Swipe', 'Remake any winning ad for your brand, beat for beat'],
  plan: ['Plan', 'Turn a script into a voice, characters, start frames and clips'],
  edit: ['Video Editing', 'Finished ads made from your clips'],
  uploader: ['Ad Uploader', 'Set your ads up in Meta as drafts through your AI agent'],
  admin: ['Admin', 'People, monthly limits and invites'],
};
revealQuote($('ph-quote'), quoteOfDay());
function setHead(t) {
  const [title, meta] = HEAD[t] || HEAD.image;
  $('ph-title').textContent = title;
  $('ph-meta').textContent = meta;
  $('ph-note').hidden = !['image', 'video', 'audio', 'library'].includes(t);
  $('ph-note-skills').hidden = !['image', 'video'].includes(t);
  $('ph-tutorial').hidden = !tutorials.has(t);
}

// The composer floats over the page, so the page keeps room for it below the last row of tiles.
new ResizeObserver(([e]) => {
  const h = e.target.hidden ? 0 : Math.round(e.target.getBoundingClientRect().height);
  document.documentElement.style.setProperty('--composer-h', `${h}px`);
}).observe($('composer'));

// Feeds, and the full-screen viewer they open
const viewer = new Viewer({ onRecreate: (tile) => recreate(tile) });
const openViewer = (tile, list) => viewer.open(tile, list);
const createFeed = new Feed($('create-grid'), $('create-sentinel'), {
  onRecreate: (tile) => recreate(tile),
  onEmptyChange: (empty) => showHero(empty),
  onOpen: openViewer,
});
const libraryFeed = new Feed($('library-grid'), $('library-sentinel'), { onRecreate: (tile) => recreate(tile), onOpen: openViewer });
const composer = new Composer($('composer'), $('file-input'), {
  onCreated: (tiles) => { createFeed.prepend(tiles); showHero(false); setTimeout(refreshBalance, 90000); },
});

// An empty Image or Video tab: a line from the quote bank over what the tab does.
const heroQuote = quoteAt(Math.floor(Math.random() * 1000));
function showHero(empty) {
  const was = !$('hero').hidden;
  $('hero').hidden = !empty;
  if (empty && !was) revealQuote($('hero-title'), heroQuote);
}

// Zoom slider: five row heights that scale with the screen and grow evenly, remembered in this browser.
const ROW_HEIGHTS_VH = [22, 30, 40, 52, 66];
function applyZoom(level) {
  const vh = ROW_HEIGHTS_VH[level - 1] || 40;
  for (const g of [$('create-grid'), $('library-grid'), $('dash-grid'), $('admin-lib-grid')]) g.style.setProperty('--row-h', `max(140px, ${vh}vh)`);
}
let zoomLevel = 3;
try { zoomLevel = Math.min(5, Math.max(1, Number(localStorage.getItem('cs_zoom')) || 3)); } catch {}
$('zoom-range').value = String(zoomLevel);
applyZoom(zoomLevel);
$('zoom-range').addEventListener('input', (e) => {
  applyZoom(Number(e.target.value));
  try { localStorage.setItem('cs_zoom', e.target.value); } catch {}
});

// Clear all (Image, Video and Audio): hides every finished clip on this tab, the trash icon's hide for all of them at once,
// with Undo for a few seconds. Clips still being made stay.
$('clear-all').addEventListener('click', async () => {
  const btn = $('clear-all');
  const kind = tab;
  if (!['image', 'video', 'audio'].includes(kind)) return;
  btn.disabled = true;
  let ids;
  try { ({ ids } = await api('POST', '/api/tasks/clear', { kind })); } catch (e) { toast(e.message); return; } finally { btn.disabled = false; }
  if (!ids.length) { toast('Nothing to clear.'); return; }
  const reload = () => { if (tab === kind) return createFeed.load({ kind, order: 'new', source: 'app' }); };
  await reload();
  const noun = kind === 'audio' ? 'audio' : kind === 'video' ? (ids.length === 1 ? 'video' : 'videos') : (ids.length === 1 ? 'image' : 'images');
  toast(`Cleared ${ids.length} ${noun}`, 'Undo', async () => {
    await api('POST', '/api/tasks/unhide-many', { ids });
    await reload();
  });
});

// On a phone the tabs scroll sideways: keep the active one in the middle of the row.
function revealActiveTab() {
  const t = document.querySelector('.tab.active');
  const nav = t?.parentElement;
  if (!t || nav.scrollWidth <= nav.clientWidth) return;
  nav.scrollLeft += (t.getBoundingClientRect().left - nav.getBoundingClientRect().left) - (nav.clientWidth - t.offsetWidth) / 2;
}

let tab = null;
let cleanMounted = false;
let planTab = null;
let swipeTab = null; // the Swipe tab: the Plan tab's class with swipe: true
let brandsTab = null;
let planAccount = null;
// What the Plan tab needs to know about the person: whether their AI agent is connected (null for the team) and which
// optional keys they have. The team bills the owner's keys, so both count as there.
const planAccountOf = (me) => ({
  ...(me.role === 'customer'
    ? { role: 'customer', claude_connected: me.account?.claude_connected ?? null, eleven: Boolean(me.account?.elevenlabs_key_last4), openai: Boolean(me.account?.openai_key_last4) }
    : { role: me.role, claude_connected: null, eleven: true, openai: true }),
  auto: autoMode, // the top bar's Auto mode switch
  ...knownEmpty,  // a balance the page already read as empty, for the yes box (refreshBalance)
});
let editTab = null;
let uploaderTab = null;
let libKind = 'all';
let libOrder = 'new';

function setTab(next, { push = true } = {}) {
  if (tab === next && next !== 'dashboard' && next !== 'edit' && next !== 'plan' && next !== 'swipe' && next !== 'brands') return;
  tab = next;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  revealActiveTab();
  const isCreate = ['image', 'video', 'audio'].includes(tab);
  $('page-create').hidden = !isCreate;
  $('composer').hidden = !isCreate;
  $('page-library').hidden = tab !== 'library';
  $('page-clean').hidden = tab !== 'clean';
  // Tile size only where there are tiles to size (never Clean, Video Editing or Admin).
  $('zoom').hidden = !['image', 'video', 'audio', 'library', 'dashboard'].includes(tab);
  $('clear-all').hidden = !isCreate;
  setHead(tab);
  $('page-dashboard').hidden = tab !== 'dashboard';
  $('page-admin').hidden = tab !== 'admin';
  $('page-brands').hidden = tab !== 'brands';
  $('page-plan').hidden = tab !== 'plan';
  $('page-swipe').hidden = tab !== 'swipe';
  $('page-edit').hidden = tab !== 'edit';
  $('page-uploader').hidden = tab !== 'uploader';
  if (tab === 'library') libraryFeed.load({ kind: libKind, order: libOrder });
  else if (tab === 'clean') { if (!cleanMounted) { mountClean($('page-clean')); cleanMounted = true; } }
  else if (tab === 'dashboard') return openProjects();
  else if (tab === 'admin') showAdminView(adminView);
  else if (tab === 'brands') { brandsTab ||= new BrandsTab($('page-brands')); return brandsTab.show(push ? '' : location.hash.slice(1)); }
  else if (tab === 'plan') {
    if (!planTab) { planTab = new PlanTab($('page-plan')); if (planAccount) planTab.setAccount(planAccount); }
    return planTab.show(push ? '' : location.hash.slice(1));
  }
  else if (tab === 'swipe') {
    if (!swipeTab) { swipeTab = new PlanTab($('page-swipe'), { swipe: true }); if (planAccount) swipeTab.setAccount(planAccount); }
    return swipeTab.show(push ? '' : location.hash.slice(1));
  }
  else if (tab === 'edit') { editTab ||= new EditTab($('page-edit'), { billing: () => customerAccount, offer: () => openOffer('offer') }); return editTab.show(push ? '' : location.hash.slice(1)); }
  else if (tab === 'uploader') { uploaderTab ||= new UploaderTab($('page-uploader')); uploaderTab.show(); }
  else {
    composer.setKind(tab);
    $('hero-note').textContent = tab === 'video' ? `${VIDEO_MODEL_KEYS.length} video models. Add a start frame, or just describe the shot.` : tab === 'audio' ? 'Make a song with Suno, or a voiceover in an ElevenLabs voice.' : `${IMAGE_MODEL_KEYS.length} image models. Add reference images, point at them with @, and pick a style.`;
    // Claude's Dashboard batches stay off the Image, Video and Audio tabs (they are in Library).
    createFeed.load({ kind: tab, order: 'new', source: 'app' });
  }
  if (push) history.replaceState(null, '', `#${tab}`);
}

// ---- Dashboard: Claude's batches, one project per ad batch (owner only) ----
let dashProject = null;
let dashPage = 'main';
let dashSort = 'newest';
try { dashSort = localStorage.getItem('cs_dash_sort') === 'order' ? 'order' : 'newest'; } catch {}
const showSort = () => { $('dash-sort').textContent = dashSort === 'order' ? 'Newest first' : 'Sort in order'; };
showSort();

// Built on first use, so pages that never open a Dashboard clip keep a single viewer.
let dashViewer = null;
const openDashViewer = (t, list) => {
  dashViewer ||= new Viewer({ actionLabel: 'Regenerate', onRecreate: (x) => openRegenerate(x) });
  dashViewer.email = myEmail;
  dashViewer.open(t, list);
};
const dashFeed = new Feed($('dash-grid'), document.createElement('div'), {
  mode: 'dashboard', sort: dashSort,
  onRegenerate: (t) => openRegenerate(t),
  onOpen: openDashViewer,
  onProject: (p) => { dashProject = { ...dashProject, ...p }; $('dash-title').textContent = p.name; },
  onPickChange: () => showPicks(),
  onEmptyChange: (empty) => {
    $('dash-grid-empty').hidden = !empty;
    $('dash-grid-empty').textContent = dashPage === 'redos' ? 'No regenerated clips yet.' : 'Nothing here yet.';
  },
});
const projectList = new ProjectList($('project-grid'), $('dash-empty'), { onOpen: (p) => openProject(p.id, 'main') });
projectList.examplesOnly = hidingBrands; // the Worker does the filtering; the list only words its empty state

function openProjects() {
  dashProject = null;
  dashFeed.setSelecting(false);
  $('dash-projects').hidden = false; $('dash-project').hidden = true;
  history.replaceState(null, '', '#dashboard');
  projectList.load(true).catch((e) => { $('dash-empty').hidden = false; $('dash-empty').textContent = e.message; });
}

function openProject(id, page) {
  dashProject = { id }; dashPage = page;
  $('dash-projects').hidden = true; $('dash-project').hidden = false;
  $('dash-title').textContent = '';
  $('dash-page').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.page === page));
  history.replaceState(null, '', `#dashboard/${id}${page === 'redos' ? '/redos' : ''}`);
  dashFeed.loadProject(id, page).catch((e) => { toast(e.message); openProjects(); });
}

$('dash-back').addEventListener('click', () => openProjects());
$('dash-page').addEventListener('click', (e) => {
  const page = e.target.dataset.page;
  if (page && dashProject && page !== dashPage) openProject(dashProject.id, page);
});
$('dash-sort').addEventListener('click', () => {
  dashSort = dashSort === 'order' ? 'newest' : 'order';
  try { localStorage.setItem('cs_dash_sort', dashSort); } catch {}
  showSort();
  dashFeed.setSort(dashSort).catch(() => {});
});
$('dash-delete').addEventListener('click', async () => {
  if (!dashProject) return;
  const { id, name } = dashProject;
  if (!confirm(`Delete "${name}" from the Dashboard? Its clips stay in Library until they are deleted after 30 days.`)) return;
  try { await api('POST', `/api/projects/${id}/delete`); } catch (e) { toast(e.message); return; }
  openProjects();
  toast('Project deleted', 'Undo', async () => {
    try { await api('POST', `/api/projects/${id}/restore`); projectList.load(true); } catch (e) { toast(e.message); }
  });
});
// Every finished clip in a project, first versions and redos alike, in label order (Christian, 2026-11-09). With clips
// picked, only those (the owner, 2026-11-10).
async function projectClips(id, { kinds = null, usePicked = true } = {}) {
  const pages = await Promise.all(['main', 'redos'].map((p) => api('GET', `/api/projects/${id}/tiles?page=${p}`)));
  const picked = usePicked ? dashFeed.picked : new Set();
  return pages.flatMap((p) => p.items).filter((t) => t.state === 'success' && t.download_url && (!picked.size || picked.has(t.id)) && (!kinds || kinds.includes(t.kind)))
    .sort((a, b) => clipName(a).localeCompare(clipName(b), undefined, { numeric: true }));
}

// Select: pick clips, and Download and Open in editor take only those. With none picked they take every clip.
const zipLabel = () => (dashFeed.picked.size ? `Download ${dashFeed.picked.size}` : 'Download zip');
const editLabel = () => (dashFeed.picked.size ? `Open ${dashFeed.picked.size} in editor` : 'Open in editor');
function showPicks() {
  const sel = $('dash-select');
  // Each button keeps at least its resting width (measured before its first change), so "Download 3" never pulls the
  // buttons beside it.
  for (const b of [sel, $('dash-zip'), $('dash-edit')]) if (!b.style.minWidth && b.offsetWidth && !b.disabled) b.style.minWidth = `${b.offsetWidth}px`;
  sel.textContent = dashFeed.selecting ? 'Done' : 'Select';
  sel.setAttribute('aria-pressed', String(dashFeed.selecting));
  if (!$('dash-zip').disabled) $('dash-zip').textContent = zipLabel();
  if (!$('dash-edit').disabled) $('dash-edit').textContent = editLabel();
}
$('dash-select').addEventListener('click', () => dashFeed.setSelecting(!dashFeed.selecting));
// Cmd/Ctrl+A picks every clip on the page and Esc stops picking, unless a window or a text box has the keys.
document.addEventListener('keydown', (e) => {
  if (tab !== 'dashboard' || !dashProject || $('dash-project').hidden) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
  if (dashViewer && !dashViewer.el.hidden) return;
  if (document.querySelector('.modal-backdrop:not([hidden]), dialog[open]')) return;
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') { e.preventDefault(); dashFeed.pickAll(); }
  else if (e.key === 'Escape' && dashFeed.selecting) dashFeed.setSelecting(false);
});

// Download zip: each clip's own cleaned Download, three at a time, packed in this browser into one file.
$('dash-zip').addEventListener('click', async () => {
  if (!dashProject) return;
  const btn = $('dash-zip');
  const { id, name } = dashProject;
  btn.disabled = true;
  try {
    const clips = await projectClips(id);
    if (!clips.length) { toast('Nothing finished in this project yet'); return; }
    const names = uniqueNames(clips.map(zipFileName));
    const files = new Array(clips.length); const missed = [];
    let next = 0; let done = 0;
    btn.textContent = `Zipping 0 of ${clips.length}`;
    await Promise.all(Array.from({ length: Math.min(3, clips.length) }, async () => {
      while (next < clips.length) {
        const i = next++;
        try {
          const res = await fetch(clips[i].download_url);
          if (!res.ok) throw new Error(String(res.status));
          files[i] = { name: names[i], blob: await res.blob() };
        } catch { missed.push(names[i]); }
        btn.textContent = `Zipping ${++done} of ${clips.length}`;
      }
    }));
    const kept = files.filter(Boolean);
    if (!kept.length) { toast('None of these clips could be downloaded. Try again'); return; }
    const url = URL.createObjectURL(await makeZip(kept));
    Object.assign(document.createElement('a'), { href: url, download: zipName(name) }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(missed.length ? `Zipped ${kept.length}. These could not be downloaded: ${missed.join(', ')}` : `Zipped ${kept.length} files`);
  } catch (e) { toast(e.message); } finally {
    btn.disabled = false; btn.textContent = zipLabel();
  }
});

// Open in editor: a new Video Editing project named after this one, with every finished clip in its bin. The clips go
// in 10 per call, and the button shows the count with a line filling along its bottom, so a big project never looks
// stuck (Christian, 2026-11-09).
async function openInEditor({ id, name, btn, rest, kinds = null, usePicked = true, skip = null, planId = null }) {
  if (btn.classList.contains('busy')) return;
  const label = Object.assign(document.createElement('span'), { textContent: 'Finding clips' });
  const line = Object.assign(document.createElement('span'), { className: 'btn-line' });
  const fill = document.createElement('i');
  line.append(fill);
  const show = (text, part) => { label.textContent = text; if (part != null) fill.style.transform = `scaleX(${Math.max(0.02, Math.min(1, part))})`; };
  // The button keeps its resting width ("500 of 500" fits inside "Open in editor"), so nothing beside it moves or wraps.
  btn.style.width = `${btn.offsetWidth}px`;
  btn.classList.add('busy'); btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
  btn.replaceChildren(label, line);
  try {
    const clips = (await projectClips(id, { kinds, usePicked })).filter((t) => !skip || !skip(t));
    if (!clips.length) { toast('Nothing finished in this project yet'); return; }
    const ids = clips.slice(0, LIMITS.binItems).map((t) => t.id);
    show(`0 of ${ids.length}`, 0);
    let edit = null;
    for (let n = 1; !edit && n <= 20; n += 1) {
      const tryName = n === 1 ? name : `${name.slice(0, LIMITS.projectChars - 4)} ${n}`;
      try { edit = await api('POST', '/api/edits', planId ? { name: tryName, plan_id: planId } : { name: tryName }); } catch (e) { if (e.code !== 'name_taken') throw e; }
    }
    if (!edit) throw new Error('You already have editing projects with this name. Rename one and try again');
    let added = 0;
    for (let i = 0; i < ids.length; i += 10) {
      added += (await api('POST', `/api/edits/${edit.id}/clips`, { task_ids: ids.slice(i, i + 10) })).added;
      const done = Math.min(i + 10, ids.length);
      show(`${done} of ${ids.length}`, done / ids.length);
    }
    history.replaceState(null, '', `#edit/${edit.id}`);
    setTab('edit', { push: false });
    const left = clips.length - ids.length;
    toast(`Added ${added} clips to "${edit.name}"${left ? `. A bin holds ${LIMITS.binItems}, so ${left} were left out` : ''}`);
  } catch (e) { toast(e.message); } finally {
    btn.classList.remove('busy'); btn.removeAttribute('aria-busy'); btn.disabled = false;
    btn.style.width = ''; btn.textContent = rest();
  }
}
$('dash-edit').addEventListener('click', () => {
  if (dashProject) openInEditor({ id: dashProject.id, name: dashProject.name, btn: $('dash-edit'), rest: editLabel });
});
// Send to Video Editing on a Plan page: the plan's clips and its voiceover or song, in a new editing project.
document.addEventListener('cs:open-in-editor', (e) => {
  const { id, name, button, noDrafts, planId } = e.detail;
  const resting = button.textContent;
  // A drama scene's 480p draft ("S01 draft") is not a clip of the ad, so it stays out of the bin.
  const skip = noDrafts ? (t) => / draft$/i.test(String(t.label || '')) : null;
  openInEditor({ id, name, btn: button, rest: () => resting, kinds: ['video', 'audio'], usePicked: false, skip, planId });
});

setInterval(() => {
  if (document.hidden || tab !== 'dashboard') return;
  (dashProject ? dashFeed.refreshProject() : projectList.load()).catch(() => {});
}, 10000);

// Regenerate: an optional note, saved as a request that Claude carries out in a working session.
let regenTile = null;
function openRegenerate(tile) {
  regenTile = tile;
  $('regen-clip').textContent = clipName(tile);
  $('regen-note').value = tile.regen?.note || '';
  $('regen-msg').textContent = '';
  $('regen-modal').hidden = false;
  $('regen-note').focus();
}
$('regen-cancel').addEventListener('click', () => { $('regen-modal').hidden = true; });
$('regen-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = regenTile;
  try {
    await api('POST', `/api/tasks/${t.id}/regenerate`, { note: $('regen-note').value });
    $('regen-modal').hidden = true;
    toast(SENT_TOAST);
    dashFeed.sig = null;
    dashFeed.refreshProject().catch(() => {});
  } catch (err) { $('regen-msg').textContent = err.message; }
});

// ---- Admin: editors' monthly limits, invites, removing access (owner only) ----
const money = (n) => `$${(n || 0).toFixed(2)}`;
async function loadPeople() {
  $('admin-msg').textContent = '';
  try {
    const { items } = await api('GET', '/api/admin/people');
    $('people-rows').replaceChildren(...items.map(personRow));
  } catch (e) { $('admin-msg').textContent = e.message; }
}

function personRow(p) {
  const tr = document.createElement('tr');
  tr.innerHTML = '<td class="email"></td><td></td><td></td><td></td><td></td>';
  const [email, role, spent, limit, actions] = tr.children;
  email.textContent = p.email;
  role.textContent = p.role === 'owner' ? 'Owner' : p.status === 'active' ? 'Editor' : 'Editor (removed)';
  if (p.status !== 'active') role.className = 'muted';
  spent.textContent = money(p.spent_usd);
  if (p.role === 'owner') {
    limit.innerHTML = '<span class="muted">No limit</span>';
    return tr;
  }
  limit.innerHTML = '<div class="limit"><input class="field" type="number" min="0" step="1" placeholder="No limit" aria-label="Monthly limit in dollars"><button class="pill-btn ghost">Save</button><span class="row-msg"></span></div>';
  const input = limit.querySelector('input');
  const msg = limit.querySelector('.row-msg');
  input.value = p.limit_usd == null ? '' : String(p.limit_usd);
  limit.querySelector('button').addEventListener('click', async () => {
    msg.textContent = '';
    try {
      const updated = await api('PUT', `/api/admin/people/${p.id}/limit`, { usd: input.value === '' ? null : Number(input.value) });
      input.value = updated.limit_usd == null ? '' : String(updated.limit_usd);
      msg.textContent = 'Saved';
    } catch (e) { msg.textContent = e.message; }
  });
  const btn = document.createElement('button');
  btn.className = p.status === 'active' ? 'pill-btn ghost danger' : 'pill-btn ghost';
  btn.textContent = p.status === 'active' ? 'Remove' : 'Give access back';
  btn.addEventListener('click', async () => {
    const removing = p.status === 'active';
    if (removing && !confirm(`Remove ${p.email}? They lose access right away. Their past work and costs stay.`)) return;
    try { await api('POST', `/api/admin/people/${p.id}/${removing ? 'remove' : 'restore'}`); loadPeople(); }
    catch (e) { $('admin-msg').textContent = e.message; }
  });
  actions.append(btn);
  return tr;
}

// ---- Admin's Libraries: everything one person has made, view only ----
let adminView = 'people';
let libPerson = null;
let libPersonKind = 'all';
let libPersonOrder = 'new';
let libViewer = null;
const libFeed = new Feed($('admin-lib-grid'), $('admin-lib-sentinel'), {
  mode: 'view',
  onOpen: (t, list) => {
    libViewer ||= new Viewer({ viewOnly: true });
    libViewer.email = libPerson?.email || '';
    libViewer.open(t, list);
  },
});

function showAdminView(view) {
  adminView = view;
  $('admin-view').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  $('admin-people').hidden = view !== 'people';
  $('admin-libraries').hidden = view !== 'libraries';
  $('admin-partners').hidden = view !== 'partners';
  $('admin-support').hidden = view !== 'support';
  if (view === 'people') { loadPeople(); loadInvites(); } else if (view === 'partners') loadPartners(); else if (view === 'support') loadSupport(); else if (libPerson) loadLibrary(); else loadLibraryPeople();
}

async function loadLibraryPeople() {
  libPerson = null;
  $('admin-lib-list').hidden = false; $('admin-lib-person').hidden = true;
  try {
    const { items } = await api('GET', '/api/admin/people');
    $('lib-people-rows').replaceChildren(...items.map((p) => {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td class="email"></td><td></td><td><button class="pill-btn ghost">Library</button></td>';
      tr.children[0].textContent = p.email;
      tr.children[1].textContent = p.role === 'owner' ? 'Owner' : p.status === 'active' ? 'Editor' : 'Editor (removed)';
      tr.querySelector('button').addEventListener('click', () => { libPerson = p; loadLibrary(); });
      return tr;
    }));
  } catch (e) { toast(e.message); }
}

function loadLibrary() {
  $('admin-lib-list').hidden = true; $('admin-lib-person').hidden = false;
  $('admin-lib-title').textContent = `${libPerson.email}'s library`;
  libFeed.tasksUrl = `/api/admin/people/${libPerson.id}/tasks`;
  libFeed.load({ kind: libPersonKind, order: libPersonOrder }).catch((e) => toast(e.message));
}

$('admin-view').addEventListener('click', (e) => { const v = e.target.dataset.view; if (v && v !== adminView) showAdminView(v); });
$('admin-lib-back').addEventListener('click', () => loadLibraryPeople());
$('admin-lib-kind').addEventListener('click', (e) => {
  const kind = e.target.dataset.kind; if (!kind) return;
  libPersonKind = kind; $('admin-lib-kind').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target));
  loadLibrary();
});
$('admin-lib-order').addEventListener('click', (e) => {
  const order = e.target.dataset.order; if (!order) return;
  libPersonOrder = order; $('admin-lib-order').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target));
  loadLibrary();
});

const INVITE_NOTE = 'Send this link yourself. It works once, for 7 days. Whoever opens it starts with a $20 monthly limit.';
function showLink(link, note) {
  $('invite-link').value = link;
  $('invite-note').textContent = note;
  $('invite-result').hidden = false;
}

const shortDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
async function loadInvites() {
  try {
    const { items } = await api('GET', '/api/admin/invites');
    $('invite-rows').replaceChildren(...items.map(inviteRow));
    $('invites-wrap').hidden = !items.length;
  } catch (e) { $('admin-msg').textContent = e.message; }
}

function inviteRow(inv) {
  const tr = document.createElement('tr');
  tr.innerHTML = '<td class="email"></td><td></td><td></td><td></td>';
  const [who, made, expires, actions] = tr.children;
  who.textContent = [inv.name, inv.email].filter(Boolean).join(' · ') || 'Anyone with the link';
  made.textContent = shortDate(inv.created_at);
  expires.textContent = inv.expired ? 'Expired' : shortDate(inv.expires_at);
  if (inv.expired) expires.className = 'muted';
  const btn = document.createElement('button');
  btn.className = 'pill-btn ghost';
  btn.textContent = 'Regenerate';
  btn.addEventListener('click', async () => {
    $('admin-msg').textContent = '';
    try {
      const r = await api('POST', `/api/admin/invites/${inv.id}/regenerate`);
      showLink(r.link, 'New link made. The old link no longer works. This one works once, for 7 days.');
      loadInvites();
    } catch (e) { $('admin-msg').textContent = e.message; }
  });
  const del = document.createElement('button');
  del.className = 'pill-btn ghost danger';
  del.textContent = 'Delete';
  del.addEventListener('click', async () => {
    if (!confirm('Delete this invite? Its link stops working right away.')) return;
    $('admin-msg').textContent = '';
    try { await api('POST', `/api/admin/invites/${inv.id}/delete`); loadInvites(); }
    catch (e) { $('admin-msg').textContent = e.message; }
  });
  actions.append(btn, del);
  return tr;
}

$('invite-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('admin-msg').textContent = '';
  try {
    const r = await api('POST', '/api/admin/invite', { email: $('invite-email').value, name: $('invite-name').value });
    showLink(r.link, r.kind === 'password' ? 'This person already has an account. This new-password link works once, for 1 hour.' : INVITE_NOTE);
    $('invite-email').value = '';
    $('invite-name').value = '';
    loadPeople();
    loadInvites();
  } catch (err) { $('admin-msg').textContent = err.message; }
});
$('invite-copy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText($('invite-link').value); e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy'; }, 1200); } catch {}
});

document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
$('lib-kind').addEventListener('click', (e) => {
  const kind = e.target.dataset.kind; if (!kind) return;
  libKind = kind; $('lib-kind').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target));
  libraryFeed.load({ kind: libKind, order: libOrder });
});
$('lib-order').addEventListener('click', (e) => {
  const order = e.target.dataset.order; if (!order) return;
  libOrder = order; $('lib-order').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target));
  libraryFeed.load({ kind: libKind, order: libOrder });
});

// Upload photos in the Library: the button or a drop on the page. Each photo becomes an upload tile at the top when the
// view shows it (all or images, newest first); otherwise a toast says it is in.
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
async function uploadPhotos(files) {
  for (const file of files) {
    if (!PHOTO_TYPES.includes(file.type)) { toast('Use PNG, JPG or WEBP images'); continue; }
    if (file.size > 30 * 1024 * 1024) { toast('Images can be up to 30 MB'); continue; }
    try {
      const { tile } = await api('POST', '/api/references?source=library', file, { contentType: file.type, headers: { 'X-File-Name': encodeURIComponent(file.name) } });
      if (['all', 'image'].includes(libKind) && libOrder === 'new') libraryFeed.prepend([tile]); else toast('Photo uploaded');
    } catch (e) { toast(e.message); }
  }
}
$('lib-upload').addEventListener('click', () => $('lib-file').click());
$('lib-file').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; uploadPhotos(files); });
$('page-library').addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); $('page-library').classList.add('dragging'); } });
$('page-library').addEventListener('dragleave', (e) => { if (!$('page-library').contains(e.relatedTarget)) $('page-library').classList.remove('dragging'); });
$('page-library').addEventListener('drop', (e) => {
  if (![...e.dataTransfer.types].includes('Files')) return;
  e.preventDefault(); $('page-library').classList.remove('dragging');
  uploadPhotos([...e.dataTransfer.files]);
});

async function recreate(tile) {
  try {
    const data = await api('GET', `/api/jobs/${tile.job_id}`);
    setTab(data.job.kind);
    composer.recreate(data);
  } catch (e) {
    composer.showError(e.message);
  }
}

// The address picks the tab: on the first load, and again when the hash changes by a link (the logo), a typed address or
// Back. The app's own updates use history.replaceState, which never fires hashchange, so this can't loop. A hash that
// names no tab changes nothing (the first load then opens Image).
function route() {
  const [start, startProject, startPage] = location.hash.slice(1).split('/');
  if (start === 'dashboard') {
    setTab('dashboard', { push: false });
    if (startProject) openProject(startProject, startPage === 'redos' ? 'redos' : 'main');
    return true;
  }
  if (!['image', 'video', 'audio', 'library', 'clean', 'admin', 'brands', 'swipe', 'plan', 'edit', 'uploader'].includes(start)) return false;
  setTab(start, { push: false });
  return true;
}
if (!route()) setTab('image', { push: false });
window.addEventListener('hashchange', route);
// Add brand on a plan's page 1 and Back to your plan in the Brands tab: the address is written without firing
// hashchange (like every update the app makes), then routed as if it had been typed.
document.addEventListener('cs:go', (e) => {
  history.replaceState(null, '', e.detail.hash);
  route();
});
// A Swipe pressed on a shared Swipe File before signing in (web/share.js): claimed once, here, after login. The file
// is copied into this person's Swipe Files and the ad they pressed opens as a swipe in the Swipe tab. The key is cleared
// first, so it is never claimed twice; a failure (the link stopped, no membership yet) is said in a toast.
(async () => {
  let p = null;
  try { p = pendingSwipe(localStorage.getItem(PENDING_SWIPE_KEY)); localStorage.removeItem(PENDING_SWIPE_KEY); } catch {}
  if (!p) return;
  // Copying a whole file takes a while (43 videos: about 30 s on live, 2026-11-16). A whole-file claim goes to Swipe Files
  // at once and keeps saying so until the folder opens: with a 6-second notice and the Image tab still showing,
  // Christian thought nothing happened and claimed again.
  const whole = Boolean(p.library) || p.ad_id === null;
  const adding = 'Adding the Swipe File to your account. It opens here in about 30 seconds.';
  if (whole) document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: '#swipe/files' } }));
  toast(adding);
  const keep = whole ? setInterval(() => toast(adding), 5500) : null;
  try {
    const r = p.library ? await api('POST', `/api/library/${p.library}/claim`, {}) : await api('POST', `/api/share/${p.token}/claim`, { ad_id: p.ad_id });
    clearInterval(keep);
    // A whole-file claim opens the copied folder in Swipe Files; an ad's claim opens its swipe.
    const hash = r.plan_id ? `#swipe/${r.plan_id}` : (r.folder_id ? `#swipe/files/${r.folder_id}` : '#swipe/files');
    document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash } }));
    toast('Your Swipe File is ready.');
  } catch (e) { clearInterval(keep); toast(`The shared swipe could not open: ${e.message}`); }
})();
// Go to project on a Plan page opens that project on the Dashboard.
document.addEventListener('cs:open-project', (e) => {
  setTab('dashboard');
  openProject(e.detail.id, 'main');
});
// Open in Video Editing on a Plan page whose Auto mode run already made the editing project: straight to that project.
document.addEventListener('cs:open-edit', (e) => {
  history.replaceState(null, '', `#edit/${e.detail.id}`);
  setTab('edit', { push: false });
});
// A picture or clip clicked on a Plan page opens full size in the Dashboard's viewer.
document.addEventListener('cs:open-tile', (e) => openDashViewer(e.detail.tile, e.detail.list));

// ---- Admin's Partners: Whop's affiliates, adding a creator, and the hand-paid partners (PRD create-studio-affiliates) ----
const cell = (text, cls) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; return td; };
function copyCell(link) {
  const td = document.createElement('td');
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'pill-btn ghost'; b.textContent = 'Copy'; b.title = link;
  b.addEventListener('click', () => copyText(b, link));
  td.append(b);
  return td;
}
async function loadPartners() {
  $('partners-msg').textContent = '';
  try {
    const p = await api('GET', '/api/admin/partners');
    $('partners-rate').textContent = `Whop pays its affiliates ${fmt(p.rate_percent, p.rate_percent % 1 ? 1 : 0)}% of every payment, set on the product in Whop. ${p.offer ? `Referred buyers get ${offerText(p.offer)}.` : 'Referred buyers get no discount: the referral promo code is missing in Whop.'}${p.truncated ? ' Showing the first part of a long history, so totals may be low.' : ''}`;
    $('affiliate-rows').replaceChildren(...(p.affiliates.length ? p.affiliates.map((a) => {
      const tr = document.createElement('tr');
      tr.append(cell(a.username), cell(a.is_customer ? 'Customer' : 'Creator'), cell(fmt(a.paying)), cell(usd(a.earned_usd)), copyCell(a.link));
      return tr;
    }) : [(() => { const tr = document.createElement('tr'); const td = cell('No affiliates yet. A customer gets one when they open Affiliate in their menu.', 'muted'); td.colSpan = 5; tr.append(td); return tr; })()]));
    $('handpaid-rows').replaceChildren(...(p.hand_paid.length ? p.hand_paid.map((h) => {
      const tr = document.createElement('tr');
      if (h.status === 'archived') tr.className = 'off';
      const act = document.createElement('td');
      if (h.status === 'active') {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'pill-btn ghost'; b.textContent = 'Archive';
        b.addEventListener('click', async () => {
          if (!confirm(`Archive ${h.name}? Their link will go to the plain checkout from now on. What they earned stays here.`)) return;
          try { await api('POST', `/api/admin/partners/${h.id}/archive`); loadPartners(); } catch (e) { $('partners-msg').textContent = e.message; }
        });
        act.append(b);
      } else act.textContent = 'Archived';
      tr.append(cell(`${h.name} (${h.code})`), cell(`${fmt(h.rate_percent, h.rate_percent % 1 ? 1 : 0)}%`), cell(fmt(h.paying)), cell(usd(h.collected_month_usd)), cell(usd(h.owed_month_usd)), cell(usd(h.owed_total_usd)), copyCell(h.link), act);
      return tr;
    }) : [(() => { const tr = document.createElement('tr'); const td = cell('No hand-paid partners yet.', 'muted'); td.colSpan = 8; tr.append(td); return tr; })()]));
  } catch (e) { $('partners-msg').textContent = e.message; }
}
$('creator-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('POST', '/api/admin/partners', { kind: 'creator', username: $('creator-username').value }); $('creator-username').value = ''; loadPartners(); }
  catch (err) { $('partners-msg').textContent = err.message; }
});
$('handpaid-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('POST', '/api/admin/partners', { kind: 'hand_paid', name: $('handpaid-name').value, code: $('handpaid-code').value, rate_percent: $('handpaid-rate').value });
    $('handpaid-name').value = ''; $('handpaid-code').value = ''; $('handpaid-rate').value = '20';
    loadPartners();
  } catch (err) { $('partners-msg').textContent = err.message; }
});

// ---- Admin's Support: what people sent from Help in the bottom-left corner (web/support.js, worker/support.js) ----
const SUPPORT_KIND = { bug: 'Bug', idea: 'Idea', help: 'Question' };
let supportShow = 'open';
async function loadSupport() {
  try {
    const { reports, open, total } = await api('GET', '/api/admin/support');
    $('admin-support-btn').textContent = open ? `Support (${open})` : 'Support';
    $('support-count').textContent = `${open} open, ${total} in all. Questions are answered by email, from ${'support@trycreatestudio.app'}.`;
    const shown = reports.filter((r) => supportShow === 'all' || !r.done);
    $('support-rows').replaceChildren(...(shown.length ? shown.map(supportRow) : [(() => { const tr = document.createElement('tr'); const td = cell(supportShow === 'all' ? 'Nothing sent yet.' : 'Nothing open. All caught up.', 'muted'); td.colSpan = 6; tr.append(td); return tr; })()]));
  } catch (e) { toast(e.message); }
}
function supportRow(r) {
  const tr = document.createElement('tr');
  if (r.done) tr.className = 'muted';
  const when = new Date(r.at);
  tr.append(
    cell(when.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })),
    cell(SUPPORT_KIND[r.kind] || r.kind),
  );
  const from = cell(r.from?.email || 'Unknown', 'email');
  if (r.from?.email) { from.textContent = ''; const a = Object.assign(document.createElement('a'), { className: 'link-btn', href: `mailto:${r.from.email}?subject=${encodeURIComponent(`Re: your ${(SUPPORT_KIND[r.kind] || 'message').toLowerCase()} in Create Studio`)}`, textContent: r.from.email }); from.append(a); }
  if (r.from?.plan || r.from?.role) from.append(Object.assign(document.createElement('div'), { className: 'muted', textContent: [r.from.role, r.from.plan].filter(Boolean).join(', ') }));
  const msg = cell(r.message, 'support-msg');
  const where = cell([r.context?.tab, r.context?.screen].filter(Boolean).join(', ') || '-', 'muted');
  if (r.context?.browser) where.title = r.context.browser;
  const actions = document.createElement('td');
  actions.className = 'support-actions';
  if (r.shot) {
    const shot = Object.assign(document.createElement('button'), { className: 'pill-btn ghost', type: 'button', textContent: 'Screenshot' });
    shot.addEventListener('click', async () => {
      const win = window.open('', '_blank');
      try {
        const res = await fetch(`/api/admin/support/shot?key=${encodeURIComponent(r.key)}`, { headers: { Authorization: `Bearer ${await getToken()}` } });
        if (!res.ok) throw new Error('The screenshot could not be opened');
        const url = URL.createObjectURL(await res.blob());
        if (win) win.location.href = url; else location.assign(url);
      } catch (e) { win?.close(); toast(e.message); }
    });
    actions.append(shot);
  }
  const done = Object.assign(document.createElement('button'), { className: 'pill-btn ghost', type: 'button', textContent: r.done ? 'Open again' : 'Done' });
  done.addEventListener('click', async () => {
    try { await api('POST', `/api/admin/support/done?key=${encodeURIComponent(r.key)}`, { done: !r.done }); loadSupport(); } catch (e) { toast(e.message); }
  });
  actions.append(done);
  tr.append(from, msg, where, actions);
  return tr;
}
$('support-filter').addEventListener('click', (e) => {
  const v = e.target.dataset.show;
  if (!v || v === supportShow) return;
  supportShow = v;
  $('support-filter').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.show === v));
  loadSupport();
});
