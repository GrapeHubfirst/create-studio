// The gentle "connect your own AI" pop-up (2026-12-11: "If they don't connect the MCP and they're just using Rendr's
// AI, give them a pop-up every few days ... you could save money if they connect the MCP"). Pure timing and who sees it; the
// pop-up itself is web/ai-nudge-ui.js. The last showing is kept in this browser, per profile, as {first, shown}.
export const NUDGE_KEY = 'cs-ai-nudge';
export const NUDGE_GAP_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

// Who gets it: an in-house member whose setup is done, who chose Rendr's AI and has no AI of their own connected.
// `ai` is aiConnection(account): 'off' means no connector grant. 'quiet' (a grant that was not seen this week) and null
// (no connector at all, own keys) never get it.
export function eligibleForAiNudge({ inHouse, ai, choice, setupDone = true } = {}) {
  return Boolean(inHouse && setupDone && ai === 'off' && choice === 'rendr_ai');
}

// {show, record, why}: whether to open it now, and what to store (null: store nothing). The first time an eligible member
// is seen only starts the clock, so it never opens in the session right after setup. After that, at most once every 3 days.
export function aiNudgeNow(who, last = null, now = new Date()) {
  if (!eligibleForAiNudge(who)) return { show: false, record: null, why: 'not_eligible' };
  const t = now.getTime();
  const first = Date.parse(last?.first || '');
  if (!Number.isFinite(first)) return { show: false, record: { first: now.toISOString(), shown: null }, why: 'first_session' };
  const shown = Date.parse(last?.shown || '');
  const since = Number.isFinite(shown) ? shown : first;
  if (t - since < NUDGE_GAP_DAYS * DAY_MS) return { show: false, record: null, why: 'too_soon' };
  return { show: true, record: { first: last.first, shown: now.toISOString() }, why: 'due' };
}

const keyFor = (profile) => `${NUDGE_KEY}:${String(profile || '').toLowerCase()}`;
export function readNudge(storage, profile) {
  try { const v = JSON.parse(storage.getItem(keyFor(profile)) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; }
}
export function writeNudge(storage, profile, record) {
  try { storage.setItem(keyFor(profile), JSON.stringify(record)); } catch {}
}

export const NUDGE_LINES = {
  title: 'Use your own AI for free',
  body: "Your own Claude or ChatGPT can run Rendr for you at no AI cost, and it doesn't use up your Rendr AI messages.",
  go: 'Connect your AI',
  later: 'Not now',
};
