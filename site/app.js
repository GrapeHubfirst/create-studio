// App shell: login gate, tabs, the page header, the membership card, a customer's setup and Settings, and the wiring
// between grids and the composer.
import { getToken, getUser, logout, hasSession } from './auth.js';
import { parseHash } from './split-layout.js';
import { api, onConsentNeeded, onDisputeHold, onBillingRefused, setGuest } from './api.js';
import { PlansBox } from './plans-box.js';
import { readMe } from './me-once.js';
import { videoProtectionSetting } from './video-protection-setting.js';
import { Feed, ProjectList, toast } from './grid.js';
import { billingMode } from './billing-mode.js';
import { regenWords } from './shared/rendr-words.js';
import { clipName, withoutUpscaled } from './shared/dashboard.js';
import { SENT_TOAST, setAgentApps, setAgent, LISTENING, NOT_LISTENING, LISTENING_SHORT, NOT_LISTENING_SHORT, LISTENING_TIP, NOT_LISTENING_TIP, NOT_LISTENING_HOME_TIP, WORKING, WORKING_SHORT, WORKING_TIP, ASKING, ASKING_MANY, ASKING_SHORT, ASKING_TIP } from './shared/waiting.js';
import { flipAuto, followSwitch, makeAdOwner, FIT_STEPS } from './shared/auto-switch.js';
import { makeZip, uniqueNames, zipFileName, zipName } from './shared/zip.js';
import { LIMITS } from './shared/edit-spec.js';
import { libraryFileKind, libraryUploadedText, LIBRARY_UPLOAD_LABEL, LIBRARY_SKIP_HINT } from './shared/library-upload.js';
import { PENDING_SWIPE_KEY, pendingSwipe } from './shared/swipe-files-spec.js';
import { setUsageTab, askConsent, usageHash, loadCharges, wireSettings, openBillingHow, billingRefused, firstTerms, openTerms, termsFirst } from './usage-tab.js';
import { setDispute, showDisputeBanner } from './dispute.js';
import { showSwitch } from './go-live.js';
import { isInHouse } from './shared/pricing.js';
import { planBilling, metaConnection, META_WORDS } from './settings-cards.js';
import { releaseAction, holdsTyped, typedField, RELEASE_TOLD } from './shared/release.js';
import { Composer } from './composer.js';
import { CREDIT_USD, IMAGE_MODEL_KEYS, VIDEO_MODEL_KEYS } from './shared/models.js';
import { quoteOfDay, quoteAt } from './shared/quotes.js';
import { revealQuote } from './reveal.js';
import { Viewer } from './viewer.js';
import { setMarks } from './marks.js';
import { mountClean } from './clean.js';
import { mountUpscale } from './upscale.js';
import { mountUgc } from './ugc.js';
import { EditTab } from './edit.js';
import { PlanTab } from './plan.js';
import { BrandsTab } from './brands.js';
import { Setup } from './setup.js';
import { setupDone as setupFinished, offerFreeAdsOnHome } from './shared/setup-spec.js';
import { UploaderTab } from './uploader.js';
import { StatsTab } from './stats.js';
import { UsageTab } from './usage.js';
import { packReturn, packOffer } from './packs-ui.js';
import { aiNudgeNow, readNudge, writeNudge } from './shared/ai-nudge.js';
import { showAiNudge } from './ai-nudge-ui.js';
import { loadMoney } from './money.js';
import { loadDisputeBoard } from './dispute-board.js';
import { loadWallets, WALLETS_TAB } from './wallets.js';
import { HIDE_KEY, savedSince } from './shared/hide-brands.js';
import { Tour } from './tour.js';
import { Tutorials } from './tutorials.js';
import { Support } from './support.js';
import { renderAssistants, renderHiggsfield, aiConnection } from './assistants.js';
import { Team } from './team.js';
import { HomeTab } from './home.js';
import { memberPlanHTML, teamLockedText } from './shared/team-lines.js';
import { planStateLine, keepLabel } from './shared/plan-lines.js';
import { setEarnOn, affiliateInfo, copyMyLink, onAffiliate } from './earn.js';
import { mountPronounce } from './pronounce.js';
import { earnPopupNow, readLast, writeLast } from './shared/earn-popup.js';
import { pointToAvatar } from './liquid.js';
import { applyGuestLogin, LOGIN_URL } from './shared/guest-login.js';
import { dockAction } from './shared/dock-action.js';
import { scrollToTopUp } from './shared/top-up.js';
import { addDockExtras, showDockExtras } from './dock-extra.js';
import { meterDots, meterView, rateOf, BOUNTY_RULES, statusLine } from './shared/earn-offer.js';

// A guest from the landing box (home_chat_revamp 4.12, round 8 B4; Christian, 12-10 8:05 pm: "from the homepage it should bring
// them into the software and allow them to view everything"): no session, and the address says so (/app?guest=1). The studio
// opens with every tab viewable and nothing made: web/api.js answers each read with an empty state and turns every write into
// the trial window (openTrial below). A visitor who holds a session is never a guest, whatever the address says.
const GUEST = !hasSession() && new URLSearchParams(location.search).get('guest') === '1';
// Logged out: go to the login page and stop here, so nothing below calls the API without a session.
const hadSession = hasSession();
if (!GUEST && !(await getToken())) { location.replace(hadSession && !hasSession() ? '/login?logged_out=1' : '/login'); await new Promise(() => {}); }

const $ = (id) => document.getElementById(id);

// The trial window (web/plans-box.js): the three plans and their free trial, opened by the first make path a guest clicks, and by
// the chat's own second message or sign up card. The chat's typed words are kept first, so they come back after the trial starts.
const plansBox = new PlansBox($('guest-plans'));
const openTrial = () => { homeTab?.saveGuestDraft?.(); plansBox.open(); };
if (GUEST) setGuest(openTrial);

// Usage billing (web/usage-tab.js): the How billing works window answers a billing_consent_required refusal, the pop-up
// of a charge that didn't go through answers a refusal marked usage (r2 billing), and Settings' Rendr Dollars buttons.
// All of them only ever show for an in-house account.
onConsentNeeded(askConsent);
onBillingRefused(billingRefused);
onDisputeHold(showDisputeBanner); // a request refused with 402 dispute_hold brings the dispute banner into view
wireSettings();

// Money: tabular, and a negative balance reads −$43.05, never $-43.05.
const fmt = (n, d = 0) => Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (n) => `${n < 0 ? '−' : ''}$${fmt(n, 2)}`;

// ---- The membership card (avatar) ----
const card = $('account-menu');
// On a short window the card scrolls inside itself (it holds the balances and their notes, D-87), so it always
// opens at its top, whatever it was scrolled to when it was last closed.
// It opens 12px under the account icon, wherever a banner has pushed the top bar, and ends inside the window (theme.css --acct-top).
const placeCard = () => card.style.setProperty('--acct-top', `${Math.round($('avatar').getBoundingClientRect().bottom + 12)}px`);
const setCard = (open) => { if (open) placeCard(); card.hidden = !open; if (open) card.scrollTop = 0; $('avatar').setAttribute('aria-expanded', String(open)); };
addEventListener('resize', () => { if (!card.hidden) placeCard(); });
$('avatar').addEventListener('click', (e) => { e.stopPropagation(); setCard(card.hidden); });
card.addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', () => setCard(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden) { setCard(false); $('avatar').focus(); } });
// A guest has nothing to log out of: the same line says Log in and goes to the login page (web/shared/guest-login.js).
$('logout').addEventListener('click', async () => { if (guestShown) { location.assign(LOGIN_URL); return; } await logout(); location.replace('/login'); });
$('open-admin').addEventListener('click', () => { setCard(false); setTab('admin'); });
$('open-usage').addEventListener('click', () => { setCard(false); setTab('usage'); });
$('open-billing-how').addEventListener('click', () => { setCard(false); openBillingHow(); });
$('ub-usage').addEventListener('click', () => setTab('usage'));
// Rendr Dollars are bought in the Usage tab (its "Add Rendr Dollars" packs); the Settings card's button goes there.
$('ub-add').addEventListener('click', () => setTab('usage'));
// Connect your AI: the existing steps open under the card's one button, closed until asked for.
function setAsstOpen(open) { $('settings-asst-wrap').hidden = !open; $('claude-toggle').setAttribute('aria-expanded', String(open)); }
$('claude-toggle').addEventListener('click', () => setAsstOpen($('settings-asst-wrap').hidden));
// Connect Meta: the state is read from the Ad Uploader's lists when Settings opens; the button opens the Ad Uploader's Connect page.
async function showMeta() {
  if ($('settings-meta').hidden) return;
  let view = null;
  try { view = await api('GET', '/api/uploader'); } catch { return; }
  const w = META_WORDS[metaConnection(view)];
  const state = metaConnection(view);
  $('meta-state').textContent = w.state;
  $('meta-state').classList.toggle('on', state === 'on');
  $('meta-state').classList.toggle('off', state !== 'on');
  $('meta-btn').textContent = w.button;
}
$('meta-btn').addEventListener('click', openMetaConnect);
// Pronunciations: how this person's voiceovers say their words (web/pronounce.js, D-155).
mountPronounce({ closeCard: () => setCard(false) });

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

// An address with anything after the # (a tab, a billing link) is the person's own choice, so Home never takes over from it.
const openedWithHash = location.hash.length > 1;
let myEmail = '';
// Reuse the membership card's user read to scope local annotation drafts to the signed-in person.
let memberRead;
const memberProfile = () => memberRead ||= getUser().catch(() => null);
let hasBalance = false; // the owner and customers; an editor spends the owner's balance and never sees it
// The tabs a guest can look at: what a customer has, less Settings, Usage and the account's own windows (there is no account yet).
const GUEST_TABS = ['tab-dashboard', 'tab-brands', 'tab-organic', 'tab-ugc', 'tab-swipe', 'tab-plan', 'tab-edit', 'tab-editor', 'tab-uploader', 'tab-stats'];
let guestShown = false;
function guestBoot() {
  guestShown = true;
  applyGuestLogin();
  for (const id of GUEST_TABS) $(id).hidden = false;
  document.querySelector('.topbar .logo').setAttribute('href', '#home');
  revealActiveTab();
  fitTopBar();
  if (!openedWithHash && tab === 'image') setTab('home');
}
readMe().then((me) => {
  if (GUEST || me.guest) { guestBoot(); return; }
  videoProtection.load().catch(() => {}); // the Settings page's Video encryption switch (master, customer video keys)
  myEmail = me.email;
  $('avatar').textContent = (me.email || '?')[0];
  $('who').textContent = (me.email || '').split('@')[0];
  $('who').title = me.email;
  viewer.email = me.email;
  setMarks({ viewed: me.last_viewed_task_id, downloaded: me.last_downloaded_task_id });
  memberProfile().then((u) => {
    // Restore only this signed-in member's accepted repair watches after a reload.
    if (u?.id && !me.account?.locked) {
      try {
        if (sessionStorage.getItem('rendr.repair.running.v1:' + u.id)) {
          import('./repair-submit.js').then(m => m.resumeRepairs(u.id)).catch(() => {});
        }
      } catch { /* Private browsing can disable session storage. */ }
    }
    const name = u?.user_metadata?.full_name || u?.user_metadata?.name;
    if (name) { $('who').textContent = name; $('avatar').textContent = name.trim()[0]; }
    if (u?.created_at) { $('member-year').textContent = String(new Date(u.created_at).getFullYear()).slice(-2); $('member-since').hidden = false; }
  }).catch(() => {});
  showAuto(me.auto_mode);
  if (me.role === 'owner') {
    for (const id of ['tab-dashboard', 'tab-brands', 'tab-organic', 'tab-ugc', 'tab-swipe', 'tab-plan', 'tab-edit', 'tab-editor', 'tab-uploader', 'tab-stats', 'tab-admin', 'listen', 'open-pronounce-top', 'auto', 'set-openai', 'open-admin', 'acct-openai-row']) $(id).hidden = false;
    hasBalance = true;
    refreshBalance(); setInterval(refreshBalance, 60000);
  } else if (me.role === 'customer' && me.account?.locked) {
    // A cancelled trial: the lock screen over everything, and nothing else loads (PRD trial-growth-trial-cancel).
    showLock(me.account.locked);
    return;
  } else if (me.role === 'customer') {
    customerAccount = me.account;
    freeState = me.free_ad || null; // the free first ad's offer or meter (worker/free-ad.js)
    setupState = me.setup || null; // where they stand in setup's Brand, Key and Create steps (worker/setup-flow.js)
    setUsageTab(me.usage_tab); // an in-house account's tab and lock (web/usage-tab.js); null for own keys
    setDispute(me.dispute); // an in-house account paused by a payment dispute (web/dispute.js); null otherwise
    showSwitch(me.inhouse_switch); // an own-keys owner's dated banner once in-house is live (web/go-live.js)
    setEarnOn(true);
    // A paying in-house owner has no Auto mode switch: every ad is one Make ad yes (makeAdOwner).
    for (const id of ['tab-dashboard', 'tab-brands', 'tab-organic', 'tab-ugc', 'tab-swipe', 'tab-plan', 'tab-edit', 'tab-editor', 'tab-uploader', 'tab-stats', 'listen', 'open-pronounce-top', ...(makeAdOwner(me) ? [] : ['auto']), 'open-keys', 'open-team', 'open-settings', 'tab-settings', 'acct-openai-row', 'open-affiliate']) $(id).hidden = false;
    // Staging's sandbox admin login (worker/auth.js isStagingAdmin): the read-only Admin tab too, beside setup.
    if (me.staging_admin) for (const id of ['tab-admin', 'open-admin']) $(id).hidden = false;
    $('acct-openai-label').textContent = 'GPT images this month';
    hasBalance = true;
    showAccount();
    refreshBalance(); setInterval(refreshBalance, 60000);
    // Setup has no skip for members (Christian, 2026-11-23): they leave it by making the free ad or adding their own
    // key. cs_setup_skip is a test hook only: the browser smokes set it to reach the tabs behind setup.
    let skipped = false;
    try { skipped = sessionStorage.getItem('cs_setup_skip') === '1'; } catch {}
    if (me.account?.paid && !setupDone() && !skipped) setup.open();
    // The browser smokes reach the tabs with cs_setup_skip and must not meet the pop-up on a Monday; the pop-up's own
    // smoke turns it back on with cs_earn_popup_on. No member path sets either.
    else if (me.account?.paid) {
      let popupTest = false;
      try { popupTest = sessionStorage.getItem('cs_earn_popup_on') === '1'; } catch {}
      // How billing works comes first for an in-house owner who hasn't agreed (r2 billing, web/usage-tab.js firstTerms),
      // unless the AI's link is opening it (billingAddress below). Only one pop-up per open.
      const terms = !skipped && location.hash !== '#billing-terms' && firstTerms();
      if (!terms && (!skipped || popupTest)) maybeEarnPopup(me.earn_popup);
      // The Rendr Dollar pack pop-up (web/packs-ui.js) waits behind the Earn pop-up: only one pop-up per open.
      if (!terms && !skipped && $('affiliate-modal').hidden) packOffer(me.usage_tab);
      // The gentle "connect your own AI" pop-up, behind the others: only one pop-up per open.
      if (!terms && !skipped && $('affiliate-modal').hidden && !document.querySelector('.modal-backdrop:not([hidden])')) maybeAiNudge(me);
    }
    billingAddress();
  } else if (me.role === 'member') {
    // A team member (PRD create-studio-team-seats §9.8): the owner's studio and tabs, as a customer has them, with no
    // keys, billing, plan, team, affiliate, setup, free ad or pop-ups, and no balances (they need the owner's keys).
    // Out of their seat, the banner names the owner; the lock screen is never theirs.
    teamMember = me.account?.team || null;
    // The owner's Auto mode switch is shown (only the owner changes it), except while the owner's trial is locked.
    for (const id of ['tab-dashboard', 'tab-brands', 'tab-organic', 'tab-ugc', 'tab-swipe', 'tab-plan', 'tab-edit', 'tab-editor', 'tab-uploader', 'tab-stats', 'listen', 'open-pronounce-top', 'open-settings', 'tab-settings', ...(typeof me.auto_mode === 'boolean' ? ['auto'] : [])]) $(id).hidden = false;
    $('acct-kie').parentElement.hidden = true;
    showMember(me.account);
  } else $('acct-kie').parentElement.hidden = true; // editors spend the owner's balance and don't see it
  // Hide brands, the filming switch (PRD create-studio-hide-brands): the owner and the partners and creators the
  // Worker lists get it, in the account card and on the Dashboard. A choice saved in this browser is dropped for
  // everyone else, so nobody has their work hidden by a switch they can't see.
  if (me.hide_brands) { $('hide-brands').hidden = false; $('dash-hide').hidden = false; }
  else if (hidingBrands) setHideBrands(false);
  planAccount = planAccountOf(me);
  planTab?.setAccount(planAccount); swipeTab?.setAccount(planAccount); organicTab?.setAccount(planAccount);
  // Repairs exist only where the server says so (me.repairs, worker/editor-repairs.js repairsHere): elsewhere there is
  // no Editor tab and no Fix a part button, and Home's Fix opens its small "on its way" window.
  if (!me.repairs) {
    $('tab-editor').hidden = true;
    delete window.csRepair;
    if (tab === 'editor') setTab('home');
  }
  revealActiveTab(); // the owner's and customers' extra tabs just appeared
  fitTopBar(); // and so did the status and the switch
  refreshListening(); // owner and customers: is their AI here right now
  // Home is the first screen for the accounts that have the Home chat: Rendr's AI in house, and the team (Christian,
  // 2026-12-08). Everyone else starts on Image, as before; Home stays in the bar for them and says why it is not on.
  if (me.role === 'owner' || me.role === 'editor' || isInHouse(me.account)) {
    document.querySelector('.topbar .logo').setAttribute('href', '#home');
    if (!openedWithHash && tab === 'image') setTab('home');
  }
  tour.start();
}).catch(() => {});

