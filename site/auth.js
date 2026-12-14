// Supabase Auth over REST (no SDK). Session lives in localStorage and refreshes itself.
const KEY = 'cs_session';
const cfg = () => window.CS_CONFIG;

function store(s) {
  const session = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Number(s.expires_at) || Math.floor(Date.now() / 1000) + Number(s.expires_in || 3600) };
  try { localStorage.setItem(KEY, JSON.stringify(session)); } catch {}
  return session;
}
// Our own note of each sign-in and session refresh (worker/billing-evidence.js recordSignIn: kept for in-house accounts
// as dispute evidence). Fire and forget: it never slows or fails the sign-in. Sent only from a browser whose /api/me
// said in-house (markInHouse), so own-keys members never pay a request for it (review finding, 2026-12-05).
const IN_HOUSE = 'cs_in_house';
const inHouseHere = () => { try { return localStorage.getItem(IN_HOUSE) === '1'; } catch { return false; } };
function noteSession(kind, token) {
  if (!token || !inHouseHere()) return;
  try {
    fetch('/api/evidence/session', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ kind }) }).catch(() => {});
  } catch {}
}
// web/billing-mode.js, from each /api/me: whether this browser's account is in-house. The first time it is, the sign-in
// that came before is noted then (on a new browser the sign-in happens before the app knows).
export function markInHouse(on) {
  const was = inHouseHere();
  try { if (on) localStorage.setItem(IN_HOUSE, '1'); else localStorage.removeItem(IN_HOUSE); } catch {}
  if (on && !was) noteSession('sign_in', load()?.access_token);
}
function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } }
export function clearSession() { try { localStorage.removeItem(KEY); } catch {} }
// Whether this browser still holds a session, so a caller can tell "logged out" from "the refresh failed for now".
export const hasSession = () => Boolean(load());

async function authCall(path, body, token) {
  const res = await fetch(`${cfg().supabaseUrl}/auth/v1/${path}`, {
    method: body ? (path === 'user' ? 'PUT' : 'POST') : 'GET',
    headers: { apikey: cfg().publishableKey, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.msg || data.error_description || data.message || 'Something went wrong'), { status: res.status });
  return data;
}

// What the email login says when it does not go through (F22): a plain line with a next step, never Supabase's or the
// browser's own words (its rate limit line, "Failed to fetch", "Load failed"). The lines live in this .js file because the
// translator's harvest (scripts/i18n-harvest.mjs) reads .js files and skips a page's inline script.
export const NO_CONNECTION = 'Could not reach Rendr. Check your internet and try again';
const WRONG_LOGIN = 'That email and password do not match. Check them and try again.';
const LOGIN_DOWN = 'Could not check your login just now. Try again in a minute';

// What each sign-in button says while its request runs (web/join.html, web/login.html; F21). Kept here for the same reason.
export const BUSY_LABEL = { join: 'Creating your account…', login: 'Logging in…', password: 'Saving…' };

export async function login(email, password) {
  let data;
  try { data = await authCall('token?grant_type=password', { email, password }); }
  // No answer at all is the connection; 400 is Supabase's invalid_credentials; a 429 or a 5xx is Supabase busy or down,
  // which worker/auth.js answers with the same line.
  catch (e) { throw new Error(!e.status ? NO_CONNECTION : e.status === 400 ? WRONG_LOGIN : LOGIN_DOWN); }
  const session = store(data);
  noteSession('sign_in', session.access_token);
  return session;
}

let refreshing = null;
export async function getToken({ force = false } = {}) {
  const s = load();
  if (!s) return null;
  if (!force && s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  refreshing ||= authCall('token?grant_type=refresh_token', { refresh_token: s.refresh_token })
    .then((d) => { const t = store(d).access_token; noteSession('refresh', t); return t; })
    // Only Supabase refusing the refresh (400 or 401) ends the session. No network, a 429 or a 5xx keeps it, so a
    // laptop that wakes before its Wi-Fi is back stays logged in and the next call tries again.
    .catch((e) => { if (e.status === 400 || e.status === 401) clearSession(); return null; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

// Invite and password links from Supabase land on /login with a one-time session in the URL fragment. A Whop sign-in
// does NOT: it hands the session over through an HttpOnly cookie (adoptWhopSession), so no token rides in the URL.
export function takeSessionFromLink(hash = location.hash.slice(1)) {
  const p = new URLSearchParams(hash);
  if (!p.get('access_token')) return null;
  history.replaceState(null, '', location.pathname);
  store({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_at: p.get('expires_at'), expires_in: p.get('expires_in') });
  noteSession('sign_in', p.get('access_token'));
  return p.get('type') || 'magiclink';
}

// Trades the HttpOnly handoff cookie the Whop callback set for the session, once. The cookie is only present in the
// browser that just finished signing in, so a /login#type=whop link opened anywhere else gets nothing to store.
export async function adoptWhopSession() {
  const res = await fetch('/auth/whop/session', { method: 'POST', headers: { Accept: 'application/json' } });
  if (!res.ok) throw Object.assign(new Error('That sign-in took too long. Try again.'), { status: res.status });
  noteSession('sign_in', store(await res.json()).access_token);
  return 'whop';
}

export async function setPassword(password) {
  const token = await getToken();
  if (!token) throw new Error('This link has expired. Ask for a new one');
  await authCall('user', { password }, token);
}

// The signed-in person's Supabase user (created_at and any name Whop shared), for the membership card.
export async function getUser() {
  const token = await getToken();
  return token ? authCall('user', null, token) : null;
}

export async function logout() {
  const token = load()?.access_token;
  clearSession();
  if (token) fetch(`${cfg().supabaseUrl}/auth/v1/logout`, { method: 'POST', headers: { apikey: cfg().publishableKey, Authorization: `Bearer ${token}` } }).catch(() => {});
}
