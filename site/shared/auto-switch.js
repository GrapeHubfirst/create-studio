// The Auto mode switch's one rule (D-84): going from off to on asks first and is saved as on only after a yes. Going
// from on to off never asks. Kept here, away from the page, so the rule is tested as the page runs it.
// `isOn` is what the switch shows now. `confirm()` resolves true (Turn on Auto mode) or false (Cancel). `save(on)`
// stores the choice on the person's account and resolves what is now stored. The result is what the switch shows next.
//
// `latest()` is what the server last said the switch is (the page reads it every 10 seconds). Cancel saves nothing,
// so after it the switch shows that, not "off": another window may have turned Auto mode on while the pop-up was
// open, and the switch must never say off while the account says on (D-88). Without `latest`, Cancel shows off.
export async function flipAuto(isOn, { confirm, save, latest }) {
  if (isOn) return (await save(false)) === true;
  if (!(await confirm())) return latest ? latest() === true : false;
  return (await save(true)) === true;
}

// What the switch shows after the server's word on it (D-88), or null to leave it as it is. The page asks the server
// every 10 seconds and on coming back to the window, so no open window says off while the account says on. `server` is
// true or false; anything else means the switch could not be read just now, and the page keeps what it shows. While a
// click is being settled (`busy`) the switch is left alone: the click's own answer decides.
export const followSwitch = (shown, server, busy = false) => (typeof server !== 'boolean' || busy || server === shown ? null : server);

// What gives way, in order, when the top bar's right side would run under the tab pill: the listening status goes to
// its short words ("Listening", "Not listening"), then to its dot alone (the words stay in its tip), and last the tab
// pill itself, which scrolls as it does on a phone. The words "Auto mode" are not on the list: they never leave the
// switch. The two steps that once dropped the balances are gone with them (D-87: they live on the membership card).
// 'tight' (2026-11-15) narrows the space inside each tab before the pill is made to scroll: the Swipe tab made the
// owner's bar 12 tabs, and at 1280 wide the last one ran past the pill.
export const FIT_STEPS = ['short', 'dot', 'tight', 'squeeze'];
