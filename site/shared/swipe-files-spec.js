// Swipe Files' limits (PRD swipe-engine-swipe-files §9 item 2), which the Worker checks and the Swipe tab shows.
// Saved ads are kept until deleted (R2 swipes/, no 30-day rule), so the caps are what bounds the storage.
import { LIMITS } from './edit-spec.js';

export const SWIPE_FILE_LIMITS = {
  folders: 50,
  adsPerFolder: 200,
  adsPerPerson: 1000,
  nameChars: 80,
  adNameChars: 200,
  videoBytes: LIMITS.uploadBytes,
  imageBytes: 30 * 1024 * 1024,
};
// How long a pressed Swipe on a shared folder waits in the viewer's browser for them to sign up.
export const PENDING_SWIPE_KEY = 'cs_pending_swipe';
export const PENDING_SWIPE_MS = 7 * 24 * 60 * 60 * 1000;

// The pending Swipe in this browser ({token, ad_id, at} under PENDING_SWIPE_KEY), or null when there is none, it is
// malformed, or it is older than 7 days. The studio claims it once after login (web/app.js). ad_id null is the whole
// folder with no swipe (a partner's landing page, web/adam.js): the folder is copied and opened.
const TOKEN_RE = /^[A-Za-z0-9]{16,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// {library, at} is a built-in Swipe File to claim whole (worker/library.js; Adam's /adam pages, 2026-11-16).
const LIBRARY_RE = /^[a-z0-9-]{2,40}$/;
export function pendingSwipe(stored, now = Date.now()) {
  let p = null;
  try { p = typeof stored === 'string' ? JSON.parse(stored) : stored; } catch { p = null; }
  if (p && typeof p.library === 'string') {
    if (!LIBRARY_RE.test(p.library) || typeof p.at !== 'number' || now - p.at > PENDING_SWIPE_MS || p.at > now + 60000) return null;
    return { library: p.library, at: p.at };
  }
  if (!p || !TOKEN_RE.test(String(p.token)) || !(p.ad_id === null || UUID_RE.test(String(p.ad_id))) || typeof p.at !== 'number') return null;
  if (now - p.at > PENDING_SWIPE_MS || p.at > now + 60000) return null;
  return { token: p.token, ad_id: p.ad_id, at: p.at };
}

// Where Swipe on a shared Swipe File goes: the studio when this browser holds a session (it claims the swipe there),
// else the landing page's Pricing (pricing tiers §9.8), where the visitor picks a plan; the sharer's affiliate link is
// kept 30 days (cs_ref) and goes onto the plan they pick, and the pressed ad (cs_pending_swipe) waits for their login.
export const PRICING_URL = '/#pricing';
export function swipeTarget({ signedIn }) {
  return signedIn ? '/app' : PRICING_URL;
}
