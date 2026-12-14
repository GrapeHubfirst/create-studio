// Back to the top of the page a feature draws. Since the one workspace (Home chat revamp, round 6, W2) a feature's section
// lives in the Home frame's panel, whose scroll box is #hm-work-b, and the window itself no longer scrolls (the frame fills
// the screen). A plan or a brand opened from a list scrolled down, or a banner brought into view, scrolls that box; where
// there is no panel (a page without the frame, a test runtime) the window scrolls as before.
export function toTop(smooth = false) {
  const box = typeof document !== 'undefined' ? document.getElementById('hm-work-b') : null;
  const target = box || (typeof window !== 'undefined' ? window : null);
  if (!target) return;
  const opts = { top: 0, behavior: smooth ? 'smooth' : 'auto' };
  if (typeof target.scrollTo === 'function') target.scrollTo(opts); else target.scrollTop = 0;
}
