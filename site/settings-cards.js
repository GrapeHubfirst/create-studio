// The Settings page's six cards (Christian, 2026-12-11, the anti-jumble rule): their order, and the plain words each card says,
// as pure functions so a test can hold them. web/app.html holds the markup and web/app.js fills it in from these.

// The cards, top to bottom, with the id of each one's section on the page.
export const SETTINGS_CARDS = [
  ['Your plan', 'settings-plan'],
  ['Video encryption', 'settings-privacy'],
  ['Rendr Dollars', 'settings-billing'],
  ['Auto refill', 'settings-refill'],
  ['Connect your AI', 'settings-connect'],
  ['Connect Meta', 'settings-meta'],
];

// "Billed monthly" or "Billed yearly"; nothing when the account carries no interval.
export const planBilling = (a) => (a?.billing?.interval === 'year' ? 'Billed yearly' : a?.billing?.interval === 'month' ? 'Billed monthly' : '');

// Whether Meta is connected, from GET /api/uploader (worker/launches.js uploaderView): no list of ad accounts yet is "off"; the
// newest refresh the member's AI could not do (not one they cancelled themselves) is "reconnect"; otherwise "on".
export function metaConnection(view) {
  if (!view?.snapshot) return 'off';
  const r = view.refresh;
  if (r?.status === 'dismissed' && r.dismiss_reason && r.dismiss_reason !== 'Cancelled') return 'reconnect';
  return 'on';
}
export const META_WORDS = {
  on: { state: 'Connected', button: 'Manage Meta' },
  off: { state: 'Not connected yet', button: 'Connect Meta' },
  reconnect: { state: 'Needs reconnecting', button: 'Reconnect Meta' },
};
