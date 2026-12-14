// Two more buttons in the dock's Settings group (Christian, 12-11): Usage and Top up. The dock (web/home.js) draws
// DECK_ITEMS in order, one button for each item whose tab is in the top bar and not hidden, so the two are added here, after
// Settings, with their own icons; their tabs are in web/app.html. Only an in-house account sees them: an own-keys account
// has no Rendr Dollars and no Usage page (GET /api/usage answers 404 not_in_house for it).
import { DECK_ITEMS } from './home.js';
import { icon } from './icons.js';
import { isInHouse } from './shared/pricing.js';

export const DOCK_EXTRAS = [
  { tool: 'usage', group: 'settings', icon: icon('gauge', 20) },
  { tool: 'topup', group: 'settings', icon: icon('wallet', 20) },
];

export function addDockExtras(items = DECK_ITEMS) {
  for (const x of DOCK_EXTRAS) if (!items.some((i) => i.tool === x.tool)) items.push({ ...x });
  return items;
}

// The two tabs' visibility from the account: both for an in-house account, neither for anyone else.
export function showDockExtras(doc, account) {
  const on = isInHouse(account);
  for (const id of ['tab-usage', 'tab-topup']) { const b = doc.getElementById(id); if (b) b.hidden = !on; }
  return on;
}
