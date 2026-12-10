// Supabase Auth over REST (no SDK). Session lives in localStorage and refreshes itself.
const KEY = 'cs_session';
const cfg = () => window.CS_CONFIG;

function store(s) {
  const session = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Number(s.expires_at) || Math.floor(Date.now() / 1000) + Number(s.expires_in || 3600) };
  try { localStorage.setItem(KEY, JSON.stringify(session)); } catch {}
  return session;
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

export async function login(email, password) {
  return store(await authCall('token?grant_type=password', { email, password }));
}

let refreshing = null;
export async function getToken({ force = false } = {}) {
  const s = load();
  if (!s) return null;
  if (!force && s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  refreshing ||= authCall('token?grant_type=refresh_token', { refresh_token: s.refresh_token })
    .then((d) => store(d).access_token)
    // Only Supabase refusing the refresh (400 or 401) ends the session. No network, a 429 or a 5xx keeps it, so a
    // laptop that wakes before its Wi-Fi is back stays logged in and the next call tries again.
    .catch((e) => { if (e.status === 400 || e.status === 401) clearSession(); return null; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

// Invite and password links land on /login with the session in the URL fragment.
export function takeSessionFromLink() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.get('access_token')) return null;
  history.replaceState(null, '', location.pathname);
  store({ access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_at: p.get('expires_at'), expires_in: p.get('expires_in') });
  return p.get('type') || 'magiclink';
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