// Coming back to this tab (say, after connecting the assistant in another app, or paying in Whop) reads the account
// again, for every customer: the lapsed banner, Settings, the setup wizard and the Plan tab's connection line all follow.
// The Auto mode switch is read again for the owner too (D-88): it may have been turned on or off in another window.
window.addEventListener('focus', async () => {
  if ($('auto').hidden && !customerAccount) return; // an editor has no account to read again and no switch (a Make ad owner has no switch but is read again)
  try {
    const me = await readMe();
    followAuto(me.auto_mode);
    if (me.role === 'member') { showMember(me.account); return; } // the owner may have renewed, or added a seat
    if (!customerAccount || !me.account) return;
    if (me.account.locked) { showLock(me.account.locked); return; } // cancelled on Whop in another tab
    const before = customerAccount;
    // Back from a Whop checkout this page opened: Whop is read again now, not at the next webhook (pricing tiers §9.7).
    if (billingPending) me.account = (await api('GET', '/api/me?refresh=billing')).account || me.account;
    customerAccount = me.account; freeState = me.free_ad || freeState; setupState = me.setup || setupState; showAccount(); setup.refresh();
    setUsageTab(me.usage_tab);
    setDispute(me.dispute);
    showSwitch(me.inhouse_switch);
    afterBilling(before);
    // The Plan tab redraws its page on a new account, so it is told only when something it shows has changed.
    const next = planAccountOf(me);
    if (JSON.stringify(next) !== JSON.stringify(planAccount)) { planAccount = next; planTab?.setAccount(planAccount); swipeTab?.setAccount(planAccount); organicTab?.setAccount(planAccount); }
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
// A paying in-house owner's Plan tab always runs the whole ad (makeAdOwner), whatever the switch last said.
const planAuto = (me) => autoMode || makeAdOwner(me);
function syncPlanAuto() {
  const auto = planAuto(customerAccount && { role: 'customer', account: customerAccount });
  if (planAccount && planAccount.auto !== auto) { planAccount = { ...planAccount, auto }; planTab?.setAccount(planAccount); swipeTab?.setAccount(planAccount); organicTab?.setAccount(planAccount); }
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
  if (teamMember) { toast('Only the account owner can do this'); return; } // a member sees the owner's switch (§9.3)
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
  } catch (e) { showAuto(was); toast(e.message, null, null, { error: true }); } finally { b.disabled = false; $('auto-mode').focus(); }
  syncPlanAuto();
});
// ---- Is their AI listening right now? (D-86) ----
// The status beside the switch, on every tab. It is read from the Worker every 10 seconds while the page is in view
// (GET /api/agent: their agent holds an unexpired wait lease, worker/presence.js), and it turns itself
// off on time between two reads, so it never says "listening" longer than the Worker would. The waiting boxes say
// their one line from the same answer (web/shared/waiting.js).
const LISTEN_EVERY_MS = 10 * 1000;
let listenOff = null;
// What the off state's tip says: on Home, that the chat there works without their own AI (home_chat_revamp 4.1); elsewhere, how
// to wake it.
const offTip = () => (document.body.dataset.tab === 'home' ? NOT_LISTENING_HOME_TIP : NOT_LISTENING_TIP);
// Questions their agent is waiting on (asks, from ask_user) take the place of the listening words until they answer.
// An agent that called a tool in the last 2 minutes, or holds a request it is carrying out, is at work (working,
// worker/presence.js): it shows in the same green as listening, in its own words, and turns off on time the same way.
// picked (the requests it has in hand) lasts exactly as long as one of the two.
function showListening({ listening = false, listening_ms: left = 0, working = false, working_ms: busyLeft = 0, seen = null, asks = null, picked = [] } = {}) {
  const on = Boolean(listening);
  const busy = !on && Boolean(working);
  const asking = Array.isArray(asks) && asks.length ? asks : null;
  setAgent({ listening: on, working: Boolean(working), seen, asks: asking, picked });
  const long = asking ? (asking.length > 1 ? ASKING_MANY : ASKING) : on ? LISTENING : busy ? WORKING : NOT_LISTENING;
  $('listen').dataset.state = asking ? 'ask' : on || busy ? 'on' : 'off';
  $('listen').setAttribute('aria-label', long);
  $('listen-long').textContent = long;
  $('listen-short').textContent = asking ? ASKING_SHORT : on ? LISTENING_SHORT : busy ? WORKING_SHORT : NOT_LISTENING_SHORT;
  $('listen-tip-title').textContent = long;
  $('listen-tip-text').textContent = asking ? ASKING_TIP : on ? LISTENING_TIP : busy ? WORKING_TIP : offTip();
  clearTimeout(listenOff);
  const stillBusy = Boolean(working) && busyLeft > left;
  if (on) listenOff = setTimeout(() => showListening({ listening: false, working: stillBusy, working_ms: stillBusy ? busyLeft - left : 0, seen: true, asks: asking, picked: stillBusy ? picked : [] }), left);
  else if (busy) listenOff = setTimeout(() => showListening({ listening: false, working: false, seen: true, asks: asking }), busyLeft);
}
let statusRead = 0;
async function refreshListening() {
  if ($('listen').hidden || document.hidden) return;
  // The same read carries the Auto mode switch, so every open window follows the server (followAuto, D-88).
  const sequence = ++statusRead;
  const started = performance.now();
  try {
    const a = await api('GET', '/api/agent');
    if (sequence !== statusRead) return;
    const took = performance.now() - started;
    const left = Math.max(0, a.listening_ms - took);
    const busyLeft = Math.max(0, (a.working_ms || 0) - took);
    showListening({ ...a, listening: a.listening && left > 0, listening_ms: left, working: Boolean(a.working) && busyLeft > 0, working_ms: busyLeft });
    followAuto(a.auto_mode);
  } catch { /* the last answer expires on its own */ }
}
setInterval(refreshListening, LISTEN_EVERY_MS);
document.addEventListener('visibilitychange', refreshListening);
// A phone has no hover, and there the status is its dot alone (D-174): a tap on it opens its tip and the next tap
// anywhere closes it (theme.css .listen.tip-open, F195). Pointer events reach every element on every phone, while an
// iPhone gives a tap on this element no hover and no focus. A mouse keeps its hover.
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const l = $('listen');
  l.classList.toggle('tip-open', Boolean(e.target.closest('#listen')) && !l.classList.contains('tip-open'));
}, true);

// The right side of the top bar holds the Pronunciation dictionary button (D-174), the status, the Auto mode switch and
// the account icon (D-87: the balances live on the membership card). It must never run under the tab pill. The owner's
// bar is the tightest, so where it does not fit beside the pill things give way, in the order of FIT_STEPS: the
// status's full words to its short words, then to its dot alone (the words stay in its tip), then the button's words to
// "Pronunciations". On a window too narrow even for that (never at 1280 or 1440) the tab pill scrolls, as it does on a
// phone. The words "Auto mode" never leave the switch (D-84). Someone with no switch (an editor) is never touched.
function fitTopBar() {
  const bar = document.querySelector('.topbar');
  bar.classList.remove(...FIT_STEPS);
  if ($('auto').hidden && !customerAccount) return; // a Make ad owner has no switch but a full bar
  const fits = () => {
    // The leftmost thing on the right side: the Pronunciation dictionary button (D-174), or the status without it.
    const first = [...document.querySelector('.top-right').children].find((e) => e.getBoundingClientRect().width > 0) || $('listen');
    const l = first.getBoundingClientRect(); const t = document.querySelector('.tabs').getBoundingClientRect();
    // A phone puts the tabs on a row of their own: then the right side only has to fit beside the logo.
    if (t.top >= l.bottom - 1) return l.left >= document.querySelector('.logo').getBoundingClientRect().right + 8 && document.querySelector('.top-right').getBoundingClientRect().right <= window.innerWidth + 0.5;
    return l.left >= t.right + 8;
  };
  for (const step of FIT_STEPS) {
    if (fits()) return;
    bar.classList.add(step);
  }
  revealActiveTab(); // the pill scrolls now, so the open tab is brought into view
}
window.addEventListener('resize', fitTopBar);
document.fonts?.ready.then(fitTopBar);

