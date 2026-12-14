// The two numbers the Usage tab's cards say in one plain sentence (Christian, 2026-12-11), as pure functions so a test
// can hold them. Nothing here charges anything: it only reads what the Worker already sent.
//
// How the money is spent (worker/usage-billing.js admitUsage, worker/packs.js spendBalanceFirst, checked 2026-12-11):
// the account's ledger is one net figure, what it owes minus what it has paid in. Rendr Dollars the member added are
// spent first: they bring that figure below zero, and the tab (what is owed) starts only once they run out. The card
// is charged when the figure reaches the limit. So the room before a charge is the limit, less the tab, plus the
// balance (a member has a balance or a tab, never both: they are the two sides of the one figure).

const cents = (v) => Math.round((Number(v) || 0) * 100 + 1e-9);
// A balance is shown rounded down, so nobody is told they have more than they do (worker/packs.js packsView).
const centsDown = (v) => Math.floor((Number(v) || 0) * 100 + 1e-9);

// `now` is the Usage tab's `now`: limit_usd, open_usd (the tab) and balance_rd (R$1 is $1 to the cent).
export function leftBeforeBilled(now) {
  const limit = cents(now?.limit_usd);
  const tab = cents(now?.open_usd);
  const balance = centsDown(now?.balance_rd ?? now?.credit_usd);
  return { left: Math.max(0, limit - tab + balance) / 100, tab: tab / 100, limit: limit / 100, balance: balance / 100 };
}

// Rendr's AI chat allowance: the percent used and about how many messages are left. `chat` is month_limits.ai_chat.
// Null for a plan with no allowance (Scale is unlimited). Never a price for a message.
export function chatAllowance(chat) {
  const included = Number(chat?.included_rd) || 0;
  if (!(included > 0)) return null;
  const used = Math.max(0, Number(chat.used_rd) || 0);
  const share = Math.min(1, used / included);
  const total = Number(chat.messages_included) || 0;
  return { percent: Math.round(share * 100), used_up: used >= included, messages_left: total > 0 ? Math.max(0, Math.round(total * (1 - share))) : null };
}
