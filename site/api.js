// Calls the Create Studio API with the session token; sends people to the login page when it ends.
import { getToken, clearSession, hasSession } from './auth.js';
import { unlockSavedVideo, videoAccessJob } from './logs/device.js';
import { unlockVideoJob } from './video-recovery.js';
import { HIDE_HEADER, savedSince } from './shared/hide-brands.js';
import { noteBillingMode } from './billing-mode.js';

export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

// A route that answers lines of JSON as it works (Fill from link with ?progress=1, worker/brands.js linkLines): each
// {stage} line goes to `lines`, and the call ends with the last line's view or its error, like any other call.
export async function readLines(res, onLine) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = ''; let end = null;
  const take = (raw) => {
    if (!raw.trim()) return;
    let o; try { o = JSON.parse(raw); } catch { return; }
    if (o.stage) onLine(o); else end = o;
  };
  for (;;) {
    // A network cut midway ends the answer like one cut short, so the member reads the sentence at the end of this function.
    const { value, done } = await reader.read().catch(() => ({ done: true }));
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let at;
    while ((at = buf.indexOf('\n')) >= 0) { take(buf.slice(0, at)); buf = buf.slice(at + 1); }
  }
  take(buf);
  if (end?.done) return end.view;
  const e = end?.error || { status: 500, error: 'server_error', message: 'The connection stopped. Try again' };
  throw Object.assign(new ApiError(e.status, e.error, e.message || 'Something went wrong'), { data: e });
}

// Usage billing (web/usage-tab.js): an in-house member's first priced request is refused with billing_consent_required;
// the app registers the consent window here, and the request is sent once more after they agree.
let askConsent = null;
export const onConsentNeeded = (fn) => { askConsent = fn; };
// Payment disputes (web/dispute.js): a request refused with 402 dispute_hold also brings the dispute banner into view.
let disputeHold = null;
export const onDisputeHold = (fn) => { disputeHold = fn; };
// A charge that didn't go through (r2 billing): a request refused with `usage: true` (card_declined, card_action,
// tab_unpaid, payment_pending) opens its pop-up at once (web/usage-tab.js billingRefused). Its Try again resolves
// true, and the request is sent once more.
let billingRefused = null;
export const onBillingRefused = (fn) => { billingRefused = fn; };

// ---- A guest in the workspace (home_chat_revamp 4.12, round 8 B4; Christian, 12-10 8:05 pm: "from the homepage it should bring
// them into the software and allow them to view everything. Before they are able to do anything they have to click and make a
// trial"). A visitor from the landing box opens the studio with no session. Every read the tabs make answers here, from the
// empty shapes below, so each tab draws its honest empty state and nothing reaches the server; every write (a Make, a plan, a
// brand, a character, an upload, a chat message) opens the trial window instead and is refused here, so nothing is ever made,
// saved or spent for a guest. This is the one gate every make path goes through: every tab sends its work through api(), and
// tests/unit/guest-gate.test.js lists the paths and holds them to it. The one free message goes to /api/landing-chat straight
// from web/home.js (guestSend), never through here.
let guestOpen = null;
export const setGuest = (open) => { guestOpen = typeof open === 'function' ? open : null; };
export const isGuest = () => Boolean(guestOpen);
export const GUEST_LINE = 'Start free to make this. Your first 3 days are free.';
// What /api/me says for a guest: a customer of the in-house studio with no plan yet, so every tab shows what a member sees,
// prices in Rendr Dollars, nothing locked and nothing paid.
export const GUEST_ME = Object.freeze({ guest: true, role: 'customer', email: '', account: Object.freeze({ billing_mode: 'in_house', paid: false, plan: null, locked: null }), usage_tab: null, free_ad: null, setup: null, auto_mode: false });
// The empty answer of each read a guest's tab makes (the shape the tab destructures), first match wins; a read no row names
// answers an empty list page.
export const GUEST_READS = [
  [/^\/api\/me(\?|$)/, GUEST_ME],
  [/^\/api\/home-chat$/, { chats: [] }],
  [/^\/api\/home-chat\/rules$/, { rules: [] }],
  [/^\/api\/voices$/, { voices: [] }],
  [/^\/api\/tour$/, { seen: {} }],
  [/^\/api\/balance$/, { credits: 0, openai: null }],
  [/^\/api\/agent$/, { listening: false, listening_ms: 0, working: false, working_ms: 0 }],
  [/^\/api\/bounties$/, { bounties: [] }],
  [/^\/api\/ugc$/, { runs: [], left: null }],
  [/^\/api\/uploader$/, { draft: null, launches: [], snapshot: null, settings: null }],
  [/^\/api\/meta-stats/, { accounts: [], ads: [], totals: null }],
  [/^\/api\/setup\/ads$/, { status: null }],
  [/^\/api\/free-ad$/, { offer: false }],
  [/^\/api\/settings\/pronunciations$/, { words: [] }],
  [/^\/api\/edits$/, { items: [] }],
  [/^\/api\/tasks\/status/, { items: [] }],
];
export function guestRead(path) {
  const hit = GUEST_READS.find(([re]) => re.test(path));
  const out = hit ? hit[1] : { items: [], next_cursor: null };
  return typeof structuredClone === 'function' ? structuredClone(out) : JSON.parse(JSON.stringify(out));
}
function guestApi(method, path) {
  if (method === 'GET') {
    const out = guestRead(path);
    if (/^\/api\/me(\?|$)/.test(path)) noteBillingMode(out);
    return out;
  }
  try { guestOpen(); } catch { /* the refusal below still reaches the caller */ }
  throw new ApiError(401, 'guest', GUEST_LINE);
}
// The same refusal for the upload helpers that send with XMLHttpRequest instead of api() (uploader, edit, plan, ugc, brands):
// each calls this first, before it reads a token, so a guest's file never leaves the page (the skeptic saw the Ad Uploader's
// file input POST /api/launches/draft/ads with "Bearer null" for a guest, and the row showed "Your session ended").
export function guardGuest() {
  if (guestOpen) guestApi('POST', '');
}