// ---- A customer's account: subscription, their own keys, connecting their AI assistant ----
let customerAccount = null;
let teamMember = null; // a team member's {owner_email, in_seat, reason} (PRD create-studio-team-seats); null for everyone else
const PAID_TEXT = { active: 'Active', trialing: 'Trial' };
// Setup is Brand, Key and Create (D-165). Someone who started it is done at its end; a customer from before it is done
// with a KIE key (it makes every model), so they are never sent through it. Connecting the
// AI is no longer a setup step: the Plan tab asks for it where it is needed.
// The OpenAI and ElevenLabs keys are optional: GPT images run through KIE without an OpenAI key.
// A member who asked for their free ad has done setup for now: they come back to the keys when the free credits end.
let freeState = null;
let setupState = null;
const setupDone = () => Boolean(customerAccount) && setupFinished(setupState, customerAccount, freeState);
const setup = new Setup($('setup'), {
  getAccount: () => customerAccount,
  setAccount: (a) => { customerAccount = { ...customerAccount, ...a }; showAccount(); refreshBalance(); },
  getSetup: () => setupState,
  setSetup: (s) => { setupState = s; showAccount(); },
  onFinish: () => { setTab('image'); composer.editor.focus(); firstTerms(); }, // then How billing works, in house (r2)
  // Setup closed over Home: the landing message held back while it was open goes in the box now (round 9 R6, b).
  onClose: () => { tour.poll(); if (tab === 'home' && homeTab) { if (!homeTab.chatId) homeTab.empty(); homeTab.carryGuest(); } },
  getFree: () => freeState,
  onFreeStarted: (out) => {
    freeState = { offer: false, paused: false, free_ad: { id: out.id, plan_id: out.plan_id, driver: out.driver, status: 'writing' } };
    document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: `#plan/${out.plan_id}` } }));
  },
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
  try { await tour.replay(); } catch (e) { toast(e.message, null, null, { error: true }); }
});
// ---- Plans, the offer and packs (PRD create-studio-pricing-tiers §9.7) ----
// A customer's plan shows on the membership card and in Settings. A Starter gets an Upgrade row, a Pro tag on the Auto
// switch, the ads meter in Video Editing, and the offer: when out of ads (a 402 from Make ads, opening Video Editing,
// or the agent's link to /app#offer) it shows Pro on their interval and, behind a link, the two packs; #upgrade shows
// Pro alone. Each button asks the Worker for its Whop link and opens it in a new tab; coming back reads Whop again.
let billingPending = false;
// The plan's name: Starter, Pro or Scale (/api/me's account.plan is the plan family, worker/plan-config.js).
const planName = (a) => (a?.plan === 'starter' ? 'Starter' : a?.plan === 'scale' ? 'Scale' : 'Pro');
const planWords = (a) => (!a?.plan ? '' : `${planName(a)}${a.billing?.interval ? ` (${a.billing.interval === 'year' ? 'yearly' : 'monthly'})` : ''}`);
// The upgrades the server words (worker/billing.js upgradeChoices): a new-plan member's, Pro and Scale for a Starter,
// Scale for a Pro.
const upgradeList = (a) => a?.billing?.upgrades || [];
function showPlan() {
  const a = customerAccount;
  const starter = a?.plan === 'starter';
  $('acct-plan').hidden = !a?.plan;
  $('acct-plan').textContent = a?.plan ? planName(a) : '';
  $('acct-upgrade').hidden = !(a?.paid && (starter || upgradeList(a).length));
  $('auto-mode').toggleAttribute('data-pro', starter); // the Pro tag (theme.css), drawn so the switch's words stay "Auto mode"
  editTab?.showAds();
}
// What the offer shows. 'offer': out of ads (or asking for more than are left); 'upgrade': Pro alone. A Starter still on
// the trial is asked whether to switch, and told that buying Pro ends the trial now (Christian, 2026-11-24: the upgrade
// plans have no trial, and worker/whop.js endSuperseded ends the Starter trial so it never bills).
function offerContent(a, mode) {
  const c = baseOffer(a, mode);
  if (mode !== 'upgrade' || a.status !== 'trialing') return c;
  // Said plainly: the card is charged now, not when the trial would have ended. With two plans to pick from the price is on
  // each card, so the note says it once for whichever is picked.
  if (c.more?.length) return { ...c, title: 'Would you like to switch plans?', note: 'Your trial ends now. You are charged the price shown today.' };
  return { ...c, title: c.item.startsWith('scale') ? 'Would you like to switch to Scale?' : 'Would you like to switch to Pro?', then: c.pay ? `Your trial ends now. You are charged ${c.pay} today.` : 'Your trial ends now. You are charged today.' };
}
function baseOffer(a, mode) {
  const ads = a.billing?.ads;
  const usedUp = Boolean(ads) && ads.used >= ads.limit;
  const yearly = a.billing?.interval === 'year';
  const ups = upgradeList(a);
  const title = mode !== 'upgrade' ? (usedUp ? `You've used your ${ads.limit} ads this month.` : 'That is more ads than you have left this month.')
    : ups.length > 1 ? 'Upgrade your plan' : ups[0]?.plan === 'scale' ? 'Upgrade to Scale' : 'Upgrade to Pro';
  if (ups.length) return { title, ...upgradeOffer(ups[0]), more: ups.slice(1).map(upgradeOffer) };
  if (yearly) return { title, item: 'pro_year_offer', line: 'Upgrade to Pro for <b>$66</b>', then: 'Covers your first Pro year, then $474.50 a year. Unlimited ads, Auto mode and a team seat.', pay: '$66.00' };
  // The first-month code only for a paid month (worker/billing.js periodPaid, code_ok); otherwise Pro at full price.
  if (usedUp && mode !== 'upgrade' && a.billing?.code_ok) return { title, item: 'pro_month_offer', line: 'Upgrade to Pro for <b>$39.95</b> your first month', then: 'Then $49.95 a month. Unlimited ads, Auto mode and a team seat.', pay: '$39.95' };
  return { title, item: 'pro_month', line: 'Upgrade to Pro for <b>$49.95</b> a month', then: 'Unlimited ads, Auto mode and a team seat.', pay: '$49.95' };
}
// One upgrade when the server words it (worker/billing.js upgradeChoices): {item, plan, interval, price, now}. A paid
// period pays only the difference now (now, a code on Whop) and the plan's price from its first renewal; a trial pays the
// full price (now equals price). No ads number means unlimited ads.
function upgradeOffer(up) {
  const price = `$${Number(up.price).toFixed(2)}`;
  const now = `$${Number(up.now).toFixed(2)}`;
  const n = Number(up.ads_a_month);
  const scale = up.plan === 'scale';
  const gets = scale ? 'Unlimited ads, Auto mode and 3 team seats.' : up.ads_a_month == null ? 'Unlimited ads, Auto mode and a team seat.' : `${n} finished ads a month, Auto mode and a team seat.`;
  const name = scale ? 'Scale' : 'Pro';
  if (Number(up.now) < Number(up.price)) {
    return { item: up.item, button: `Upgrade to ${name}`, line: `Upgrade to ${name} for <b>${now}</b> today`, then: up.interval === 'year' ? `You only pay the difference now. Then ${price} a year. ${gets}` : `You only pay the difference now. Then ${price} a month. ${gets}`, pay: now };
  }
  return { item: up.item, button: `Upgrade to ${name}`, line: up.interval === 'year' ? `Upgrade to ${name} for <b>${price}</b> a year` : `Upgrade to ${name} for <b>${price}</b> a month`, then: gets, pay: now };
}
function openOffer(mode = 'offer') {
  const a = customerAccount;
  if (!a || !a.paid || (a.plan !== 'starter' && !upgradeList(a).length)) return;
  if (a.plan !== 'starter') mode = 'upgrade';
  const c = offerContent(a, mode);
  $('of-title').textContent = c.title;
  $('of-line').innerHTML = c.line;
  $('of-then').textContent = c.then;
  $('of-go').dataset.buy = c.item;
  $('of-go').textContent = c.button || 'Upgrade to Pro';
  // A second choice (Scale for a Starter) is its own card under the first, with its own button.
  $('of-more').replaceChildren(...(c.more || []).map(moreCard));
  $('of-more').hidden = !c.more?.length;
  $('of-trial').textContent = c.note || '';
  $('of-trial').hidden = !c.note;
  const packs = mode !== 'upgrade';
  // The ads a month this plan really gives, never a fixed number (a Starter gets 30, an older plan 40).
  const ads = a.billing?.ads;
  $('of-note').textContent = ads?.limit ? `Extra ads never expire. Your ${ads.limit} come back on the 1st.` : 'Extra ads never expire.';
  $('of-alt').hidden = !packs; $('of-note').hidden = !packs;
  $('of-alt').setAttribute('aria-expanded', 'false'); $('of-packs').hidden = true;
  $('offer-modal').hidden = false;
  $('of-go').focus();
}
function moreCard(m) {
  const card = document.createElement('div'); card.className = 'of-offer';
  const line = document.createElement('p'); line.className = 'of-line'; line.innerHTML = m.line;
  const then = document.createElement('p'); then.className = 'of-then'; then.textContent = m.then;
  const go = document.createElement('button'); go.type = 'button'; go.className = 'pill-btn ghost of-go'; go.textContent = m.button;
  go.addEventListener('click', () => buy(m.item));
  card.append(line, then, go);
  return card;
}
const closeOffer = () => { $('offer-modal').hidden = true; };
// Settings is a page in the workspace (round 7, W11), so a plan window opened from it leaves the page where it is and
// closing that window shows the page again by itself; nothing is hidden or brought back.
const dismissOffer = () => closeOffer();
$('of-close').addEventListener('click', dismissOffer);
$('offer-modal').addEventListener('click', (e) => { if (e.target === $('offer-modal')) dismissOffer(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('offer-modal').hidden) dismissOffer(); });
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
  } catch (e) { tab?.close(); toast(e.message, null, null, { error: true }); }
}
// #of-go gets its data-buy only when the offer opens, so it is named here too: a [data-buy] match at load missed it,
// and the main Upgrade button did nothing from 2026-11-16 to 2026-11-24.
for (const b of document.querySelectorAll('#offer-modal [data-buy], #of-go')) b.addEventListener('click', () => buy(b.dataset.buy));
// After Whop was read again: a new plan or new pack ads close the offer and say so.
function afterBilling(before) {
  const a = customerAccount;
  if (!before || !a) return;
  const RANK = { starter: 0, pro: 1, scale: 2 };
  const upgraded = Boolean(a.plan) && (RANK[a.plan] ?? 0) > (RANK[before.plan] ?? 0);
  const added = (a.billing?.ads?.packs_left || 0) > (before.billing?.ads?.packs_left || 0);
  if (!upgraded && !added) return;
  billingPending = false; closeOffer();
  if (upgraded) showPlanDone(upgradeDone(a)); else toast('Your extra ads are added.');
}
// /app#offer and #upgrade (the agent's links) open the offer; #upgraded and #ads-added (Whop's return) read Whop again.
// #team is Whop's return after the bank's check on Add a seat (the seat plan's redirect_url, PRD create-studio-team-seats
// §9.4): Whop is read again, then the Team window opens, which reads the team again so the new seat shows. It is only
// ever called for a customer, the account owner; anyone else's #team names no tab and changes nothing.
async function billingAddress() {
  const h = location.hash.slice(1);
  // #billing and #billing-card: usage billing's returns (web/usage-tab.js), Settings' Rendr Dollars or Pay now.
  if (h === 'billing' || h === 'billing-card') { history.replaceState(null, '', `#${tab}`); await usageHash(h, openSettings); return; }
  // #billing-terms: the link the member's AI sends before their first paid step opens How billing works (r2 billing).
  if (h === 'billing-terms') { history.replaceState(null, '', `#${tab}`); await openTerms(); return; }
  // #dispute: the offer email's link and the gate's hash (worker/disputes.js) bring the dispute banner into view.
  if (h === 'dispute') { history.replaceState(null, '', `#${tab}`); showDisputeBanner(); return; }
  // #rd-pack: the return from a Rendr Dollar pack's checkout (web/packs-ui.js), with ?payment_id= from Whop.
  if (h === 'rd-pack') { await packReturn(tab); document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: '#usage' } })); return; }
  if (!['offer', 'upgrade', 'upgraded', 'ads-added', 'team'].includes(h)) return;
  history.replaceState(null, '', `#${tab}`);
  if (h === 'offer' || h === 'upgrade') { openOffer(h); return; }
  if (h === 'team') {
    try { const me = await api('GET', '/api/me?refresh=billing'); if (me.account) customerAccount = me.account; } catch {}
    await openTeam();
    return;
  }
  try {
    const me = await api('GET', '/api/me?refresh=billing');
    if (!me.account) return;
    customerAccount = me.account; showAccount();
    // Says only what the account shows now; otherwise the next return to this tab reads Whop again.
    const done = h === 'upgraded' ? Boolean(me.account.plan) && me.account.plan !== 'starter' : (me.account.billing?.ads?.packs_left || 0) > 0;
    billingPending = !done;
    if (done && h === 'upgraded') { await showPlanDone(upgradeDone(me.account)); return; }
    toast(done ? 'Your extra ads are added.' : 'Whop is still confirming your payment. It shows here in a minute.');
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
  const state = planStateLine(a); // a trial, or a move down: say when it ends and what the plan then costs (F154)
  $('sub-line').innerHTML = state ? `${state}${manage}` : `Subscription: ${paused ? 'Paused' : PAID_TEXT[a.status] || 'Not active'}${planWords(a) ? `, ${planWords(a)}` : ''}.${renews}${manage}`;
  const starter = a.billing?.starter_offer || null;
  $('sub-resume').hidden = !paused;
  $('sub-starter').hidden = !starter;
  if (starter) $('sub-starter').href = starter;
  const sw = a.billing?.switch || null;
  const switching = sw?.pending?.status === 'pending';
  $('sub-cancel').hidden = !(a.manage_url && ['active', 'trialing'].includes(a.status) && (!a.cancel_at_period_end || switching));
  $('sub-actions').hidden = $('sub-resume').hidden && $('sub-starter').hidden && $('sub-cancel').hidden;
  showPlan();
  showPlanRow(a);
  $('kie-last4').textContent = a.kie_key_last4 ? `saved, ends in ${a.kie_key_last4}` : 'not saved yet';
  $('openai-last4').textContent = a.openai_key_last4 ? `saved, ends in ${a.openai_key_last4}` : 'not saved yet';
  $('elevenlabs-last4').textContent = a.elevenlabs_key_last4 ? `saved, ends in ${a.elevenlabs_key_last4}` : 'not saved yet';
  // An in-house account's flags are Rendr's keys (rendr_keys, worker/keys.js savedKeys).
  const k = keyFlags(a);
  composer.setHasOpenAI(k.openai);
  // Which makers the person has, so each clip shows the price of where it will run (pickProvider).
  composer.setMakers({ kie: k.kie, ...(k.inhouse ? { inhouse: true } : {}) });
  // No KIE key of their own: every model shows greyed, with the key pop-up (PRD trial-growth-free-first-ad §9.10).
  composer.setNeedsKey(!k.kie);
  for (const b of document.querySelectorAll('[data-remove]')) b.hidden = !a[`${b.dataset.remove}_key_last4`];
  // In house, Rendr runs every model: no API keys button (go-live, PRD inhouse-go-live §9.5).
  $('open-keys').hidden = isInHouse(a);
  showDockExtras(document, a); // the dock's Usage and Top up: in-house accounts only (web/dock-extra.js)
  $('settings-keys').hidden = isInHouse(a); // the Settings page keeps the same rule (round 7, W11)
  $('sub-banner').hidden = a.paid;
  showEarnStrip();
  // Whop keeps a browser signed in to one account, so a customer who paid with another email lands on the account
  // without the plan. The banner names the email they are logged in as and offers the switch sign-in.
  const who = document.createElement('span'); who.textContent = myEmail;
  const other = ` You're logged in as ${who.innerHTML || 'this account'}. Paid with a different email? <a href="/auth/whop/start?switch=1">Log in with that email</a>.`;
  if (!a.paid) $('sub-banner').innerHTML = `Your Rendr subscription isn't active, so you can view and download your work but not make anything new.${manage}${other}`;
  showComeBack(a);
  const video = window.CS_CONFIG?.keysVideoUrl;
  if (video) { $('keys-video').href = video; $('keys-video').hidden = false; }
  $('settings-connect').hidden = a.claude_connected == null;
  $('settings-higgsfield').hidden = a.claude_connected == null;
  $('keys-higgsfield').hidden = a.claude_connected == null;
  // Green only when their AI has a grant and used Rendr this week; a grant left behind by a connector removed in the AI
  // app is red, with a line that says what to do (aiConnection, web/assistants.js).
  const ai = aiConnection(a);
  // A member who chose Rendr's AI in setup has no AI of their own to connect: the badge says what they chose (F187).
  const rendrAi = ai !== 'on' && setupState?.connect_choice === 'rendr_ai';
  $('claude-state').textContent = ai === 'on' ? 'Connected' : rendrAi ? "Rendr's AI" : ai === 'quiet' ? 'Not seen this week' : 'Not connected yet';
  $('claude-state').classList.toggle('on', ai === 'on');
  $('claude-state').classList.toggle('off', ai !== 'on');
  if (rendrAi) { $('claude-state').classList.add('on'); $('claude-state').classList.remove('off'); } // green when connected, red when not (theme.css, R2 polish)
  $('claude-quiet').hidden = ai !== 'quiet';
  $('claude-toggle').textContent = ai === 'on' || rendrAi ? 'Manage' : 'Connect your AI';
  $('settings-meta').hidden = a.claude_connected == null;
  if (!assistantsDrawn) { renderAssistants($('settings-asst')); renderHiggsfield($('settings-higgs')); assistantsDrawn = true; }
  // A waiting box can open this person's own chat app, when they have no chat yet (web/shared/waiting.js).
  setAgentApps(a.agent_apps);
  // A customer who skipped setup gets back to it from their membership card.
  $('acct-setup').hidden = setupDone();
}
// Settings is a page in the workspace (round 7, W11): the menu's button, the dock's item and #settings all open its tab, and
// setTab reads the account and the charges into it (the work the panel did on open).
const videoProtection = videoProtectionSetting($('settings-privacy'), $('privacy-walkthrough'), api);
function openSettings() { setCard(false); setTab('settings'); }
$('open-settings').addEventListener('click', openSettings);
// Team (web/team.js), its own window from the Team row on the membership card (Christian, 2026-12-03): the account
// owner's seats, invites and members, read again on every open. Only a customer, the owner, has the row.
const team = new Team({ onUpgrade: () => { closeTeam(); openOffer('upgrade'); } });
function openTeam() { if (!customerAccount) return; setCard(false); $('team-modal').hidden = false; team.msg(''); return team.load(); }
const closeTeam = () => { $('team-modal').hidden = true; };
$('open-team').addEventListener('click', openTeam);
for (const id of ['team-close', 'team-x']) $(id).addEventListener('click', closeTeam);
$('team-modal').addEventListener('click', (e) => { if (e.target === $('team-modal')) closeTeam(); });
// A team member's card, Settings and banner (PRD create-studio-team-seats §9.8). The card names the owner where the plan
// would be; Settings keeps only connecting their own AI assistant (they sign in on the connector's page with their team
// email and password, so its steps say that instead of Whop); out of their seat, the banner says why and who can fix it,
// with no link to manage or switch a plan.
function showMember(account) {
  teamMember = account?.team || teamMember;
  for (const id of ['open-keys', 'settings-keys', 'open-team', 'open-affiliate', 'acct-upgrade', 'acct-setup', 'plan-row', 'sub-actions', 'settings-more', 'settings-meta', 'acct-openai-row', 'earn-strip', 'sub-choices']) $(id).hidden = true;
  $('acct-plan').innerHTML = memberPlanHTML(teamMember);
  $('acct-plan').hidden = !teamMember;
  const out = Boolean(teamMember && !teamMember.in_seat);
  if (out) $('sub-banner').textContent = teamLockedText(teamMember);
  $('sub-banner').hidden = !out;
  if (!assistantsDrawn) { renderAssistants($('settings-asst'), location.origin, { member: true }); renderHiggsfield($('settings-higgs')); assistantsDrawn = true; }
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !$('replace-modal').hidden || $('privacy-walkthrough').open) return;
  if (!$('keys-modal').hidden) closeKeys();
  else if (!$('team-modal').hidden) closeTeam();
});
$('settings-form').addEventListener('submit', (e) => e.preventDefault());

