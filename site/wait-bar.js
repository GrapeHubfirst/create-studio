// A simple progress bar for a wait that has no real progress to report (the owner, 2026-12-07: the script writer takes
// 30 to 40 seconds and a button saying "Writing…" looked dead). It fills on an ease-out curve over about `ms`
// milliseconds and holds just short of full until finish() is called when the answer arrives; then it completes.
// Reusable by any wait: waitBar({ ms, label }) returns {el, finish, stop}. Draws only from the clock, so a page that
// redraws can build a new bar from the same `startedAt` and carry on from where the last one was.

// The share filled `elapsed` ms into a wait meant to take `ms`: 0 at the start, about 90% at `ms`, never 100%.
export function easedShare(elapsed, ms = 35000) {
  const t = Math.max(0, Number(elapsed) || 0) / Math.max(1, ms);
  return 0.97 * (1 - Math.exp(-3 * t));
}

// `onTick(pct)` hears every draw's whole percent, so a caller can write it beside the bar (the Home chat, round 5 A17).
export function waitBar({ ms = 35000, label = '', startedAt = Date.now(), tick = 200, onTick = null } = {}) {
  const el = document.createElement('div');
  el.className = 'wait-bar';
  el.setAttribute('role', 'progressbar');
  el.setAttribute('aria-valuemin', '0'); el.setAttribute('aria-valuemax', '100');
  if (label) el.setAttribute('aria-label', label);
  const fill = document.createElement('i');
  fill.className = 'wait-bar-fill';
  el.append(fill);
  let timer = null;
  const set = (share) => {
    const pct = Math.round(Math.min(1, share) * 100);
    fill.style.width = `${(Math.min(1, share) * 100).toFixed(1)}%`;
    el.dataset.pct = String(pct);
    el.setAttribute('aria-valuenow', String(pct));
    if (typeof onTick === 'function') onTick(pct);
  };
  const stop = () => { clearInterval(timer); timer = null; };
  const draw = () => { if (!el.isConnected && timer) { stop(); return; } set(easedShare(Date.now() - startedAt, ms)); };
  set(easedShare(Date.now() - startedAt, ms));
  timer = setInterval(draw, tick);
  return { el, stop, finish: () => { stop(); el.classList.add('done'); set(1); } };
}
