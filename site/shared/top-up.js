// The dock's "Top up" button (Christian, 12-11): it opens the Usage page and scrolls to the part where a member adds
// Rendr Dollars, the Auto-refill card and the packs under it (web/packs-ui.js refillSection and packsBlock), with 24px of air
// above, never under a header. Pure DOM helpers, so a test can pin them.
export const TOP_UP_GAP = 24;

// The first of the two sections on the page, in the page's own order (Auto-refill sits above the packs). When the account
// cannot buy (paused, tab unpaid) only the packs section is drawn, with its one line saying why, and that is the target.
export const topUpSection = (root) => root?.querySelector?.('.ar-sec, .rp-sec') || null;

// The Y the section's top sits at inside the scroll box: its place on screen, less the box's, plus how far the box is scrolled,
// less the gap. A section that has not risen in yet is drawn 18px lower by its entrance (theme.css .us-anim), so that is taken
// back out, or it would stop 18px short once it settles.
export function topUpTop(section, box, gap = TOP_UP_GAP) {
  const now = section.getBoundingClientRect().top;
  const base = box ? box.getBoundingClientRect().top : 0;
  const scrolled = box ? box.scrollTop : (typeof window !== 'undefined' ? window.scrollY || 0 : 0);
  let lift = 0;
  try { lift = new DOMMatrix(getComputedStyle(section).transform).m42 || 0; } catch { /* no matrix support: no entrance to undo */ }
  return Math.max(0, Math.round(now - base + scrolled - gap - lift));
}

// Scrolls the panel's box (#hm-work-b) there, smoothly. Returns false when the page has no such section yet.
export function scrollToTopUp(root, { smooth = true, gap = TOP_UP_GAP } = {}) {
  const section = topUpSection(root);
  if (!section) return false;
  const box = typeof document !== 'undefined' ? document.getElementById('hm-work-b') : null;
  const top = topUpTop(section, box, gap);
  const opts = { top, behavior: smooth ? 'smooth' : 'auto' };
  const target = box || (typeof window !== 'undefined' ? window : null);
  if (!target) return false;
  if (typeof target.scrollTo === 'function') target.scrollTo(opts); else target.scrollTop = top;
  return true;
}