// ---- Change plan (PRD create-studio-switch-to-starter; worker/switch.js) ----
// Settings shows the plan and Change plan. A Pro or Scale opens the picker: their plan and each plan below it (Scale:
// Pro and Starter). A lower plan, confirmed, keeps theirs until the period paid for ends and then starts on their card by
// itself at the lower price, with nothing charged now; Keep undoes it until then. A Starter gets the upgrade offer. A
// plan that stopped paying gets Reinstate and Switch in the banner, one click on the saved card.
// In UTC, like the Worker's own sentences (worker/retention.js day()), so the success view's "Starts" line and the
// sentence under it never name two different days for one period end.
const planDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const planMoney = (n) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
const perText = (price, interval) => (interval === 'year' ? `${planMoney(price)} a year` : `${planMoney(price)} a month`);
// The plan card (Christian, 2026-12-11): the plan's name big, how it is billed and Change plan. The pricing breakdown that used to
// sit under it is gone from Settings (the pricing page and the trial window still draw it from web/shared/plan-table.js).
function showPlanRow(a) {
  const sw = a.billing?.switch || null;
  const row = $('plan-row');
  row.hidden = !a.plan || !a.billing;
  if (row.hidden) return;
  const pending = sw?.pending || null;
  const name = planName(a);
  $('plan-change').hidden = !(a.paid && (a.plan === 'starter' || sw?.eligible));
  $('plan-keep').hidden = pending?.status !== 'pending';
  $('plan-keep').textContent = keepLabel(a);
  $('plan-start').hidden = !(pending?.status === 'failed' && sw.checkout_url);
  if (pending?.status === 'failed' && sw.checkout_url) $('plan-start').href = sw.checkout_url;
  $('plan-start').onclick = async (e) => { e.preventDefault(); if (await termsFirst() && $('plan-start').href) window.open($('plan-start').href, '_blank', 'noopener'); };
  const lower = pending?.to_plan === 'pro' ? 'Pro' : 'Starter';
  $('plan-keep').textContent = name === 'Scale' ? 'Keep Scale' : 'Keep Pro'; // the plan they have, not always Pro
  $('plan-start').textContent = lower === 'Pro' ? 'Start Pro' : 'Start Starter'; // the plan waiting to start
  if (pending?.status === 'pending' || pending?.status === 'charging') $('plan-line').textContent = pending.ends_at ? `Switching to ${lower} on ${planDay(pending.ends_at)}` : `Switching to ${lower}`;
  else if (pending?.status === 'failed') $('plan-line').textContent = `${lower} didn't start: ${pending.failed_reason}.`;
  else $('plan-line').textContent = '';
  $('plan-name').textContent = name;
  $('plan-billing').textContent = planBilling(a);
  row.dataset.plan = name;
}
let cp = null;
const PLAN_NAME = { starter: 'Starter', pro: 'Pro', scale: 'Scale' };
// What a plan card says it gets: its ads a month (null is unlimited), Auto mode and team members on Pro and Scale.
function planWhat(plan, ads) {
  if (plan === 'scale') return 'Unlimited finished ads, Auto mode and 3 team members';
  if (plan === 'pro') return ads == null ? 'Unlimited finished ads, Auto mode and 1 team member' : `${ads} finished ads a month, Auto mode and 1 team member`;
  return `${ads ?? 40} finished ads a month`;
}
// One card of the picker: the member's own plan, tagged, or a plan below it with its Switch button.
function planCard(plan, price, interval, ads, own) {
  const card = document.createElement('div'); card.className = own ? 'cp-opt own' : 'cp-opt'; card.id = `cp-${plan}`;
  const name = document.createElement('div'); name.className = 'cp-name'; name.textContent = PLAN_NAME[plan];
  // The price is the loudest line of a card: the amount big, "a month" small beside it (the same text as before).
  const p = document.createElement('div'); p.className = 'cp-price'; p.id = `cp-${plan}-price`;
  if (price) {
    const amt = document.createElement('span'); amt.className = 'cp-amt'; amt.textContent = planMoney(price);
    const per = document.createElement('span'); per.className = 'cp-per'; per.textContent = interval === 'year' ? 'a year' : 'a month';
    p.append(amt, ' ', per);
  }
  const what = document.createElement('div'); what.className = 'cp-what'; what.textContent = planWhat(plan, ads);
  card.append(name, p, what);
  if (own) { const tag = document.createElement('div'); tag.className = 'cp-tag'; tag.id = `cp-${plan}-tag`; tag.textContent = 'Your plan'; card.prepend(tag); return card; }
  const b = document.createElement('button'); b.type = 'button'; b.className = 'pill-btn primary'; b.id = `cp-pick-${plan}`;
  b.textContent = plan === 'pro' ? 'Switch to Pro' : 'Switch to Starter';
  b.disabled = Boolean(cp.busy);
  b.addEventListener('click', () => { if (!cp) return; cp.to = plan; cp.step = 'confirm'; cp.msg = ''; drawPlanPicker(); $('cp-yes').focus(); });
  card.append(b);
  return card;
}
function drawPlanPicker() {
  const done = cp.step === 'done';
  $('cp-done').hidden = !done;
  $('cp-title').hidden = done;
  if (done) {
    for (const id of ['cp-opts', 'cp-line', 'cp-actions', 'cp-close']) $(id).hidden = true;
    $('cp-msg').textContent = '';
    $('cp-done-title').textContent = cp.done.title;
    $('cp-done-when').textContent = cp.done.when || '';
    $('cp-done-when').hidden = !cp.done.when;
    $('cp-done-line').textContent = cp.done.line || '';
    return;
  }
  const v = cp.view;
  const confirm = cp.step === 'confirm';
  const own = v.current.plan === 'scale' ? 'scale' : 'pro';
  const choices = v.eligible ? (v.choices || []) : [];
  const pick = choices.find((x) => x.plan === cp.to) || choices[choices.length - 1] || null;
  const toName = pick?.plan === 'pro' ? 'Pro' : 'Starter';
  const fromName = PLAN_NAME[own];
  $('cp-title').textContent = confirm ? (toName === 'Pro' ? 'Switch to Pro?' : 'Switch to Starter?') : 'Change plan';
  $('cp-opts').hidden = confirm;
  $('cp-line').hidden = !confirm;
  $('cp-actions').hidden = !confirm;
  $('cp-close').hidden = confirm;
  // Lowest first, the member's own plan last.
  const cards = [...choices].reverse().map((x) => planCard(x.plan, x.price, x.interval, x.ads_a_month, false));
  cards.push(planCard(own, v.current.price, v.current.interval, customerAccount?.limits?.ads_a_month ?? null, true));
  $('cp-opts').replaceChildren(...cards);
  $('cp-opts').dataset.count = String(cards.length);
  $('cp-yes').textContent = toName === 'Pro' ? 'Switch to Pro' : 'Switch to Starter';
  $('cp-no').textContent = own === 'scale' ? 'Keep Scale' : 'Keep Pro';
  if (confirm && pick) {
    const until = v.current.ends_at ? planDay(v.current.ends_at) : 'your plan renews';
    const last4 = v.card?.last4;
    const yearly = pick.interval === 'year';
    const price = planMoney(pick.price);
    $('cp-line').textContent = last4
      ? (yearly ? `You keep ${fromName} until ${until}. Then ${toName} starts at ${price} a year on your card ending in ${last4}. You can switch back before then.` : `You keep ${fromName} until ${until}. Then ${toName} starts at ${price} a month on your card ending in ${last4}. You can switch back before then.`)
      : (yearly ? `You keep ${fromName} until ${until}. Then ${toName} starts at ${price} a year on your card. You can switch back before then.` : `You keep ${fromName} until ${until}. Then ${toName} starts at ${price} a month on your card. You can switch back before then.`);
  }
  $('cp-msg').textContent = cp.msg || '';
  for (const id of ['cp-yes', 'cp-no']) $(id).disabled = Boolean(cp.busy);
}
async function openPlanPicker() {
  const a = customerAccount;
  if (!a) return;
  if (a.plan === 'starter') { openOffer('upgrade'); return; }
  $('plan-change').disabled = true;
  try { cp = { view: await api('GET', '/api/billing/switch'), step: 'pick', busy: false, msg: '' }; } catch (e) { toast(e.message, null, null, { error: true }); return; } finally { $('plan-change').disabled = false; }
  $('plan-modal').hidden = false;
  drawPlanPicker();
  ($('cp-opts').querySelector('button') || $('cp-close')).focus();
}
const closePlanPicker = () => { $('plan-modal').hidden = true; cp = null; };
// A billing change that went through, shown big in the plan pop-up instead of a toast: a check, the title, when it
// starts, the Worker's own sentence and Done (Christian, 2026-12-05). Reads the account again behind it.
async function showPlanDone(done) {
  closeCancel();
  cp = { view: cp?.view || null, step: 'done', busy: false, msg: '', done };
  $('plan-modal').hidden = false;
  drawPlanPicker();
  $('cp-done-ok').focus();
  try { const me = await api('GET', '/api/me?refresh=billing'); if (me.account) { customerAccount = me.account; showAccount(); } } catch {}
}
function planDoneOf(body, r) {
  const a = customerAccount;
  const own = PLAN_NAME[a?.plan] || 'Pro';
  if (body.action === 'switch') {
    const to = PLAN_NAME[body.to] || 'Starter';
    const end = cp?.view?.current?.ends_at || a?.current_period_end;
    return { title: `You're switching to ${to}`, when: end ? `Starts ${planDay(end)}` : '', line: r.message };
  }
  if (body.action === 'keep' || body.action === 'accept') return { title: `You're staying on ${own}`, when: '', line: r.message };
  // Pause, Resume, Cancel and Cancel while switching confirm the same big way (R25, Christian 2026-12-07).
  if (body.action === 'pause') return { title: 'Your plan is paused', when: '', line: r.message };
  if (body.action === 'resume') return { title: 'Your plan is back on', when: '', line: r.message };
  if (body.action === 'cancel' || body.action === 'drop') return { title: 'Your plan is cancelled', when: '', line: r.message };
  return null;
}
// An upgrade back from Whop (the offer's "Would you like to switch to Pro?", or Scale) confirms the same big way: the
// new plan and what it gets, the plan cards' own words (planWhat).
function upgradeDone(a) {
  return { title: `You're on ${PLAN_NAME[a?.plan] || 'Pro'} now`, when: '', line: planWhat(a?.plan, a?.limits?.ads_a_month ?? null) };
}
async function switchPost(body, { from } = {}) {
  try {
    const r = await api('POST', '/api/billing/switch', body);
    const done = planDoneOf(body, r);
    if (done) { await showPlanDone(done); return; }
    closePlanPicker();
    await afterPlanChange(r.message);
  } catch (e) {
    if (from === 'picker' && cp) { cp.busy = false; cp.msg = e.message; drawPlanPicker(); } else toast(e.message, null, null, { error: true });
  }
}
$('plan-change').addEventListener('click', openPlanPicker);
$('cp-yes').addEventListener('click', () => { if (!cp || cp.busy) return; cp.busy = true; drawPlanPicker(); switchPost({ action: 'switch', to: cp.to || 'starter' }, { from: 'picker' }); });
$('cp-no').addEventListener('click', () => { closePlanPicker(); toast('Your plan stays as it is.'); });
$('cp-close').addEventListener('click', closePlanPicker);
$('cp-done-ok').addEventListener('click', closePlanPicker);
$('plan-modal').addEventListener('click', (e) => { if (e.target === $('plan-modal') && !cp?.busy) closePlanPicker(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('plan-modal').hidden && !cp?.busy) closePlanPicker(); });
$('plan-keep').addEventListener('click', async () => {
  $('plan-keep').disabled = true;
  await switchPost({ action: 'keep' });
  $('plan-keep').disabled = false;
});

// A plan that stopped paying: the banner's two buttons (own plan first). Each charges the saved card on that plan with no
// trial (POST /api/billing/reinstate {tier}); without a card, or when the card fails, the button becomes Whop's checkout.
let comeBack = { busy: false, urls: {}, labels: {}, msg: '' };
function showComeBack(a) {
  const box = $('sub-choices');
  const choices = !a.paid && !a.locked ? a.billing?.ended?.choices || [] : [];
  box.hidden = !choices.length;
  if (!choices.length) { box.replaceChildren(); return; }
  box.replaceChildren(...choices.map((c, i) => {
    const wrap = document.createElement('span'); wrap.className = 'sub-choice';
    const url = comeBack.urls[c.tier] || (c.one_click === false ? c.checkout_url : null);
    const b = document.createElement(url ? 'a' : 'button');
    b.className = `pill-btn${i === 0 ? ' primary' : ''}`;
    if (url) { b.href = url; b.addEventListener('click', async (e) => { e.preventDefault(); if (await termsFirst()) location.href = url; }); } else { b.type = 'button'; b.disabled = comeBack.busy; b.addEventListener('click', () => comeBackPost(c.tier)); }
    b.dataset.tier = c.tier;
    b.textContent = comeBack.labels[c.tier] || c.label;
    const price = document.createElement('span'); price.className = 'sub-price'; price.textContent = perText(c.price, c.interval);
    wrap.append(b, price);
    return wrap;
  }), ...(comeBack.msg ? [Object.assign(document.createElement('span'), { className: 'sub-price', textContent: comeBack.msg })] : []));
}
async function comeBackPost(tier) {
  if (comeBack.busy) return;
  comeBack = { ...comeBack, busy: true, msg: 'Starting your plan…' }; showComeBack(customerAccount);
  try {
    const r = await api('POST', '/api/billing/reinstate', { tier });
    if (r.redirect_url) { location.href = r.redirect_url; return; }
    if (r.pending) {
      comeBack.msg = r.message; showComeBack(customerAccount);
      for (let i = 0; i < 20; i++) {
        await new Promise((res) => setTimeout(res, 3000));
        try { const me = await api('GET', '/api/me?refresh=billing'); if (me.account?.paid) { location.reload(); return; } } catch {}
      }
      comeBack = { ...comeBack, busy: false, msg: 'Your payment is still going through. Refresh this page in a minute.' }; showComeBack(customerAccount);
      return;
    }
    location.reload();
  } catch (e) {
    if (e.code === 'not_locked') { location.reload(); return; }
    if ((e.code === 'card_declined' || e.code === 'no_one_click') && e.data?.checkout_url) {
      comeBack.urls = { ...comeBack.urls, [tier]: e.data.checkout_url };
      if (e.code === 'card_declined') comeBack.labels = { ...comeBack.labels, [tier]: 'Use another card' };
    }
    comeBack = { ...comeBack, busy: false, msg: e.message }; showComeBack(customerAccount);
  }
}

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
  fillPoints($('cx-points'), step.points);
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
  try { cx = { flow: await api('GET', '/api/billing/cancel'), at: -1 }; } catch (e) { toast(e.message, null, null, { error: true }); return; }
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
  try {
    const r = await api('POST', '/api/billing/cancel', body);
    // A trial just cancelled is locked at once: the lock screen replaces the studio.
    if (r.locked) { closeCancel(); const me = await api('GET', '/api/me?refresh=billing'); if (me.account?.locked) { showLock(me.account.locked); return; } }
    await showPlanDone(planDoneOf(body, r));
  } catch (e) { $('cx-msg').textContent = e.message; cxBusy(false); }
}

