// The payment a buyer just made. Whop's checkout sends them back to /login with ?payment_id=pay_… in the address, and
// the login page carries that id into Sign in with Whop (/auth/whop/start?paid=…). The Worker reads the payment from
// Whop to learn which Whop account paid, because a buyer who typed another email at checkout paid on a second Whop
// account while their browser stays signed in to the first (worker/whop.js, "A plan paid on another Whop account").
// It is kept a day in this browser, the same window the Worker accepts a payment for (PAYMENT_FRESH_MS).
export const PAID_KEY = 'cs_paid';
export const PAID_KEEP_MS = 24 * 60 * 60 * 1000;
const PAY_RE = /^pay_[A-Za-z0-9]{6,40}$/;

// The payment this visit carries: one from the address (to store), else a stored one under a day old.
export function currentPaid(search, stored, now = Date.now()) {
  const id = new URLSearchParams(search || '').get('payment_id');
  if (id && PAY_RE.test(id)) return { id, at: now, fresh: true };
  let s = null;
  try { s = typeof stored === 'string' ? JSON.parse(stored) : stored; } catch { s = null; }
  if (!s || typeof s.at !== 'number' || now - s.at > PAID_KEEP_MS || !PAY_RE.test(String(s.id || ''))) return null;
  return { id: s.id, at: s.at, fresh: false };
}

// The Sign in with Whop address. `switchAccount` makes Whop ask who is signing in.
export function whopStartHref({ next = null, paid = null, switchAccount = false } = {}) {
  const q = new URLSearchParams();
  if (switchAccount) q.set('switch', '1');
  if (next) q.set('next', next);
  if (paid?.id) q.set('paid', paid.id);
  const s = q.toString();
  return `/auth/whop/start${s ? `?${s}` : ''}`;
}
