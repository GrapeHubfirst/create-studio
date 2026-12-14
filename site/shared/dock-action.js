// What a click on a dock item does, from the tab that is open and the tab clicked (Christian, 12-11, on staging: "If I'm on the
// image tab and then I click into the video tab... it shouldn't shrink and then reopen. It should just switch" and "I click the
// video tab and then I click it again. It should close the video tab and go back to the home tab"). Pure, so a test can pin it.
//   open   Home is showing: the clicked tab grows out of its dock item (the panel's opening).
//   swap   another tab is open: the words change in place with a quick fade, the panel stays put.
//   close  the open tab was clicked again, or Home was clicked: the panel closes with its normal motion and Home comes back.
//   none   Home clicked on Home.
//   scroll "Top up" clicked while Usage is open: the page only scrolls to Add Rendr Dollars, it never closes (Christian, 12-11).
// "topup" is not a tab of its own: from anywhere else it opens Usage the way the Usage item would (open from Home, swap from
// another tab) and then scrolls there.
export function dockAction(open, clicked) {
  const cur = open || 'home';
  if (!clicked) return 'none';
  if (clicked === 'home') return cur === 'home' ? 'none' : 'close';
  if (clicked === 'topup') return cur === 'usage' ? 'scroll' : cur === 'home' ? 'open' : 'swap';
  if (cur === 'home') return 'open';
  return clicked === cur ? 'close' : 'swap';
}