// ---- A cancelled trial's lock screen (PRD trial-growth-trial-cancel; worker/retention.js lockView) ----
// Reinstate (big) picks the trial up where it was, or once it is over starts the plan on the saved card; No (small)
// keeps the lock and shows "Everything is locked." with Reinstate still there. Nothing closes it but Reinstate.
function fillPoints(ul, points) {
  ul.replaceChildren(...(points || []).map((p) => { const li = document.createElement('li'); li.textContent = p; return li; }));
  ul.hidden = !points?.length;
}
let lock = null;
// The lock screen's two buttons, [big, second]. A running Pro trial: Reinstate (the trial as it was) and Come back on
// Starter. A trial that is over: its two plans, own first, each one click on the saved card (worker/retention.js).
function lockButtons() {
  const v = lock.view;
  const choices = lock.quote?.choices?.length ? lock.quote.choices : v.choices || [];
  if (v.kind === 'ended' && choices.length) {
    return choices.slice(0, 2).map((c) => ({ tier: c.tier, label: lock.labels[c.tier] || c.label, url: lock.urls[c.tier] || (c.one_click === false ? c.checkout_url : null) }));
  }
  const out = [{ tier: null, label: v.yes, url: null }];
  if (v.kind === 'reinstate' && v.starter) out.push({ tier: 'starter', label: v.starter.yes, url: null, line: v.starter.line });
  return out;
}
function drawLock() {
  const v = lock.view;
  const after = lock.declined && v.after_no;
  const [yes, second] = lockButtons();
  $('lock-title').textContent = after ? v.after_no.title : v.title;
  $('lock-line').textContent = after ? v.after_no.line : (lock.quote?.line || v.line);
  fillPoints($('lock-points'), after ? [] : v.points);
  $('lock-yes').textContent = yes.label;
  $('lock-starter').hidden = !second;
  if (second) $('lock-starter').textContent = second.label;
  $('lock-starter-line').hidden = !(second?.line && !after);
  $('lock-starter-line').textContent = second?.line || '';
  $('lock-no').textContent = v.no;
  $('lock-no').hidden = Boolean(after);
  $('lock-msg').textContent = lock.msg || '';
  for (const id of ['lock-yes', 'lock-starter', 'lock-no']) $(id).disabled = Boolean(lock.busy);
}
function showLock(view) {

  for (const id of ['cancel-modal', 'team-modal', 'plan-modal']) $(id).hidden = true;
  lock = { view, declined: false, busy: false, msg: '', quote: null, urls: {}, labels: {} };
  $('lock-modal').hidden = false;
  drawLock();
  $('lock-yes').focus();
  // A trial that is over: what one click starts (plan, price and card), read from Whop.
  if (view.kind === 'ended') api('GET', '/api/billing/reinstate').then((q) => { if (lock) { lock.quote = q; drawLock(); } }).catch(() => {});
}
async function waitUnlocked() {
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    try { const me = await api('GET', '/api/me?refresh=billing'); if (!me.account?.locked) { location.reload(); return; } } catch {}
  }
  lock.busy = false; lock.msg = 'Your payment is still going through. Refresh this page in a minute.'; drawLock();
}
async function lockGo(btn) {
  if (!lock || lock.busy || !btn) return;
  if (btn.url) { if (await termsFirst()) location.href = btn.url; return; }
  if (!btn.tier && lock.quote && lock.quote.kind === 'ended' && !lock.quote.one_click && lock.quote.checkout_url) { if (await termsFirst()) location.href = lock.quote.checkout_url; return; }
  lock.busy = true; lock.msg = lock.view.kind === 'ended' ? 'Starting your plan…' : 'Bringing it all back…'; drawLock();
  try {
    const r = btn.tier ? await api('POST', '/api/billing/reinstate', { tier: btn.tier }) : await api('POST', '/api/billing/reinstate');
    if (r.redirect_url) { location.href = r.redirect_url; return; }
    if (r.pending) { lock.msg = r.message; drawLock(); await waitUnlocked(); return; }
    location.reload();
  } catch (e) {
    if (e.code === 'not_locked') { location.reload(); return; }
    if (e.code === 'trial_over') { const me = await readMe().catch(() => null); if (me?.account?.locked) { showLock(me.account.locked); lock.msg = e.message; drawLock(); return; } }
    if ((e.code === 'card_declined' || e.code === 'no_one_click') && e.data?.checkout_url) {
      if (btn.tier) {
        lock.urls = { ...lock.urls, [btn.tier]: e.data.checkout_url };
        if (e.code === 'card_declined') lock.labels = { ...lock.labels, [btn.tier]: 'Use another card' };
      } else {
        lock.quote = { ...(lock.quote || {}), kind: 'ended', one_click: false, checkout_url: e.data.checkout_url };
        lock.view = { ...lock.view, yes: e.code === 'card_declined' ? 'Use another card' : lock.view.yes };
      }
    }
    lock.busy = false; lock.msg = e.message; drawLock();
  }
}
$('lock-yes').addEventListener('click', () => { if (lock) lockGo(lockButtons()[0]); });
$('lock-starter').addEventListener('click', () => { if (lock) lockGo(lockButtons()[1]); });
$('lock-no').addEventListener('click', async () => {
  if (!lock || lock.busy) return;
  lock.declined = true; drawLock();
  api('POST', '/api/billing/decline').catch(() => {});
});
$('lock-out').addEventListener('click', async () => { await logout(); location.replace('/login'); });
// Every member who presses Cancel plan goes through the flow (r2 billing, 2026-12-06), a member moving down a plan too:
// the Worker's flow then keeps their plan when they take an offer, and drops the move when they cancel.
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
  try { const r = await api('POST', '/api/billing/resume'); await showPlanDone(planDoneOf({ action: 'resume' }, r)); } catch (e) { toast(e.message, null, null, { error: true }); }
  $('sub-resume').disabled = false;
});

// ---- A customer's API keys: paste to add or replace, Remove to forget one. Only the last 4 characters are ever shown. ----
function openKeys() { setCard(false); showAccount(); keysMsg(''); $('keys-modal').hidden = false; }
const keysMsg = (text, ok = true) => { $('keys-msg').classList.toggle('ok', ok); $('keys-msg').textContent = text; };
$('open-keys').addEventListener('click', openKeys);
$('settings-keys-open').addEventListener('click', openKeys);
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
  if (e.detail?.section !== 'higgsfield') setAsstOpen(true);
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
  $('replace-text').textContent = `This will replace your current ${list.join(' and your ')}. The old ${many ? 'keys stop' : 'key stops'} being used in Rendr.`;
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
    for (const p of Object.keys(KEY_NAMES)) $(`${p}-key`).value = '';
    const saved = Object.keys(KEY_NAMES).filter((p) => pasted[p]);
    keysMsg(saved.length === 1 ? `${KEY_NAMES[saved[0]]} key saved.` : 'Your keys are saved.');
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
// Which keys an account's work can run on: Rendr's for an in-house account (rendr_keys), else the ones it saved.
function keyFlags(a) {
  return a?.rendr_keys || { kie: Boolean(a?.kie_key_last4), openai: Boolean(a?.openai_key_last4), elevenlabs: Boolean(a?.elevenlabs_key_last4) };
}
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
  if (planAccount) { planAccount = { ...planAccount, ...knownEmpty }; planTab?.setAccount(planAccount); swipeTab?.setAccount(planAccount); organicTab?.setAccount(planAccount); }
}
async function refreshBalance() {
  if (!hasBalance) return;
  if (customerAccount) {
    try {
      const b = await api('GET', '/api/balance');
      // In-house: Rendr pays the providers, so no provider balance is shown and nothing is flagged.
      if (b.in_house) {
        api('GET', '/api/billing/tab').then((v) => setUsageTab(v)).catch(() => {}); // the top bar's balance and left to spend
        for (const id of ['acct-kie-note', 'acct-openai-row', 'acct-openai-note']) $(id).hidden = true;
        $('acct-kie').parentElement.hidden = true;
        flagAccount([]);
        setKnownEmpty({ kie_empty: false, openai_empty: false });
        return;
      }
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
// The buyer's discount as one whole sentence, so a translation can place the numbers: 15% off the first 3 months.
function offerLine({ percent, months }) {
  const p = fmt(percent, percent % 1 ? 1 : 0);
  if (!months) return `People who join with your link get ${p}% off.`;
  if (months === 1) return `People who join with your link get ${p}% off their first month.`;
  return `People who join with your link get ${p}% off their first ${months} months.`;
}
async function copyText(btn, text, label = 'Copy') {
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = label; }, 1200); } catch {}
}
// The Earn pop-up (PRD trial-growth-affiliate-push §9.2): the offer, the meter, the link, and the YouTuber bounty.
const earnDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// It pops in from the top once per studio open (Christian, 2026-11-23: "it needs to pop up"), never again on the account
// re-reads that call this later; the × keeps it away for the rest of that day, and the next day it pops in again.
let earnPopped = false;
function showEarnStrip() {
  let hiddenToday = false;
  try { hiddenToday = localStorage.getItem('cs-earn-strip') === earnDay(); } catch {}
  const strip = $('earn-strip');
  // No referral bar for anyone while members move off their own keys (Christian, 2026-12-12): it comes back by itself
  // once own keys stop (/config.js keysEndAt, Monday 2026-12-28 10am Eastern).
  const switching = Date.now() < (Date.parse(window.CS_CONFIG?.keysEndAt || '') || 0);
  const show = Boolean(customerAccount && $('sub-banner').hidden && !hiddenToday && !switching);
  if (show && strip.hidden && !earnPopped) { earnPopped = true; strip.classList.add('pop'); }
  strip.hidden = !show;
}
$('earn-strip-copy').addEventListener('click', (e) => copyMyLink(e.currentTarget));
$('earn-strip-bounty').addEventListener('click', () => openEarnModal('bounty'));
$('earn-strip-x').addEventListener('click', () => { try { localStorage.setItem('cs-earn-strip', earnDay()); } catch {} $('earn-strip').hidden = true; });
document.addEventListener('cs:open-earn', (e) => openEarnModal(e.detail?.where));
$('bounty-rules').replaceChildren(...BOUNTY_RULES.map((r) => { const li = document.createElement('li'); li.textContent = r; return li; }));

// One rate, from one place (rateOf in web/shared/earn-offer.js: Whop's rate for this member, else 35), said in the pop-up's
// title and line and in the strip. Every place waits for the same answer, so none can say a different number.
function showRate(a) {
  const rate = rateOf(a);
  $('affiliate-title').textContent = `Get paid ${rate}% for life`;
  $('earn-sub').textContent = `You get ${rate}% of every payment from every person who joins with your link.`;
  $('earn-strip-rate').textContent = `Get paid ${rate}% of every payment, for life.`;
}
onAffiliate(showRate);
function showMeter(active) {
  const filled = meterDots(active);
  [...$('earn-bar').querySelectorAll('i')].forEach((seg, i) => seg.classList.toggle('on', i < filled));
  const v = meterView(active);
  $('et-have').textContent = fmt(v.n);
  $('et-of').textContent = v.goal ? `of ${v.goal}` : '';
  $('et-label').textContent = v.label;
}
let videoFor = null;
function bountyView(view) {
  $('bounty-intro').hidden = view !== 'intro';
  $('bounty-form').hidden = view !== 'form';
  $('bounty-video-form').hidden = view !== 'video';
  $('bounty-list').hidden = view !== 'intro';
}
function showBounties(list) {
  $('bounty-list').replaceChildren(...list.map((b) => {
    const row = document.createElement('div');
    row.className = 'bounty-claim';
    const a = document.createElement('a');
    a.href = b.channel_url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = b.channel_url.replace(/^https?:\/\/(www\.|m\.)?/, '');
    const subs = document.createElement('span'); subs.className = 'bc-subs'; subs.textContent = ` · ${fmt(b.subscribers)} subscribers`;
    const st = document.createElement('span'); st.className = 'bc-status'; st.textContent = statusLine(b);
    row.append(a, subs, st);
    if (b.status === 'channel_approved') {
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'link-btn'; add.textContent = 'Add the video link';
      add.addEventListener('click', () => { videoFor = b.id; $('bounty-video').value = ''; bountyView('video'); $('bounty-video').focus(); });
      row.append(add);
    }
    return row;
  }));
}
async function loadBounties() {
  try { showBounties((await api('GET', '/api/bounties')).bounties); } catch (e) { $('affiliate-msg').textContent = e.message; }
}
async function openEarnModal(where = 'top') {
  setCard(false);
  $('affiliate-modal').hidden = false;
  $('affiliate-msg').textContent = '';
  bountyView('intro');
  if (where === 'bounty') requestAnimationFrame(() => $('earn-bounty').scrollIntoView({ block: 'start' }));
  loadBounties();
  try {
    const a = await affiliateInfo();
    $('affiliate-link').value = a.link;
    showRate(a);
    // The buyer's discount is said only when Whop really has the promo code set up (GET /api/affiliate's offer).
    $('affiliate-offer').hidden = !a.offer;
    $('affiliate-offer').textContent = a.offer ? offerLine(a.offer) : '';
    $('affiliate-paying').textContent = fmt(a.paying);
    $('affiliate-earned').textContent = usd(a.earned_usd);
    showMeter(a.paying);
  } catch (err) { $('affiliate-msg').textContent = err.message; }
}
$('open-affiliate').addEventListener('click', () => openEarnModal());
// The Earn pop-up opens by itself on Mondays and Thursdays and after the owner's push (web/shared/earn-popup.js); the
// boot calls this only for a paying customer with setup done and no lock, so it never covers setup or the lock screen.
function maybeEarnPopup(setting) {
  if (!setting || !customerAccount) return;
  const { open, record } = earnPopupNow(setting, readLast(localStorage));
  if (!open) return;
  writeLast(localStorage, record);
  openEarnModal();
}
// Every few days, a member who chose Rendr's AI and has none of their own connected is asked to connect it (web/shared/ai-nudge.js).
function maybeAiNudge(me) {
  const a = me.account;
  const who = { inHouse: isInHouse(a), ai: aiConnection(a), choice: setupState?.connect_choice, setupDone: setupDone() };
  const { show, record } = aiNudgeNow(who, readNudge(localStorage, me.email));
  if (record) writeNudge(localStorage, me.email, record);
  if (show) showAiNudge(() => document.dispatchEvent(new CustomEvent('cs:open-settings', { detail: { section: 'connect' } })));
}
const closeEarn = () => { $('affiliate-modal').hidden = true; };
$('affiliate-x').addEventListener('click', closeEarn);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('affiliate-modal').hidden) closeEarn(); });
$('affiliate-modal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeEarn(); });
$('affiliate-copy').addEventListener('click', (e) => { if ($('affiliate-link').value) copyText(e.currentTarget, $('affiliate-link').value, 'Copy my link'); });
$('affiliate-close').addEventListener('click', () => { $('affiliate-modal').hidden = true; });
$('bounty-new').addEventListener('click', () => { $('affiliate-msg').textContent = ''; bountyView('form'); $('bounty-channel').focus(); });
$('bounty-back').addEventListener('click', () => bountyView('intro'));
$('bounty-video-back').addEventListener('click', () => bountyView('intro'));
$('bounty-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('affiliate-msg').textContent = '';
  try {
    await api('POST', '/api/bounties', { channel_url: $('bounty-channel').value, subscribers: $('bounty-subs').value, note: $('bounty-note').value });
    for (const id of ['bounty-channel', 'bounty-subs', 'bounty-note']) $(id).value = '';
    bountyView('intro');
    $('affiliate-msg').textContent = 'Sent. We check every channel before they post. You will see the answer here.';
    loadBounties();
  } catch (err) { $('affiliate-msg').textContent = err.message; }
});
$('bounty-video-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('affiliate-msg').textContent = '';
  try {
    await api('POST', `/api/bounties/${videoFor}/video`, { video_url: $('bounty-video').value });
    bountyView('intro');
    $('affiliate-msg').textContent = 'Video sent. We check it, then we pay you $250.';
    loadBounties();
  } catch (err) { $('affiliate-msg').textContent = err.message; }
});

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
  upscale: ['Upscale', 'A sharper, bigger copy of any image or clip'],
  dashboard: ['Dashboard', 'Batches your AI makes, one project per batch'],
  brands: ['Brands', 'Everything about each brand, set up once for every plan'],
  organic: ['Organic', 'Short viral product videos with a hook that stops the scroll'],
  ugc: ['Realistic UGC', 'A real UGC video turned into your ad, with a new face and your product'],
  swipe: ['Swipe', 'Remake any winning ad for your brand, beat for beat'],
  plan: ['Plan', 'Turn a script into a voice, characters, start frames and clips'],
  editor: ['Editor', 'Pick what to fix: draw a box on the video, or drag across the audio bar.'],
  edit: ['Video Editing', 'Finished ads made from your clips'],
  uploader: ['Ad Uploader', 'Set your ads up in Meta as drafts through your AI agent'],
  stats: ['Ad Stats', 'Your winners and every metric from Meta, read by your AI agent'],
  usage: ['Usage', 'Your tab, your limits, every charge and what you saved'],
  settings: ['Settings', ''], // the sections say what is there; no second line to repeat them (round 7, W11)
  admin: ['Admin', 'People, monthly limits and invites'],
};
revealQuote($('ph-quote'), quoteOfDay());
function setHead(t) {
  const [title, meta] = HEAD[t] || HEAD.image;
  $('ph-title').textContent = title;
  $('ph-meta').textContent = meta;
  $('ph-note').hidden = !['image', 'video', 'audio', 'library', 'upscale'].includes(t);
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
  onUseRef: (tile) => useAsReference(tile),
});
const libraryFeed = new Feed($('library-grid'), $('library-sentinel'), { onRecreate: (tile) => recreate(tile), onOpen: openViewer, onUseRef: (tile) => useAsReference(tile) });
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
  for (const g of [$('create-grid'), $('library-grid'), $('dash-grid'), $('admin-lib-grid'), $('ups-grid')]) g.style.setProperty('--row-h', `max(140px, ${vh}vh)`);
}
let zoomLevel = 3;
try { zoomLevel = Math.min(5, Math.max(1, Number(localStorage.getItem('cs_zoom')) || 3)); } catch {}
$('zoom-range').value = String(zoomLevel);
applyZoom(zoomLevel);
$('zoom-range').addEventListener('input', (e) => {
  applyZoom(Number(e.target.value));
  try { localStorage.setItem('cs_zoom', e.target.value); } catch {}
});

