// Who pays the providers for the person looking: 'own_keys' (today: their own keys, and today's prices on screen) or
// 'in_house' (Rendr pays, and every price shows in Rendr Dollars). Learned from each GET /api/me (web/api.js calls
// noteBillingMode), so every tab reads one answer without app.js passing it around (PRD inhouse-ledger-pricing §9.4).
// Until /api/me answers it is 'own_keys', so nothing ever shows R$ to an account that is not in house.
import { markInHouse } from './auth.js';
import { setMark } from './shared/terms-mark.js';

let mode = 'own_keys';

export const billingMode = () => mode;

// Called with each /api/me answer. A change redraws whatever shows a price (the composer listens for the event).
export function noteBillingMode(me) {
  const next = me?.account?.billing_mode === 'in_house' ? 'in_house' : 'own_keys';
  if (me?.usage_tab?.consent === true) setMark(); // accepted once, on any device: public pages stop asking
  markInHouse(next === 'in_house'); // only an in-house browser notes its sign-ins (web/auth.js)
  if (next === mode) return;
  mode = next;
  // <html data-billing="in_house"> lets the stylesheet take the provider rows (API keys, the KIE balance,
  // Higgsfield credits) off an in-house member's screens, whatever order app.js shows them in (theme.css).
  if (typeof document !== 'undefined') document.documentElement.dataset.billing = mode;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('billing-mode', { detail: mode }));
}