// `signal`: an AbortSignal that stops the request (an upload's Cancel); the caller sees an 'aborted' error, never a network one.
export async function api(method, path, body, { binary = false, contentType, keepalive = false, headers: extra = {}, lines = null, consented = false, retried = false, signal = undefined, recoverVideo = false } = {}) {
  if (guestOpen) return guestApi(method, path);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await getToken({ force: attempt === 1 });
    if (!token) {
      // The session is still saved, so the token refresh only failed for now (no network, or the login service is busy).
      if (hasSession()) throw new ApiError(503, 'auth_unavailable', 'Could not reach Rendr. Check your internet and try again');
      break;
    }
    const headers = { Authorization: `Bearer ${token}` };
    // Hide brands is on in this browser: the Worker sends back only what is shown (web/shared/hide-brands.js).
    const since = savedSince();
    if (since) headers[HIDE_HEADER] = since;
    let payload = body;
    if (body !== undefined && !contentType) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    if (contentType) headers['Content-Type'] = contentType;
    Object.assign(headers, extra);
    const init = { method, headers, body: payload, keepalive, signal };
    let res;
    try { res = await fetch(path, init); }
    // No network (Wi-Fi off, a laptop just waking): never the browser's own words ("Failed to fetch", "Load failed").
    catch { if (signal?.aborted) throw new ApiError(0, 'aborted', 'Cancelled'); throw new ApiError(0, 'network_error', 'Could not reach Rendr. Check your internet and try again'); }
    if (res.status === 401 && attempt === 0) continue;
    if (binary && res.ok) return res.blob();
    if (lines && res.ok && /ndjson/.test(res.headers.get('Content-Type') || '') && res.body) return readLines(res, lines);
    let data = await res.json().catch(() => ({}));
    const endpoint = res.status === 423 && data.error === 'video_locked' && data.unlock_url && videoAccessJob(data.unlock_url);
    // A media operation stops before using the files. Retry that same request once after authorizing it.
    if (endpoint && endpoint.startsWith('operations/') && !(payload instanceof ReadableStream)
      && await (recoverVideo ? unlockVideoJob : unlockSavedVideo)(data.unlock_url).catch(() => false)) {
      res = await fetch(path, init);
      if (binary && res.ok) return res.blob();
      if (lines && res.ok && /ndjson/.test(res.headers.get('Content-Type') || '')) return readLines(res, lines);
      data = await res.json().catch(() => ({}));
    }
    if (res.status === 401) break;
    if (!res.ok && data.unlock_url) window.dispatchEvent(new CustomEvent('rendr-private-unlock',{detail:data.unlock_url}));
    // `data` keeps the refusal's extra fields (a checkout_url, a manage_url) for the caller.
    if (!res.ok && data.error === 'billing_consent_required' && askConsent && !consented && await askConsent()) {
      return api(method, path, body, { binary, contentType, keepalive, headers: extra, lines, consented: true, retried, signal });
    }
    let shown = false;
    if (!res.ok && data.usage === true && billingRefused && !retried) {
      let again = false;
      try { again = await billingRefused(data); shown = true; } catch { /* the error below still reaches the caller */ }
      if (again) return api(method, path, body, { binary, contentType, keepalive, headers: extra, lines, consented, retried: true, signal });
    }
    if (!res.ok && data.error === 'dispute_hold' && disputeHold) { try { disputeHold(); } catch { /* the error below still reaches the caller */ } }
    // `shown`: its pop-up already told the member, so the caller need not say it again (web/plan.js makeAd).
    if (!res.ok) throw Object.assign(new ApiError(res.status, data.error, data.message || 'Something went wrong'), { data, ...(shown ? { shown } : {}) });
    // Every page learns who pays the providers from its own account read, so prices show in the right money.
    if (method === 'GET' && /^\/api\/me(\?|$)/.test(path)) noteBillingMode(data);
    return data;
  }
  clearSession();
  location.replace('/login?logged_out=1');
  throw new ApiError(401, 'not_signed_in', 'Please log in');
}