// Clear all (Image, Video and Audio): takes every finished clip off this tab (cleared_at, as the bin on one tile there does),
// with Undo for a few seconds. They stay in Library. Clips still being made stay.
$('clear-all').addEventListener('click', async () => {
  const btn = $('clear-all');
  const kind = tab;
  if (!['image', 'video', 'audio'].includes(kind)) return;
  btn.disabled = true;
  let ids;
  try { ({ ids } = await api('POST', '/api/tasks/clear', { kind })); } catch (e) { toast(e.message, null, null, { error: true }); return; } finally { btn.disabled = false; }
  if (!ids.length) { toast('Nothing to clear.'); return; }
  const reload = () => { if (tab === kind) return createFeed.load({ kind, order: 'new', source: 'app' }); };
  await reload();
  const noun = kind === 'audio' ? 'audio' : kind === 'video' ? (ids.length === 1 ? 'video' : 'videos') : (ids.length === 1 ? 'image' : 'images');
  toast(ids.length === 1 ? `Cleared ${ids.length} ${noun}. It's still in your Library.` : `Cleared ${ids.length} ${noun}. They're still in your Library.`, 'Undo', async () => {
    await api('POST', '/api/tasks/unhide-many', { ids });
    await reload();
  });
});

// On a phone the tabs scroll sideways: keep the active one in the middle of the row.
function revealActiveTab() {
  const t = document.querySelector('.tab-trigger.on') || document.querySelector('.tabs > .tab.active');
  const nav = t?.parentElement;
  if (!t || nav.scrollWidth <= nav.clientWidth) return;
  nav.scrollLeft += (t.getBoundingClientRect().left - nav.getBoundingClientRect().left) - (nav.clientWidth - t.offsetWidth) / 2;
}

let tab = null;
let cleanMounted = false;
let upscaleTab = null;
let ugcTab = null; // the Realistic UGC tab, built on its first visit // the Upscale tab (PRD create-studio-upscale §9.9), built on its first visit
let planTab = null;
let swipeTab = null; // the Swipe tab: the Plan tab's class with swipe: true
let organicTab = null; // the Organic tab: the Plan tab's class with organic: true (PRD create-studio-organic-tab)
let brandsTab = null;
let planAccount = null;
// What the Plan tab needs to know about the person: whether their AI agent is connected (null for the team) and which
// optional keys they have. The team bills the owner's keys, so both count as there.
const planAccountOf = (me) => ({
  plan: me.role === 'customer' ? me.account?.plan ?? null : null, // starter | pro | scale: the script writer is Pro and up (D-331)
  ...(me.role === 'customer'
    ? (({ kie, openai, elevenlabs, inhouse }) => ({ role: 'customer', claude_connected: me.account?.claude_connected ?? null, eleven: elevenlabs || Boolean(inhouse), openai, kie, ...(inhouse ? { inhouse: true } : {}) }))(keyFlags(me.account))
    : { role: me.role, claude_connected: null, eleven: true, openai: true, kie: true }),
  auto: planAuto(me), // the top bar's Auto mode switch (always on for a Make ad owner)
  ...knownEmpty,  // a balance the page already read as empty, for the yes box (refreshBalance)
});
let editTab = null;
// Home's existing Fix action and the Editor dock item share one instance, including in split view.
let editorReady;
let editorFrom = null; // the tab the member was on when the Editor opened: Submit Repair and the editor's X go back there
function loadEditor() {
  return editorReady ||= import('./repair-editor.js').then(({ mountRepairEditor }) =>
    mountRepairEditor($('page-editor'), {
      user: memberProfile, guest: GUEST, openTrial,
      leave: () => {
        setTab(editorFrom && editorFrom !== 'editor' ? editorFrom : 'home');
      },
    })
  ).catch(() => {
    editorReady = null;
    toast('Something went wrong. Try again', null, null, { error: true });
  });
}
window.csRepair = {
  async submit(request, context) {
    const { submitRepair } = await import('./repair-submit.js');
    return submitRepair(request, context);
  },
  async open(tile) {
    if (GUEST) return openTrial();
    setTab('editor');
    (await loadEditor())?.open(tile);
  },
};
let uploaderTab = null;
let statsTab = null;
let usageTab = null; // the Usage tab (web/usage.js), in-house account owners only
let homeTab = null; // the Home chat (web/home.js), built on its first visit
let libKind = 'all';
let libOrder = 'new';

// Ad Stats' Connect Meta and Reconnect Meta buttons open the Ad Uploader's Connect page, where Meta is connected.
function openMetaConnect() {
  setTab('uploader');
  uploaderTab.seenView = true;   // so the tab's first load does not switch back to Upload
  uploaderTab.setView('connect');
}

function setTab(next, { push = true } = {}) {
  if (tab === next && next !== 'dashboard' && next !== 'edit' && next !== 'plan' && next !== 'swipe' && next !== 'organic' && next !== 'brands' && next !== 'ugc') return;
  if (next === 'editor' && tab && tab !== 'editor') editorFrom = tab;
  tab = next;
  // The page carries the open tab: on Home the listener pill explains its off state in plain words, and an in-house account's
  // pill hides there (theme.css), since it has no connector of its own to listen (home_chat_revamp 4.1).
  document.body.dataset.tab = tab;
  if ($('listen').dataset.state === 'off') $('listen-tip-text').textContent = offTip();
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  syncNav();
  revealActiveTab();
  const isCreate = ['image', 'video', 'audio'].includes(tab);
  $('page-create').hidden = !isCreate;
  $('composer').hidden = !isCreate;
  $('page-library').hidden = tab !== 'library';
  $('page-clean').hidden = tab !== 'clean';
  $('page-upscale').hidden = tab !== 'upscale';
  // Tile size only where there are tiles to size (never Clean, Video Editing or Admin).
  $('zoom').hidden = !['image', 'video', 'audio', 'library', 'dashboard', 'upscale'].includes(tab);
  $('clear-all').hidden = !isCreate;
  setHead(tab);
  $('page-dashboard').hidden = tab !== 'dashboard';
  $('page-admin').hidden = tab !== 'admin';
  $('page-home').hidden = false; // the Home frame holds every tab since the one workspace (round 6, W2): the rail, the panel, the dock
  $('phead').hidden = tab === 'home'; // Home has no page header: the chat is the page
  $('page-brands').hidden = tab !== 'brands';
  $('page-plan').hidden = tab !== 'plan';
  $('page-swipe').hidden = tab !== 'swipe';
  $('page-organic').hidden = tab !== 'organic';
  $('page-ugc').hidden = tab !== 'ugc';
  $('page-edit').hidden = tab !== 'edit';
  $('page-editor').hidden = tab !== 'editor';
  // Keep receipts in flow above the editor so a returning member can always
  // reach the note and submission controls, including on a phone.
  const receipts = document.querySelector('.re-receipts');
  if (receipts) {
    if (tab === 'editor') $('page-editor').prepend(receipts);
    else if (receipts.parentNode !== document.body) document.body.append(receipts);
  }
  $('page-uploader').hidden = tab !== 'uploader';
  $('page-stats').hidden = tab !== 'stats';
  $('page-usage').hidden = tab !== 'usage';
  $('page-settings').hidden = tab !== 'settings';
  // The Home tab is built on the first tab shown, whichever it is: its frame (the rail, the dock at the foot, the one workspace)
  // holds every tab (round 5 C7 and round 6 W2: the top strip is hidden app-wide and the dock is the one navigation). Any other
  // tab's own section is shown inside the frame's workspace panel, where the chat was; its code, ids and events are untouched.
  // Home itself opens only on its own tab (below).
  homeTab ||= new HomeTab($('page-home'), { account: () => ({ makers: composer.makers, hasOpenAI: composer.hasOpenAI }), guest: GUEST, plans: openTrial, setupOpen: () => setup.isOpen, freeAds: () => offerFreeAdsOnHome(setupState, customerAccount) });
  if (tab !== 'home') homeTab.showTool(tab, $(`page-${isCreate ? 'create' : tab}`));
  if (tab === 'library') libraryFeed.load({ kind: libKind, order: libOrder });
  else if (tab === 'clean') { if (!cleanMounted) { mountClean($('page-clean')); cleanMounted = true; } }
  else if (tab === 'upscale') {
    upscaleTab ||= mountUpscale($('page-upscale'), { makers: () => composer.makers, onOpen: openViewer, onCreated: () => setTimeout(refreshBalance, 90000) });
    upscaleTab.show();
  }
  else if (tab === 'home') homeTab.show();
  else if (tab === 'dashboard') return openProjects();
  else if (tab === 'admin') showAdminView(adminView);
  else if (tab === 'brands') { brandsTab ||= new BrandsTab($('page-brands')); return brandsTab.show(push ? '' : location.hash.slice(1)); }
  else if (tab === 'plan') {
    if (!planTab) { planTab = new PlanTab($('page-plan'), { offer: () => openOffer('upgrade') }); if (planAccount) planTab.setAccount(planAccount); }
    return planTab.show(push ? '' : location.hash.slice(1));
  }
  else if (tab === 'swipe') {
    if (!swipeTab) { swipeTab = new PlanTab($('page-swipe'), { swipe: true }); if (planAccount) swipeTab.setAccount(planAccount); }
    return swipeTab.show(push ? '' : location.hash.slice(1));
  }
  else if (tab === 'organic') {
    if (!organicTab) { organicTab = new PlanTab($('page-organic'), { organic: true }); if (planAccount) organicTab.setAccount(planAccount); }
    return organicTab.show(push ? '' : location.hash.slice(1));
  }
  else if (tab === 'ugc') { ugcTab ||= mountUgc($('page-ugc'), { offer: () => openOffer('offer') }); return ugcTab.show(); }
  else if (tab === 'editor') { loadEditor(); }
  else if (tab === 'edit') { editTab ||= new EditTab($('page-edit'), { billing: () => customerAccount, offer: () => openOffer('offer') }); return editTab.show(push ? '' : location.hash.slice(1)); }
  else if (tab === 'uploader') { uploaderTab ||= new UploaderTab($('page-uploader')); uploaderTab.show(); }
  else if (tab === 'stats') { statsTab ||= new StatsTab($('page-stats'), { openConnect: openMetaConnect }); statsTab.show(); }
  else if (tab === 'usage') { usageTab ||= new UsageTab($('page-usage')); usageTab.show(); }
  else if (tab === 'settings') { showAccount(); loadCharges(); showMeta(); }
  else {
    composer.setKind(tab);
    $('hero-note').textContent = tab === 'video' ? `${VIDEO_MODEL_KEYS.length} video models. Add a start frame, or just describe the shot.` : tab === 'audio' ? 'Make a song with Suno, or a voiceover in an ElevenLabs voice.' : `${IMAGE_MODEL_KEYS.length} image models. Add reference images, point at them with @, and pick a style.`;
    // Claude's Dashboard batches stay off the Image, Video and Audio tabs (they are in Library).
    createFeed.load({ kind: tab, order: 'new', source: 'app' });
  }
  if (push) history.replaceState(null, '', homeTab.work?.hashFor(tab) || `#${tab}`); // the split screen's second pane rides in the hash (round 7, W9)
}

// ---- Dashboard: Claude's batches, one project per ad batch (owner only) ----
let dashProject = null;
let dashPage = 'main';
let dashSort = 'newest';
try { dashSort = localStorage.getItem('cs_dash_sort') === 'order' ? 'order' : 'newest'; } catch {}
const showSort = () => { $('dash-sort').textContent = dashSort === 'order' ? 'Sort by newest' : 'Sort by name'; };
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
  projectList.open(openProjects);
}

function openProject(id, page) {
  dashProject = { id }; dashPage = page;
  $('dash-projects').hidden = true; $('dash-project').hidden = false;
  $('dash-title').textContent = '';
  $('dash-page').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.page === page));
  history.replaceState(null, '', `#dashboard/${id}${page === 'redos' ? '/redos' : ''}`);
  dashFeed.loadProject(id, page).catch((e) => { toast(e.message, null, null, { error: true }); openProjects(); });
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
  try { await api('POST', `/api/projects/${id}/delete`); } catch (e) { toast(e.message, null, null, { error: true }); return; }
  openProjects();
  toast('Project deleted', 'Undo', async () => {
    try { await api('POST', `/api/projects/${id}/restore`); projectList.load(true); } catch (e) { toast(e.message, null, null, { error: true }); }
  });
});
// Every finished clip in a project, first versions and redos alike, in label order (Christian, 2026-11-09). With clips
// picked, only those (the owner, 2026-11-10).
// dropUpscaled (the Plan page's Send to Video Editing): a clip with a finished upscale goes in as the upscale only.
async function projectClips(id, { kinds = null, usePicked = true, dropUpscaled = false } = {}) {
  const pages = await Promise.all(['main', 'redos'].map((p) => api('GET', `/api/projects/${id}/tiles?page=${p}`)));
  const picked = usePicked ? dashFeed.picked : new Set();
  const done = pages.flatMap((p) => p.items).filter((t) => t.state === 'success' && t.download_url);
  return (dropUpscaled ? withoutUpscaled(done) : done).filter((t) => (!picked.size || picked.has(t.id)) && (!kinds || kinds.includes(t.kind)))
    .sort((a, b) => clipName(a).localeCompare(clipName(b), undefined, { numeric: true }));
}

// Select: pick clips, and Download and Open in editor take only those. With none picked they take every clip.
const zipLabel = () => (dashFeed.picked.size ? `Download ${dashFeed.picked.size} ${dashFeed.picked.size === 1 ? 'clip' : 'clips'}` : 'Download all clips');
const editLabel = () => (dashFeed.picked.size ? `Open ${dashFeed.picked.size} in Video Editing` : 'Open in Video Editing');
function showPicks() {
  const sel = $('dash-select');
  // Each button keeps at least its resting width (measured before its first change), so "Download 3" never pulls the
  // buttons beside it.
  for (const b of [sel, $('dash-zip'), $('dash-edit')]) if (!b.style.minWidth && b.offsetWidth && !b.disabled) b.style.minWidth = `${b.offsetWidth}px`;
  sel.textContent = dashFeed.selecting ? 'Cancel' : 'Select';
  $('dash-pick-hint').hidden = !dashFeed.selecting;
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
  } catch (e) { toast(e.message, null, null, { error: true }); } finally {
    btn.disabled = false; btn.textContent = zipLabel();
  }
});

