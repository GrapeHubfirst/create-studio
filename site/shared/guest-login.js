// A guest (a visitor who typed on the landing page and came into the studio with no account) is signed into nothing, so the
// account menu must not say "Log out" (Christian, 12-11: "It says Log out, which doesn't make sense because they're not signed
// into anything... Just put a big black and white login button"). This shows the black Log in pill in the top bar, just left of the
// avatar, and turns the menu's last line into Log in. Both go to the login page.
export const LOGIN_URL = '/login';
export const GUEST_WORDS = { login: 'Log in' };

export function applyGuestLogin(doc = document) {
  const pill = doc.getElementById('guest-login');
  if (pill) pill.hidden = false;
  const line = doc.querySelector('#logout > span');
  if (line) line.textContent = GUEST_WORDS.login;
  return { pill: Boolean(pill), line: Boolean(line) };
}
