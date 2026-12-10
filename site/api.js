// Calls the Create Studio API with the session token; sends people to the login page when it ends.
import { getToken, clearSession, hasSession } from './auth.js';
import { HIDE_HEADER, savedSince } from './shared/hide-brands.js';

export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export async function api(method, path, body, { contentType, keepalive = false, headers: extra = {} } = {}) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await getToken({ force: attempt === 1 });
    if (!token) {
      // The session is still saved, so the token refresh only failed for now (no network, or the login service is busy).
      if (hasSession()) throw new ApiError(503, 'auth_unavailable', 'Could not reach Create Studio. Check your internet and try again');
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
    const res = await fetch(path, { method, headers, body: payload, keepalive });
    if (res.status === 401 && attempt === 0) continue;
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) break;
    if (!res.ok) throw new ApiError(res.status, data.error, data.message || 'Something went wrong');
    return data;
  }
  clearSession();
  location.replace('/login');
  throw new ApiError(401, 'not_signed_in', 'Please log in');
}