// Open in editor: a new Video Editing project named after this one, with every finished clip in its bin. The clips go
// in 10 per call, and the button shows the count with a line filling along its bottom, so a big project never looks
// stuck (Christian, 2026-11-09).
async function openInEditor({ id, name, btn, rest, kinds = null, usePicked = true, skip = null, planId = null, dropUpscaled = false }) {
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
    const clips = (await projectClips(id, { kinds, usePicked, dropUpscaled })).filter((t) => !skip || !skip(t));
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
  } catch (e) { toast(e.message, null, null, { error: true }); } finally {
    btn.classList.remove('busy'); btn.removeAttribute('aria-busy'); btn.disabled = false;
    btn.style.width = ''; btn.textContent = rest();
  }
}
$('dash-edit').addEventListener('click', () => {
  if (dashProject) openInEditor({ id: dashProject.id, name: dashProject.name, btn: $('dash-edit'), rest: editLabel });
});
// Send to Video Editing on a Plan page: the plan's clips and its voiceover or song, in a new editing project.
document.addEventListener('cs:open-in-editor', (e) => {
  const { id, name, button, noDrafts, stills, planId, dropUpscaled } = e.detail;
  const resting = button.textContent;
  // A drama scene's 480p draft ("S01 draft") is not a clip of the ad, so it stays out of the bin. Realistic UGC sends
  // its own filter (only the finished ad goes in). A Hand-drawn Stories plan (stills) has no clips: its drawings, the
  // frames F01, FH1 and FB01, go in as the ad's pictures, and its character sheets stay out.
  const frame = (t) => t.kind !== 'image' || /^F(H|B)?\d+$/.test(String(t.label || ''));
  const skip = e.detail.skip || (noDrafts ? (t) => / draft$/i.test(String(t.label || '')) : stills ? (t) => !frame(t) : null);
  openInEditor({ id, name, btn: button, rest: () => resting, kinds: stills ? ['video', 'audio', 'image'] : ['video', 'audio'], usePicked: false, skip, planId, dropUpscaled });
});

setInterval(() => {
  if (document.hidden || tab !== 'dashboard') return;
  (dashProject ? dashFeed.refreshProject() : projectList.load()).catch(() => {});
}, 10000);

// Regenerate: an optional note, saved as a request that Claude carries out in a working session.
let regenTile = null;
async function openRegenerate(tile) {
  const clickId = crypto.randomUUID?.();
  if (clickId) api('POST', `/api/tasks/${tile.id}/regenerate-click`, { click_id: clickId }, { keepalive: true }).catch(() => {});
  // An in-house member sees what the redo is charged before they press it (F11). The Worker works the price out the way
  // the redo is charged; own keys and the owner skip the read and get the window as it was.
  let words = { line: '', button: 'Regenerate' };
  if (billingMode() === 'in_house') {
    try { words = regenWords(await api('GET', `/api/jobs/${tile.job_id}`)); } catch (err) { toast(err.message, null, null, { error: true }); return; }
  }
  regenTile = tile;
  $('regen-clip').textContent = clipName(tile);
  $('regen-note').value = tile.regen?.note || '';
  $('regen-msg').textContent = '';
  $('regen-price').textContent = words.line;
  $('regen-price').hidden = !words.line;
  // A clip already waiting for the AI has its one open request: saving here changes that request's note
  // (worker/dashboard.js requestRegenerate) and never asks for a second redo, and the request can be taken back (F101).
  // Both states are set on every open, because the window is reused (F100).
  const waiting = Boolean(tile.regen);
  $('regen-dismiss').hidden = !waiting;
  $('regen-help').textContent = waiting
    ? 'This clip is already waiting for your AI agent. Change your note and press Save. Clear the box to run the same prompt again.'
    : 'Any changes? Leave this empty to run the same prompt again.';
  $('regen-go').textContent = waiting ? 'Save' : words.button;
  $('regen-modal').hidden = false;
  $('regen-note').focus();
}
const closeRegen = () => { $('regen-modal').hidden = true; };
$('regen-cancel').addEventListener('click', closeRegen);
// A tile in the Home chat opens the same Regenerate window (web/home.js sends the tile).
document.addEventListener('cs:regenerate', (e) => openRegenerate(e.detail.tile));
$('regen-modal').addEventListener('click', (e) => { if (e.target === $('regen-modal')) closeRegen(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('regen-modal').hidden) closeRegen(); });
$('regen-dismiss').addEventListener('click', async () => {
  const t = regenTile;
  if (!t?.regen?.id) return;
  try {
    await api('POST', `/api/regen-requests/${t.regen.id}/dismiss`, { reason: 'Cancelled' });
    closeRegen();
    toast('Request cancelled');
    dashFeed.sig = null;
    dashFeed.refreshProject().catch(() => {});
  } catch (err) { $('regen-msg').textContent = err.message; }
});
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
  tr.innerHTML = '<td class="email" translate="no"></td><td></td><td></td><td></td><td></td>';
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

// The Wallets tab is the owner's alone and is not translated (web/wallets.js is skipped by the harvest), so its name is
// written here from that file rather than in app.html, where the harvest would list it.
$('admin-wallets-btn').textContent = WALLETS_TAB;

function showAdminView(view) {
  adminView = view;
  $('admin-view').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  $('admin-people').hidden = view !== 'people';
  $('admin-libraries').hidden = view !== 'libraries';
  $('admin-partners').hidden = view !== 'partners';
  $('admin-support').hidden = view !== 'support';
  $('admin-video-calls').hidden = view !== 'video-calls';
  $('admin-regenerate-clicks').hidden = view !== 'regenerate-clicks';
  $('admin-money').hidden = view !== 'money';
  $('admin-disputes').hidden = view !== 'disputes';
  $('admin-wallets').hidden = view !== 'wallets';
  if (view === 'regenerate-clicks') return loadRegenerateClicks();
  if (view === 'money') return loadMoney();
  if (view === 'disputes') return loadDisputeBoard();
  if (view === 'wallets') return loadWallets();
  if (view === 'people') { loadPeople(); loadInvites(); } else if (view === 'partners') loadPartners(); else if (view === 'support') loadSupport(); else if (view === 'video-calls') loadVideoCalls(); else if (libPerson) loadLibrary(); else loadLibraryPeople();
}

async function loadRegenerateClicks() {
  const refresh = $('regenerate-clicks-refresh');
  if (refresh.disabled) return;
  refresh.disabled = true;
  const message = $('regenerate-clicks-msg');
  message.textContent = '';
  try {
    const { total, video, owner, auto_video = 0, items } = await api('GET', '/api/admin/regenerate-clicks');
    $('regenerate-clicks-auto').textContent = auto_video.toLocaleString();
    $('regenerate-clicks-total').textContent = total.toLocaleString();
    $('regenerate-clicks-video').textContent = video.toLocaleString();
    $('regenerate-clicks-owner').textContent = owner.toLocaleString();
    const rows = $('regenerate-clicks-rows');
    rows.replaceChildren();
    for (const item of items) {
      const row = rows.insertRow();
      const stamp = document.createElement('time');
      stamp.dateTime = new Date(item.occurred_at).toISOString();
      stamp.textContent = stamp.dateTime.replace('T', ' ').replace('Z', '');
      stamp.setAttribute('translate', 'no');
      row.insertCell().append(stamp);
      row.insertCell().textContent = { video: 'Video', image: 'Image', audio: 'Audio' }[item.kind] || item.kind;
      row.insertCell().textContent = { owner: 'Owner', customer: 'Customer', editor: 'Editor' }[item.actor_role] || item.actor_role;
      row.insertCell().textContent = item.source === 'auto_review' ? 'Auto redo' : 'Button press';
    }
    message.textContent = items.length ? '' : 'No regenerate clicks yet.'; // F249: four zeros and an empty table read as still loading
  } catch (error) {
    message.textContent = error.message;
  } finally {
    refresh.disabled = false;
  }
}
$('regenerate-clicks-refresh').addEventListener('click', loadRegenerateClicks);

let videoCallsCursor = null;
let videoCallsRequest = 0;
async function loadVideoCalls(cursor = null) {
  const request = ++videoCallsRequest;
  const refresh = $('video-calls-refresh');
  const more = $('video-calls-more');
  const message = $('video-calls-msg');
  refresh.disabled = more.disabled = true;
  message.textContent = '';
  try {
    const { items, next } = await api('GET', '/api/admin/video-model-calls' + (cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''));
    if (request !== videoCallsRequest) return;
    const rows = $('video-calls-rows');
    if (!cursor) rows.replaceChildren();
    for (const item of items) {
      const row = rows.insertRow();
      const time = row.insertCell();
      const stamp = document.createElement('time');
      stamp.dateTime = new Date(item.occurred_at).toISOString();
      stamp.textContent = stamp.dateTime.replace('T', ' ').replace('Z', '');
      time.append(stamp);
      const model = row.insertCell();
      model.textContent = item.model;
      if (item.provider_model) model.title = item.provider_model;
      row.insertCell().textContent = { kie: 'KIE', sume: 'Sume' }[item.provider] || item.provider;
      row.setAttribute('translate', 'no');
    }
    videoCallsCursor = next;
    more.hidden = !next;
    if (!items.length && !cursor) message.textContent = 'No video calls recorded yet';
  } catch (error) {
    if (request === videoCallsRequest) message.textContent = error.message;
  } finally {
    if (request === videoCallsRequest) refresh.disabled = more.disabled = false;
  }
}
$('video-calls-refresh').addEventListener('click', () => loadVideoCalls());
$('video-calls-more').addEventListener('click', () => {
  if (videoCallsCursor) loadVideoCalls(videoCallsCursor);
});

async function loadLibraryPeople() {
  libPerson = null;
  $('admin-lib-list').hidden = false; $('admin-lib-person').hidden = true;
  try {
    const { items } = await api('GET', '/api/admin/people');
    $('lib-people-rows').replaceChildren(...items.map((p) => {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td class="email" translate="no"></td><td></td><td><button class="pill-btn ghost">Library</button></td>';
      tr.children[0].textContent = p.email;
      tr.children[1].textContent = p.role === 'owner' ? 'Owner' : p.status === 'active' ? 'Editor' : 'Editor (removed)';
      tr.querySelector('button').addEventListener('click', () => { libPerson = p; loadLibrary(); });
      return tr;
    }));
  } catch (e) { toast(e.message, null, null, { error: true }); }
}

function loadLibrary() {
  $('admin-lib-list').hidden = true; $('admin-lib-person').hidden = false;
  $('admin-lib-title').textContent = `${libPerson.email}'s library`;
  libFeed.tasksUrl = `/api/admin/people/${libPerson.id}/tasks`;
  libFeed.load({ kind: libPersonKind, order: libPersonOrder }).catch((e) => toast(e.message, null, null, { error: true }));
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
  tr.innerHTML = '<td class="email" translate="no"></td><td></td><td></td><td></td>';
  const [who, made, expires, actions] = tr.children;
  who.textContent = [inv.name, inv.email].filter(Boolean).join(' · ') || 'Anyone with the link';
  made.textContent = shortDate(inv.created_at);
  expires.textContent = inv.expired ? 'Expired' : shortDate(inv.expires_at);
  if (inv.expired) expires.className = 'muted';
  const btn = document.createElement('button');
  btn.className = 'pill-btn ghost';
  btn.textContent = 'Regenerate';
  btn.addEventListener('click', async () => {
    if (!confirm('Make a new link for this invite? The old link stops working right away. If you already sent it, send the new one.')) return;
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

// A new release reaches an open tab at the next tab switch (web/shared/release.js).
const versionNow = async () => { try { return (await (await fetch('/api/version', { cache: 'no-store' })).json()).version || null; } catch { return null; } };
// The live version is read in the background (every 5 minutes and when the tab is shown again), so a click never waits.
let loadedVersion = null; let liveVersion = null; let releaseTold = false;
versionNow().then((v) => { loadedVersion = v; liveVersion = v; });
const readLive = async () => { const v = await versionNow(); if (v) liveVersion = v; };
setInterval(readLive, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) readLive(); });
const typedFields = new Set();
document.addEventListener('input', (e) => { const f = e.isTrusted ? typedField(e.target) : null; if (f) typedFields.add(f); }, true);
function newRelease(next) {
  const act = releaseAction({ loaded: loadedVersion, live: liveVersion, unsaved: holdsTyped(typedFields), told: releaseTold });
  if (act === 'tell') { releaseTold = true; toast(RELEASE_TOLD); }
  if (act !== 'reload') return false;
  history.replaceState(null, '', `#${next}`);
  location.reload();
  return true;
}
// The open tab clicked again closes and Home comes back (web/shared/dock-action.js); any other click goes where it went.
// Top up (the dock's wallet) is Usage plus a scroll to Add Rendr Dollars: with Usage open it only scrolls, it never closes.
let topUpAsked = 0;
const TOP_UP_WAIT = 10000; // how long an asked-for scroll waits for the Usage page to be drawn
const doTopUp = () => scrollToTopUp($('page-usage'));
document.addEventListener('rendr:usage-drawn', () => { if (topUpAsked && Date.now() - topUpAsked < TOP_UP_WAIT) { topUpAsked = 0; requestAnimationFrame(doTopUp); } });
function topUp() {
  const act = dockAction(tab, 'topup');
  if (act === 'scroll') { if (!doTopUp()) topUpAsked = Date.now(); return; }
  if (newRelease('usage')) return;
  topUpAsked = Date.now();
  setTab('usage');
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => { if (b.dataset.tab === 'topup') topUp(); else if (!newRelease(b.dataset.tab)) setTab(dockAction(tab, b.dataset.tab) === 'close' ? 'home' : b.dataset.tab); closeNavMenus(); }));
addDockExtras(); // Usage and Top up join the dock's Settings group (web/dock-extra.js)

// The grouped top bar (Christian, 2026-11-28): Create and Ads each open a menu of their pages. A trigger lights up
// and names the page when one of its pages is open; a group whose pages are all hidden for this person is hidden.
function closeNavMenus(except = null) {
  document.querySelectorAll('.tab-group').forEach((g) => {
    if (g === except) return;
    g.querySelector('.nav-menu').hidden = true;
    g.querySelector('.tab-trigger').setAttribute('aria-expanded', 'false');
  });
}
function syncNav() {
  let resized = false; // a group shown, hidden or relabelled: the pill changed width
  document.querySelectorAll('.tab-group').forEach((g) => {
    let shown = 0;
    // Only real changes are written: the observer below watches these same flags, and writing an unchanged one
    // would wake it again forever.
    g.querySelectorAll('.nav-row').forEach((r) => { const off = r.querySelector('.tab').hidden; if (r.hidden !== off) r.hidden = off; if (!off) shown += 1; });
    if (g.hidden !== (shown === 0)) { g.hidden = shown === 0; resized = true; }
    const cur = g.querySelector('.tab.active');
    const trig = g.querySelector('.tab-trigger');
    trig.classList.toggle('on', Boolean(cur));
    const label = cur ? `· ${cur.textContent.trim()}` : '';
    const tc = trig.querySelector('.tg-cur');
    if (tc.textContent !== label) { tc.textContent = label; resized = true; }
  });
  // The groups and their labels are part of the pill: the Ads group appears only here, after the account is read and
  // fitTopBar has run, and "Ads · Realistic UGC" is wider than "Ads · Plan". So the bar is fitted again, or the pill
  // ran up to 52px under the Pronunciation dictionary button (2026-12-02 sweep).
  if (resized) fitTopBar();
}
document.querySelectorAll('.tab-trigger').forEach((t) => t.addEventListener('click', (e) => {
  e.stopPropagation();
  const g = t.closest('.tab-group');
  const menu = g.querySelector('.nav-menu');
  closeNavMenus(g);
  menu.hidden = !menu.hidden;
  t.setAttribute('aria-expanded', String(!menu.hidden));
  if (!menu.hidden) menu.querySelector('.nav-row:not([hidden]) .tab')?.focus({ preventScroll: true });
}));
// The whole row of a menu item opens its page, not only its name.
document.querySelectorAll('.nav-row').forEach((r) => r.addEventListener('click', (e) => { if (e.target === r || e.target.classList.contains('nav-desc')) r.querySelector('.tab').click(); }));
document.addEventListener('click', (e) => { if (!e.target.closest('.tab-group')) closeNavMenus(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNavMenus(); });
new MutationObserver(syncNav).observe(document.querySelector('.tabs'), { subtree: true, attributes: true, attributeFilter: ['hidden'] });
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

// Upload files in the Library (round 9, R5, brief M18; was Upload photos): the button or a drop on the page. The files go up
// one after another, a photo as a reference and a clip into the person's uploads (web/shared/library-upload.js says which is
// which and the limits). While they do, the button says how many are in and can't be pressed, and a drop gets "Wait for the
// upload to finish". Each file becomes an upload tile at the top when the view shows it (a photo in all or images, a clip in
// all or videos, newest first); a clip's tile plays in place like any clip. At the end one toast says how it went, so no
// message replaces another (F95).
let libUploading = false;
async function uploadFiles(files) {
  if (!files.length) return;
  if (libUploading) { toast('Wait for the upload to finish'); return; }
  libUploading = true;
  const btn = $('lib-upload');
  btn.disabled = true;
  let done = 0; let photos = 0; let clips = 0; let error = null;
  const skipped = [];
  try {
    for (const file of files) {
      const how = libraryFileKind(file);
      if (!how) { skipped.push(file.name); continue; }
      btn.textContent = files.length > 1 ? `${done} of ${files.length} uploaded` : 'Uploading…';
      try {
        const opts = { contentType: how.type, headers: { 'X-File-Name': encodeURIComponent(file.name) } };
        const tile = how.kind === 'photo' ? (await api('POST', '/api/references?source=library', file, opts)).tile : await api('PUT', '/api/inbox', file, opts);
        done += 1; if (how.kind === 'photo') photos += 1; else clips += 1;
        if (['all', how.kind === 'photo' ? 'image' : 'video'].includes(libKind) && libOrder === 'new') libraryFeed.prepend([tile]);
      } catch (e) { error = e.message; }
    }
  } finally {
    libUploading = false;
    btn.disabled = false;
    btn.textContent = LIBRARY_UPLOAD_LABEL;
  }
  if (error) toast(error, null, null, { error: true });
  else if (skipped.length) toast(`${skipped.join(', ')} did not upload. ${LIBRARY_SKIP_HINT}`);
  else toast(libraryUploadedText(photos, clips));
}
$('lib-upload').addEventListener('click', () => $('lib-file').click());
$('lib-file').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; uploadFiles(files); });
$('page-library').addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); $('page-library').classList.add('dragging'); } });
$('page-library').addEventListener('dragleave', (e) => { if (!$('page-library').contains(e.relatedTarget)) $('page-library').classList.remove('dragging'); });
$('page-library').addEventListener('drop', (e) => {
  if (![...e.dataTransfer.types].includes('Files')) return;
  e.preventDefault(); $('page-library').classList.remove('dragging');
  uploadFiles([...e.dataTransfer.files]);
});

