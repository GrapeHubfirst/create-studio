// Where the "Connect your Meta account" card shows (2026-12-11: "The only place the Meta thing should pop up is if
// their Meta is not linked and then they go to ads, ad metrics, or launch ads... If it needs to be reconnected, it pops back up").
// Meta is linked when the member's AI agent has loaded their ad accounts (the Ad Uploader's snapshot). It needs a reconnect when
// the agent's last request was dismissed with a reason that starts "Reconnect Meta:" (worker/launch-recipe.js, an expired login).
// Pure logic, so web/stats.js, web/uploader.js and the tests share one decision.

// The only tabs that show the card. Setup, Home and every other tab never do (Settings has its own row).
export const META_CARD_TABS = ['stats', 'uploader'];

export const RECONNECT_REASON = /^\s*reconnect meta\b/i;

// 'connect' (never linked), 'reconnect' (the link expired) or null (linked, or this tab is not a Meta tab).
// `request` is the latest request the agent answered for this tab: { status, dismiss_reason }.
export function metaCardState({ tab, accounts = 0, request = null } = {}) {
  if (!META_CARD_TABS.includes(tab)) return null;
  const n = Array.isArray(accounts) ? accounts.length : Number(accounts) || 0;
  if (n === 0) return 'connect';
  if (request?.status === 'dismissed' && RECONNECT_REASON.test(request.dismiss_reason || '')) return 'reconnect';
  return null;
}

export const META_CARD_LINES = {
  connect: { title: 'Connect your Meta account', body: 'Your AI agent reads your ad results and sets up your ads as drafts. You log in with Facebook, and nothing goes live until you publish it in Meta.', button: 'Connect your Meta account' },
  reconnect: { title: 'Reconnect your Meta account', body: 'Meta asked you to log in again. Reconnect it so your stats and ads keep working.', button: 'Reconnect your Meta account' },
};
