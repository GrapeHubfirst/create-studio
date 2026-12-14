// When the Earn pop-up opens by itself over the studio (Christian, 2026-11-23). Customers only; the caller checks that,
// and that no setup, lock or not-paid screen is up. Two reasons to open it:
//   - a pop-up day (Mondays and Thursdays unless the owner changes `days`), once on that day's first studio open;
//   - the owner's push (`push_at`): once for every member whose last showing is older than the push.
// The last showing is kept in this browser as {day: 'YYYY-MM-DD', at: ISO time}. Closing the pop-up needs no record:
// it was recorded when it opened, so it stays shut for the rest of that day.
export const DEFAULT_DAYS = [1, 4]; // Date.getDay(): 0 is Sunday, 1 Monday, 4 Thursday
export const STORE_KEY = 'cs-earn-popup';

export const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// The days a setting names, cleaned: whole numbers 0 to 6, each once, in order. Anything else falls back to the default.
export function cleanDays(days) {
  if (!Array.isArray(days)) return [...DEFAULT_DAYS];
  return [...new Set(days.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b);
}

// {open, record}: whether to open it now, and what to store when it opens.
export function earnPopupNow({ days = DEFAULT_DAYS, push_at = null } = {}, last = null, now = new Date()) {
  const today = localDay(now);
  const record = { day: today, at: now.toISOString() };
  const pushed = Boolean(push_at) && Date.parse(push_at) <= now.getTime() && (!last?.at || Date.parse(last.at) < Date.parse(push_at));
  if (pushed) return { open: true, record, why: 'push' };
  if (last?.day === today) return { open: false, record: null, why: 'shown_today' };
  if (cleanDays(days).includes(now.getDay())) return { open: true, record, why: 'day' };
  return { open: false, record: null, why: 'not_a_day' };
}

export function readLast(storage) {
  try { const v = JSON.parse(storage.getItem(STORE_KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; }
}
export function writeLast(storage, record) {
  try { storage.setItem(STORE_KEY, JSON.stringify(record)); } catch {}
}