// Use as reference on an image tile: the Image tab opens with the image added to its reference images.
function useAsReference(tile) {
  setTab('image');
  composer.addTiles([tile]);
}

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
  const [first, startProject, startPage] = location.hash.slice(1).split('/');
  // The first word may carry the split screen's second pane, `#home+plan:right` (round 7, W9, web/split-layout.js): the tab is
  // read off it, the split is handed to the workspace after the tab is set.
  let { tab: start, other, edge } = parseHash(first);
  if (GUEST && ['settings', 'usage', 'admin'].includes(start)) start = 'home'; // a guest has no account to show
  if (start === 'dashboard') {
    setTab('dashboard', { push: false });
    if (startProject) openProject(startProject, startPage === 'redos' ? 'redos' : 'main');
    homeTab?.work?.sync(other, edge);
    return true;
  }
  if (!['home', 'image', 'video', 'audio', 'library', 'clean', 'upscale', 'admin', 'stats', 'usage', 'settings', 'brands', 'organic', 'ugc', 'swipe', 'plan', 'edit', 'editor', 'uploader'].includes(start)) return false;
  setTab(start, { push: false });
  homeTab?.work?.sync(other, edge);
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
// Home's free ads card (round 9 R6, c): a finished setup opens again on the step named, Brand, for the free first ads.
document.addEventListener('cs:setup', (e) => { if (customerAccount) setup.open({ at: e.detail?.step || null }); });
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
// Under each hand-paid partner: the payments the owner sent them by hand. Add one (the day, the amount in dollars, an
// optional note), or delete one added by mistake; Paid so far and Still owed in the row above follow.
const localDay = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const payoutDay = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
// locked: staging, which shares the live database and refuses these writes (worker/affiliates.js refuseOnStaging).
function payoutsRow(h, locked = false) {
  const tr = document.createElement('tr'); tr.className = 'payouts-row';
  const td = document.createElement('td'); td.colSpan = 11;
  const label = Object.assign(document.createElement('span'), { className: 'payouts-label' });
  label.textContent = 'Payouts';
  const form = Object.assign(document.createElement('form'), { className: 'payout-form' });
  const day = Object.assign(document.createElement('input'), { className: 'field', type: 'date', required: true, value: localDay(), min: '2026-01-01', max: localDay() });
  const amount = Object.assign(document.createElement('input'), { className: 'field', type: 'number', required: true, min: '0.01', max: '100000', step: '0.01', placeholder: 'Amount in $' });
  const note = Object.assign(document.createElement('input'), { className: 'field', maxLength: 200, placeholder: 'Note (optional)' });
  const add = Object.assign(document.createElement('button'), { type: 'submit', className: 'pill-btn primary', textContent: 'Add payout' });
  form.append(day, amount, note, add);
  if (locked) for (const x of form.elements) x.disabled = true;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    add.disabled = true;
    try { await api('POST', `/api/admin/partners/${h.id}/payouts`, { paid_on: day.value, amount_usd: amount.value, note: note.value }); loadPartners(); }
    catch (err) { toast(err.message, null, null, { error: true }); add.disabled = false; }
  });
  const list = Object.assign(document.createElement('ul'), { className: 'payout-list' });
  if (!h.payouts.length) list.append(Object.assign(document.createElement('li'), { className: 'muted', textContent: 'No payouts yet.' }));
  for (const p of h.payouts) {
    const li = document.createElement('li');
    const text = Object.assign(document.createElement('span'), { textContent: `${payoutDay(p.paid_on)} · ${usd(p.amount_usd)}` });
    li.append(text);
    if (p.note) { const n = Object.assign(document.createElement('span'), { className: 'payout-note', textContent: p.note }); n.setAttribute('translate', 'no'); li.append(n); }
    const del = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-btn ghost', textContent: 'Delete', disabled: locked });
    del.addEventListener('click', async () => {
      if (!confirm(`Delete the payout of ${usd(p.amount_usd)} on ${payoutDay(p.paid_on)}? It comes off Paid so far.`)) return;
      try { await api('POST', `/api/admin/partners/${h.id}/payouts/${p.id}/delete`); loadPartners(); } catch (e) { toast(e.message, null, null, { error: true }); }
    });
    li.append(del);
    list.append(li);
  }
  td.append(label, form, list); tr.append(td);
  return tr;
}
async function loadPartners() {
  try {
    const p = await api('GET', '/api/admin/partners');
    // Staging shares the live database, so the hand-paid partners and their payouts are read-only there (staging_locked).
    const locked = Boolean(p.staging_locked);
    $('partners-locked').hidden = !locked;
    for (const x of $('handpaid-form').elements) x.disabled = locked;
    $('partners-rate').textContent = `Whop pays its affiliates ${fmt(p.rate_percent, p.rate_percent % 1 ? 1 : 0)}% of every payment, set on the product in Whop. ${p.offer ? `Referred buyers get ${offerText(p.offer)}.` : 'Referred buyers get no discount: the referral promo code is missing in Whop.'}${p.truncated ? ' Showing the first part of a long history, so totals may be low.' : ''}`;
    $('affiliate-rows').replaceChildren(...(p.affiliates.length ? p.affiliates.map((a) => {
      const tr = document.createElement('tr');
      tr.append(cell(a.username), cell(a.is_customer ? 'Customer' : 'Creator'), cell(fmt(a.paying)), cell(usd(a.earned_usd)), copyCell(a.link));
      return tr;
    }) : [(() => { const tr = document.createElement('tr'); const td = cell('No affiliates yet. A customer gets one when they open Earn 35% for life in their menu.', 'muted'); td.colSpan = 5; tr.append(td); return tr; })()]));
    $('handpaid-rows').replaceChildren(...(p.hand_paid.length ? p.hand_paid.flatMap((h) => {
      const tr = document.createElement('tr');
      if (h.status === 'archived') tr.className = 'off';
      const act = document.createElement('td');
      if (h.status === 'active') {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'pill-btn ghost'; b.textContent = 'Archive'; b.disabled = locked;
        b.addEventListener('click', async () => {
          if (!confirm(`Archive ${h.name}? Their link will go to the plain checkout from now on. What they earned stays here.`)) return;
          try { await api('POST', `/api/admin/partners/${h.id}/archive`); loadPartners(); } catch (e) { toast(e.message, null, null, { error: true }); }
        });
        act.append(b);
      } else act.textContent = 'Archived';
      tr.append(cell(`${h.name} (${h.code})`), cell(`${fmt(h.rate_percent, h.rate_percent % 1 ? 1 : 0)}%`), cell(fmt(h.paying)), cell(usd(h.collected_month_usd)), cell(usd(h.owed_last_month_usd)), cell(usd(h.owed_month_usd)), cell(usd(h.owed_total_usd)), cell(usd(h.paid_usd)), cell(usd(h.still_owed_usd), h.still_owed_usd < 0 ? 'neg' : ''), copyCell(h.link), act);
      return [tr, payoutsRow(h, locked)];
    }) : [(() => { const tr = document.createElement('tr'); const td = cell('No hand-paid partners yet.', 'muted'); td.colSpan = 11; tr.append(td); return tr; })()]));
  } catch (e) { toast(e.message, null, null, { error: true }); }
  loadAdminBounties();
}
// Admin's YouTuber bounties: approve or turn down the channel, then the video, then Mark paid. Turning down asks for a
// reason and Mark paid for an optional note, in a row under the claim (never a browser dialog).
const BOUNTY_STATUS = { channel_sent: 'Channel sent', channel_approved: 'Approved, waiting for the video', video_sent: 'Video sent', video_approved: 'Video approved, pay them', paid: 'Paid', rejected: 'Turned down' };
async function bountyAct(id, body) {
  try { await api('POST', `/api/admin/bounties/${id}`, body); loadAdminBounties(); } catch (e) { toast(e.message, null, null, { error: true }); }
}
function askRow(tr, label, required, onOk) {
  if (tr.nextElementSibling?.classList.contains('bounty-ask')) tr.nextElementSibling.remove();
  const ask = document.createElement('tr'); ask.className = 'bounty-ask';
  const td = document.createElement('td'); td.colSpan = 6;
  const input = Object.assign(document.createElement('input'), { className: 'field', placeholder: label, maxLength: 300, required });
  const ok = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-btn primary', textContent: 'Confirm' });
  const no = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-btn ghost', textContent: 'Cancel' });
  ok.addEventListener('click', () => { if (required && !input.value.trim()) { input.value = ''; input.reportValidity(); return; } onOk(input.value.trim()); });
  no.addEventListener('click', () => ask.remove());
  td.append(input, ok, no); ask.append(td); tr.after(ask); input.focus();
}
function linkCell(url) {
  const td = document.createElement('td');
  if (!url) { td.textContent = '—'; return td; }
  const a = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener', textContent: url.replace(/^https?:\/\/(www\.|m\.)?/, '') });
  td.append(a); return td;
}
async function loadAdminBounties() {
  try {
    const { bounties, open } = await api('GET', '/api/admin/bounties');
    $('bounties-count').textContent = open ? `${fmt(open)} waiting for you.` : 'Nothing waiting for you.';
    $('bounty-rows').replaceChildren(...(bounties.length ? bounties.map((b) => {
      const tr = document.createElement('tr');
      const ch = linkCell(b.channel_url); ch.append(Object.assign(document.createElement('span'), { textContent: ` · ${fmt(b.subscribers)} subscribers` }));
      const act = document.createElement('td');
      const btn = (text, cls, fn) => { const x = Object.assign(document.createElement('button'), { type: 'button', className: `pill-btn ${cls}`, textContent: text }); x.addEventListener('click', fn); act.append(x); };
      if (b.status === 'channel_sent' || b.status === 'video_sent') {
        btn(b.status === 'channel_sent' ? 'Approve' : 'Approve video', 'primary', () => bountyAct(b.id, { action: 'approve' }));
        btn('Turn down', 'ghost', () => askRow(tr, 'Why? The member sees this', true, (reason) => bountyAct(b.id, { action: 'reject', reason })));
      } else if (b.status === 'video_approved') {
        btn('Mark paid', 'primary', () => askRow(tr, 'How you paid (optional)', false, (note) => bountyAct(b.id, { action: 'paid', note })));
      }
      const when = new Date(b.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const status = BOUNTY_STATUS[b.status] + (b.status === 'rejected' && b.reason ? `: ${b.reason}` : '') + (b.status === 'paid' && b.paid_note ? ` (${b.paid_note})` : '');
      tr.append(cell(when), cell(b.member_email || ''), ch, linkCell(b.video_url), cell(status), act);
      return tr;
    }) : [(() => { const tr = document.createElement('tr'); const td = cell('No bounties yet. Members send a YouTuber from Earn 35% for life.', 'muted'); td.colSpan = 6; tr.append(td); return tr; })()]));
  } catch (e) { toast(e.message, null, null, { error: true }); }
}
$('creator-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await api('POST', '/api/admin/partners', { kind: 'creator', username: $('creator-username').value }); $('creator-username').value = ''; loadPartners(); }
  catch (err) { toast(err.message, null, null, { error: true }); }
});
$('handpaid-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('POST', '/api/admin/partners', { kind: 'hand_paid', name: $('handpaid-name').value, code: $('handpaid-code').value, rate_percent: $('handpaid-rate').value });
    $('handpaid-name').value = ''; $('handpaid-code').value = ''; $('handpaid-rate').value = '35';
    loadPartners();
  } catch (err) { toast(err.message, null, null, { error: true }); }
});

// ---- Admin's Support: what people sent from Help in the bottom-left corner (web/support.js, worker/support.js) ----
const SUPPORT_KIND = { bug: 'Bug', idea: 'Idea', help: 'Question' };
let supportShow = 'open';
async function loadSupport() {
  try {
    const { reports, open, total } = await api('GET', '/api/admin/support');
    $('admin-support-btn').textContent = open ? `Support (${open})` : 'Support';
    $('support-count').textContent = `${open} open, ${total} in all. Questions are answered by email, from ${'support@tryrendr.com'}.`;
    const shown = reports.filter((r) => supportShow === 'all' || !r.done);
    $('support-rows').replaceChildren(...(shown.length ? shown.map(supportRow) : [(() => { const tr = document.createElement('tr'); const td = cell(supportShow === 'all' ? 'Nothing sent yet.' : 'Nothing open. All caught up.', 'muted'); td.colSpan = 6; tr.append(td); return tr; })()]));
  } catch (e) { toast(e.message, null, null, { error: true }); }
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
  if (r.from?.email) { from.textContent = ''; const a = Object.assign(document.createElement('a'), { className: 'link-btn', href: `mailto:${r.from.email}?subject=${encodeURIComponent(`Re: your ${(SUPPORT_KIND[r.kind] || 'message').toLowerCase()} in Rendr`)}`, textContent: r.from.email }); from.append(a); }
  if (r.from?.plan || r.from?.role) from.append(Object.assign(document.createElement('div'), { className: 'muted', textContent: [r.from.role, r.from.plan].filter(Boolean).join(', ') }));
  const msg = cell(r.message, 'support-msg'); msg.setAttribute('translate', 'no');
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
      } catch (e) { win?.close(); toast(e.message, null, null, { error: true }); }
    });
    actions.append(shot);
  }
  const done = Object.assign(document.createElement('button'), { className: 'pill-btn ghost', type: 'button', textContent: r.done ? 'Open again' : 'Done' });
  done.addEventListener('click', async () => {
    try { await api('POST', `/api/admin/support/done?key=${encodeURIComponent(r.key)}`, { done: !r.done }); loadSupport(); } catch (e) { toast(e.message, null, null, { error: true }); }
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
