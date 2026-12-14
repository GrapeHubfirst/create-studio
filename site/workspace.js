// The one workspace (Home chat revamp, round 6, W2, 2026-12-10). Christian, 12-10 1:00 am: "we keep just the Mac bar thing at
// the bottom and if they click a different feature it kind of expands onto this main workspace screen, which is by default the
// home screen. Like they click Plan and this cool animation comes up and now the Plan features are in, replacing the 'what
// should we build' AI chat box, and the same thing for the rest of them: the features kind of fluidly expand into this one
// workspace area, not multiple different tabs."
//
// So the dock at the foot is the only navigation, and a feature never opens as another tab page. Its own section (#page-plan,
// #page-create and the rest, with every id, listener and line of code it had) is moved once into the panel this class owns,
// inside the Home frame's middle column where the thread and the chat bar sit, and shown there. The header and the dock stay
// where they are; the rail (the chat list) belongs to the chat alone and leaves with it (round 7, W7; Christian, 12-10 5:50 pm:
// "the chat sidebar should go away, because that's only for the chatbot"): home.css slides it out on the frame's work state and
// the panel takes the whole width between the header and the dock. Home brings the chat and the rail back.
//
// The opening (round 7, W7; "make sure that the animation is cool when it opens"): the frame's data-ws-open attribute picks one
// of four, all on the motion tokens and all under 450 ms, so a one-word change in home.js (OPEN_STYLE) picks another:
//   dock   the clicked dock item expands into the panel the way macOS opens an app from its dock (a FLIP from the item's box to
//          the panel's, over the dock); the chat is gone the moment the motion starts and the panel's words wait until it is 80
//          percent grown (round 8, W12, brief L10). Home shrinks it back into the item it came from; one feature to another
//          just swaps the words in place with a 150 ms fade (12-11; it used to shrink into the old item and grow out of the new one).
// The rail (the chat list) has one rule (round 8, W12, brief L7): closed by default, closed again by anything that opens here (a
// feature, a split, a pane), open only from its own toggle on plain Home; home.js owns the toggle, closeRail() the closing.
//   sheet  the panel rises from behind the dock as one glass sheet on the soft spring while the chat slides up and out; Home
//          slides it back down behind the dock.
//   flip   the dock icon flies into the panel's header mark (a clone of the icon, a FLIP from the dock to the mark) while the
//          panel fades up and its rows step in 20 ms apart; Home flies the icon back.
//   bar    the round 6 motion: the chat bar grows into the panel (the fallback when the attribute is missing).
// Reduced motion gets a fade and no movement, whatever the attribute says. app.js still owns the routing (setTab, the hash,
// Back and Forward, deep links): it tells the Home tab which tool is open, and the Home tab calls open or close here.
//
// The split screen (round 7, W9; Christian, 12-10 5:50 pm: "drag a feature to the side and it kind of split-screens it ... an
// adaptive workspace"): a dock item, or the grip at the top of an open feature's panel, dragged toward an edge of the column
// shows a drop zone (web/split-layout.js zoneAt, the glass outline .ws-drop) and, dropped, splits the column into two panes along
// that edge: the dragged feature in the new pane, what was open in the other (the chat by default). The layout itself is plain
// data in web/split-layout.js ({ open, other, edge, ratio }); this class draws it: the column becomes a grid (home.css reads the
// --ws-* vars written on it), the chat's parts and the panels take their grid areas, the divider .ws-div drags to resize (at least
// 360 px a pane across, 240 up and down), each pane's x closes it back to one pane. The chat is never put in a panel: one feature
// uses this panel, a second feature uses the second panel (#hm-work-2), so every section keeps its code, ids and events. The chat
// is one box (.hm-chatbox) that takes one grid area while it is a pane. The dock still opens a feature in the open pane; a feature
// already in a pane just becomes the open one where it stands. The hash carries the split in its first word
// (`#home+plan:right`, read by app.js route(), written through hashFor), the browser remembers the layout (localStorage, in a
// try/catch), and under 900 px wide nothing splits.
import { single, split, openIn, resize, minFor, closePane, hashFor, make, same, restore, storedRatio, serialize, zoneAt, grid, axis, opposite, pageOf, canSplit, DIVIDER } from './split-layout.js';

// The transform that puts an element whose layout box is `box` over `target` (both getBoundingClientRect results): the centres
// meet and the sizes match. Read against transform-origin 50% 50%.
export function flipTransform(target, box) {
  if (!box?.width || !box?.height) return '';
  const sx = target.width / box.width;
  const sy = target.height / box.height;
  const dx = (target.left + target.width / 2) - (box.left + box.width / 2);
  const dy = (target.top + target.height / 2) - (box.top + box.height / 2);
  const n = (v) => Math.round(v * 100) / 100;
  return `translate(${n(dx)}px, ${n(dy)}px) scale(${n(sx)}, ${n(sy)})`;
}

export const OPEN_STYLES = ['dock', 'sheet', 'flip', 'bar'];
const VARS = ['--ws-x', '--ws-w', '--ws-b'];
const BOX = ['top', 'left', 'width', 'height'];
// The grid the column draws while split (home.css reads these off .hm-main): the templates and one area per part.
const GRID_VARS = ['--ws-cols', '--ws-rows', '--ws-chat', '--ws-p1', '--ws-p2', '--ws-div', '--ws-deck'];
const SHOW_AT = 0.8; // the share of the grow at which the panel's words (and a Create tab's composer) come in (brief L10)
export const SPLIT_KEY = 'cs-ws-split';
// The words on the split screen's controls (set here, not in the markup: this file is read by no translator yet, package K).
export const WORDS = { grip: 'Drag to the side to split the screen', close: 'Close this pane' };

export class Workspace {
  // hm: the .hm frame; main: its .hm-main column; panel: #hm-work; body: #hm-work-b (the scroll box the sections live in);
  // bar: #hm-form, the chat bar the panel grows from. `ms` is the fallback that ends a motion when transitionend never comes
  // (a tab hidden mid-motion, a test runtime that lays nothing out); 0 turns the motion off.
  // The split screen's parts (round 7, W9): panel2 is #hm-work-2 (the second feature's panel), divider #ws-div, drop #ws-drop (the
  // drop zone's outline), chatHead #ws-chat-h (the chat pane's strip with its x); `section` answers a tab's own section element.
  // `onLayout` runs after every redraw of the panes, so the frame can mark the dock (home.js syncDeck).
  constructor({ hm, main, panel, body, bar, ms = 460, panel2 = null, divider = null, drop = null, chatHead = null, section = null, onLayout = null }) {
    Object.assign(this, { hm, main, panel, body, bar, ms, tab: 'home', timer: null, mounted: new Set(), flier: null, pinned: [], onLayout });
    Object.assign(this, { panel2, body2: panel2?.querySelector('.hm-work-b') || null, divider, drop, chatHead, sectionFn: section, layout: single('home'), seen: new Set(), restored: false, otherEl: null, drag: null, dragging: false, entering: null, grip: null, showTimer: null });
    this.chat = main?.querySelector?.('.hm-chatbox') || null; // the chat's one box (round 8, W12)
    if (typeof ResizeObserver !== 'undefined' && panel) new ResizeObserver(() => { if (!this.moving()) this.fit(); }).observe(panel);
    if (typeof window !== 'undefined') window.addEventListener('resize', () => { if (this.layout.other) this.render(); else if (!this.moving()) this.fit(); });
    this.dress();
    this.bindSplit();
  }

  get isOpen() { return Boolean(this.panel) && !this.panel.hidden && !this.panel.classList.contains('is-out'); }
  moving() { return Boolean(this.panel) && (this.panel.classList.contains('is-in') || this.panel.classList.contains('is-out') || this.panel.classList.contains('is-fade') || this.panel.classList.contains('is-shrink')); }
  // The card duration (liquid.css --hm-card), for the one timer the motion keeps: when the words come in.
  card() { try { return parseFloat(getComputedStyle(this.hm).getPropertyValue('--hm-card')) || 320; } catch { return 320; } }
  motion() { return this.ms > 0; }
  reduced() { return typeof matchMedia === 'function' && Boolean(matchMedia('(prefers-reduced-motion: reduce)')?.matches); }
  // Which opening the frame asks for (data-ws-open on .hm); anything else is the round 6 bar grow.
  style() { const s = this.hm?.dataset?.wsOpen; return OPEN_STYLES.includes(s) ? s : 'bar'; }
  deck() { return this.main?.querySelector('#hm-deck') || null; }
  dockItem(tab) { return /^[\w-]+$/.test(tab || '') ? this.deck()?.querySelector(`[data-tool="${tab}"]`) || null : null; }
  radius(el) { try { return (el && getComputedStyle(el).borderRadius) || ''; } catch { return ''; } }

  // A feature's section (and the page header app.js shares between the tabs) is moved into the panel once and stays there.
  mount(el) {
    if (!el || !this.body) return;
    if (el.parentElement !== this.body) this.body.append(el);
    this.mounted.add(el);
  }
  mountHead(el) {
    if (!el || !this.body) return;
    if (el.parentElement !== this.body || this.body.firstElementChild !== el) this.body.prepend(el);
  }

  // Open a feature in the panel. From the chat, the opening plays (see the top of the file); from another feature, the words
  // change in place. Everything the opening starts from (the dock item, its icon, the chat's boxes) is read before the frame
  // changes state, because the rail's track collapses with it.
  open(tab, section, head = null) {
    if (!this.panel) return;
    this.seen.add(pageOf(tab));
    if (this.layout.other) { this.openSplit(tab, head); return; } // two panes: the dock changes the open pane in place (round 7, W9)
    this.layout = single(tab);
    const fromChat = !this.isOpen;
    const style = this.style();
    const item = fromChat ? this.dockItem(tab) : null;
    const src = fromChat ? this.source(style, item) : null;
    const chat = fromChat && style !== 'bar' && style !== 'dock' ? this.chatBoxes() : null; // the dock opening pins nothing: the chat is gone at once
    const was = this.tab;
    this.cancel();
    this.mountHead(head);
    this.mount(section);
    this.tab = tab;
    this.panel.hidden = false;
    this.hm?.classList.add('is-work');
    this.closeRail(); // a feature opened: the rail closes (brief L7)
    this.render();
    if (this.body) this.body.scrollTop = 0;
    if (fromChat) this.enter(style, src, item, chat);
    else if (was !== tab) this.crossfade(); // one feature to another: the words fade in place, the panel never shrinks and reopens (12-11)
    else this.swap();
    this.fit();
  }

  // Where the opening starts: the dock item's box, the dock's box (the sheet rises from it), the dock icon's box (the flip), or
  // the chat bar's box. A tab with no dock item (Admin opens from the account menu) starts from the bar.
  source(style, item) {
    const bar = () => this.bar?.getBoundingClientRect() || null;
    if (style === 'dock') return item?.getBoundingClientRect() || bar();
    if (style === 'sheet') return this.deck()?.getBoundingClientRect() || bar();
    if (style === 'flip') return item?.querySelector('svg')?.getBoundingClientRect() || null;
    return bar();
  }

  // Home: the chat and the rail come back and the panel leaves the way it came.
  close() {
    if (!this.panel) return;
    this.seen.add('home');
    if (this.layout.other) { this.openSplit('home', null); return; } // two panes: the chat takes the open pane, or is marked where it is
    this.layout = single('home');
    if (this.panel.hidden) return;
    if (this.panel.classList.contains('is-out')) return; // already on its way out
    this.cancel();
    const p = this.panel;
    const style = this.style();
    const box = p.getBoundingClientRect();
    const item = this.dockItem(this.tab); // the item the feature came from: the dock opening shrinks the panel back into it (brief L3)
    const mark = style === 'flip' ? this.body?.querySelector('.ws-mark')?.getBoundingClientRect() : null;
    this.hm?.classList.remove('is-work', 'drawer');
    this.tab = 'home';
    this.render();
    this.fit();
    if (!this.motion()) { p.hidden = true; this.settle(); return; }
    // The column's box is read now, after the work state is gone: the rail's track is back, so the column starts further in.
    const host = this.main?.getBoundingClientRect();
    if (this.reduced() || !host || !box.width) { this.fadeOut(); return; }
    // The panel leaves the flow and floats where it was, so the thread and the bar take their places under it at once.
    p.classList.add('is-out');
    p.style.top = `${box.top - host.top}px`; p.style.left = `${box.left - host.left}px`;
    p.style.width = `${box.width}px`; p.style.height = `${box.height}px`;
    void p.offsetWidth;
    if (style !== 'bar') this.hm?.classList.add('is-return'); // the chat plays the opening's return (home.css)
    if (style === 'dock') {
      const into = item || this.dockItem('home');
      const to = into?.getBoundingClientRect() || this.bar?.getBoundingClientRect();
      p.style.transform = to?.width ? flipTransform(to, box) : 'scale(0.9)';
      p.style.borderRadius = this.radius(into || this.bar);
    } else if (style === 'sheet') {
      const dock = this.deck()?.getBoundingClientRect();
      p.style.transform = `translateY(${Math.round(Math.max(0, (dock?.top ?? box.bottom) - box.top))}px) scale(0.97)`;
    } else if (style === 'flip') {
      p.style.transform = 'translateY(8px) scale(0.97)';
      const svg = item?.querySelector('svg');
      const icon = svg?.getBoundingClientRect();
      if (svg && icon?.width && mark?.width) this.flyIcon(svg, mark, icon, null);
    } else {
      const to = this.bar?.getBoundingClientRect();
      p.style.transform = to?.width ? flipTransform(to, box) : 'scale(0.9)';
    }
    p.style.opacity = '0';
    this.after(() => { p.hidden = true; this.settle(); });
  }

  // The opening from the chat: the panel is laid out whole at its final size first, then drawn where the motion starts and
  // released. `src` is the box it starts from (see source), `chat` the chat's boxes before the frame changed.
  enter(style, src, item, chat) {
    const p = this.panel;
    if (!this.motion()) { this.settle(); return; }
    if (this.reduced()) { this.fadeIn(); return; }
    const to = p.getBoundingClientRect();
    if (!to.width || !to.height) { this.settle(); return; }
    if (style === 'sheet') { this.leave(chat); this.rise(src, to); return; }
    if (style === 'flip') { this.leave(chat); this.flipIn(src, to, item); return; }
    if (style === 'dock' && item && src?.width) { this.leave(chat); this.grow(src, to, this.radius(item)); return; }
    if (src?.width) this.grow(src, to, this.radius(this.bar)); // the round 6 motion: the bar grows into the panel
    else this.settle();
  }

  // The panel grows out of `from` (the bar's box, or the dock item's): drawn over it by one transform, then released. Its words
  // are laid out at the final size from the first frame and out of sight until the panel is 80 percent grown (is-show).
  grow(from, to, radius) {
    const p = this.panel;
    p.classList.add('is-grow');
    p.style.transform = flipTransform(from, to);
    p.style.borderRadius = radius;
    void p.offsetWidth;
    p.classList.remove('is-grow');
    p.classList.add('is-in');
    p.style.transform = '';
    p.style.borderRadius = '';
    this.motionStart();
    this.after(() => this.settle());
  }

  // A motion starts: a Create tab's composer (fixed, outside the frame) is out of sight (home.css body.ws-motion) and the panel's
  // words wait; both come in at 80 percent of the card duration. settle() clears everything if the motion ends first.
  motionStart() {
    if (typeof document === 'undefined') return;
    document.body.classList.add('ws-motion');
    clearTimeout(this.showTimer);
    this.showTimer = setTimeout(() => { this.showTimer = null; this.panel.classList.add('is-show'); document.body.classList.remove('ws-motion'); }, Math.round(this.card() * SHOW_AT));
  }

  // The sheet: the panel starts with its top at the dock's top, behind the dock, a little smaller and clear, and rises on the
  // spring (the easing is home.css's, by the attribute).
  rise(dock, to) {
    const p = this.panel;
    p.classList.add('is-grow');
    p.style.transform = `translateY(${Math.round(Math.max(0, (dock?.top ?? to.bottom) - to.top))}px) scale(0.97)`;
    p.style.opacity = '0';
    void p.offsetWidth;
    p.classList.remove('is-grow');
    p.classList.add('is-in');
    p.style.transform = '';
    p.style.opacity = '';
    this.motionStart();
    this.after(() => this.settle());
  }

  // The flip: the panel fades up from a touch lower and smaller while its rows step in (home.css), and the dock icon's clone
  // flies into the header mark, which carries the same icon from then on.
  flipIn(icon, to, item) {
    const p = this.panel;
    p.classList.add('is-grow');
    p.style.transform = 'translateY(8px) scale(0.97)';
    p.style.opacity = '0';
    void p.offsetWidth;
    p.classList.remove('is-grow');
    p.classList.add('is-in');
    p.style.transform = '';
    p.style.opacity = '';
    const svg = item?.querySelector('svg');
    const mark = this.body?.querySelector('.ws-mark');
    if (mark) mark.innerHTML = svg ? svg.outerHTML : '';
    const dest = svg && mark && icon?.width ? mark.getBoundingClientRect() : null;
    if (dest?.width) this.flyIcon(svg, icon, dest, mark);
    this.motionStart();
    this.after(() => this.settle());
  }

  // A clone of `svg` laid out at `dest`, drawn over `from` by one transform and released, so it flies from one to the other;
  // `mark` (the header mark it lands on) is kept clear until it lands. Flying back to the dock, there is no mark to wait.
  flyIcon(svg, from, dest, mark) {
    if (!this.hm || typeof document === 'undefined') return;
    this.flier?.remove();
    const f = document.createElement('div');
    f.className = 'hm-fly';
    f.setAttribute('aria-hidden', 'true');
    f.append(svg.cloneNode(true));
    const host = this.hm.getBoundingClientRect();
    f.style.left = `${dest.left - host.left}px`; f.style.top = `${dest.top - host.top}px`;
    f.style.width = `${dest.width}px`; f.style.height = `${dest.height}px`;
    f.style.transform = flipTransform(from, dest);
    mark?.classList.add('is-wait');
    this.hm.append(f);
    this.flier = f;
    void f.offsetWidth;
    f.classList.add('is-in');
    f.style.transform = '';
    if (!mark) f.style.opacity = '0'; // flying back to the dock, where the icon already is: it fades as it lands
    const end = () => { if (this.flier !== f) return; f.remove(); this.flier = null; mark?.classList.remove('is-wait'); };
    f.addEventListener('transitionend', (e) => { if (e.propertyName === 'transform') end(); });
    setTimeout(end, this.ms + 120);
  }

  // The chat's boxes (the thread, the bar, the starters), read before the frame changes: the thread's is its content box, so
  // the column it holds stays where it was when the rail's track goes.
  chatBoxes() {
    if (!this.main) return null;
    const out = [];
    for (const sel of ['.hm-thread', '.hm-bar', '.hm-starters']) {
      const el = this.main.querySelector(sel);
      if (!el) continue;
      let off = 0;
      if (sel === '.hm-thread') { try { off = parseFloat(getComputedStyle(el).paddingInlineEnd) || 0; } catch { off = 0; } }
      out.push([el, el.getBoundingClientRect(), off]);
    }
    return out;
  }

  // The chat stays on screen while the panel opens (the dock, sheet and flip openings): the thread, the bar and the starters
  // leave the flow and are pinned where they stood, so the panel is laid out whole under them from the first frame, and
  // home.css plays the opening's leaving motion on them; settle() lets them go.
  leave(boxes) {
    if (!this.hm || !this.main || !boxes?.length) return;
    const host = this.main.getBoundingClientRect(); // read now: the rail's track is gone, so the column starts further out
    let rtl = false;
    try { rtl = getComputedStyle(this.hm).direction === 'rtl'; } catch { rtl = false; }
    this.hm.classList.add('is-leave');
    for (const [el, b, off] of boxes) {
      if (!b?.width || !b?.height) continue;
      el.style.top = `${Math.round(b.top - host.top)}px`;
      el.style.left = `${Math.round(b.left - host.left + (rtl ? off : 0))}px`;
      el.style.width = `${Math.round(b.width - off)}px`;
      el.style.height = `${Math.round(b.height)}px`;
      this.pinned.push(el);
    }
  }

  // Reduced motion (10.6): a fade and nothing moves.
  fadeIn() {
    const p = this.panel;
    p.classList.add('is-grow'); p.style.opacity = '0'; void p.offsetWidth;
    p.classList.remove('is-grow'); p.classList.add('is-fade'); p.style.opacity = '';
    this.after(() => this.settle(), 'opacity');
  }
  fadeOut() {
    const p = this.panel;
    p.classList.add('is-fade', 'is-out'); p.style.opacity = '0';
    this.after(() => { p.hidden = true; this.settle(); }, 'opacity');
  }

  // One feature to another (Christian, 12-11: "it shouldn't shrink and then reopen. It should just switch to the next tab"): the
  // panel stays where it is and the new feature's words fade in over about 150 ms (home.css .is-xfade); reduced motion gets no
  // movement either way, the fade is opacity only.
  crossfade() {
    if (!this.body || !this.motion()) return;
    this.body.classList.remove('is-xfade'); void this.body.offsetWidth; this.body.classList.add('is-xfade');
  }

  // The same feature again: the words step in once (the frame's own enter motion, restarted).
  swap() {
    if (!this.body || !this.motion()) return;
    this.body.classList.remove('is-swap'); void this.body.offsetWidth; this.body.classList.add('is-swap');
  }

  // `fn` runs when the panel's `prop` transition ends (or the fallback timer fires). Only that property: a motion that follows
  // another at once (the shrink into the old item, then the grow out of the new one, round 8 W12) would otherwise be ended by the
  // first motion's other transitions (its border radius, its opacity) still reporting in, which settled the grow on its first
  // frame and wrote the dock item's box as the composer's (--ws-w of 68 px).
  after(fn, prop = 'transform') {
    const p = this.panel;
    let done = false;
    const end = (e) => { if (e && (e.target !== p || (e.propertyName && e.propertyName !== prop))) return; if (done) return; done = true; clearTimeout(this.timer); this.timer = null; p.removeEventListener('transitionend', end); fn(); };
    p.addEventListener('transitionend', end);
    this.timer = setTimeout(end, this.ms + 120);
    this.ending = end;
  }
  cancel() {
    if (!this.timer && !this.ending) return;
    clearTimeout(this.timer); this.timer = null;
    const end = this.ending; this.ending = null;
    if (end) this.panel.removeEventListener('transitionend', end);
    const wasOut = this.panel.classList.contains('is-out') || (this.panel.classList.contains('is-fade') && this.tab === 'home');
    this.settle();
    if (wasOut) this.panel.hidden = true;
  }
  settle() {
    const p = this.panel;
    p.classList.remove('is-grow', 'is-in', 'is-out', 'is-fade', 'is-shrink', 'is-show');
    p.removeAttribute('style');
    clearTimeout(this.showTimer); this.showTimer = null;
    if (typeof document !== 'undefined') document.body.classList.remove('ws-motion');
    this.body?.classList.remove('is-swap', 'is-xfade');
    this.hm?.classList.remove('is-leave', 'is-return');
    for (const el of this.pinned) for (const k of BOX) el.style.removeProperty(k);
    this.pinned = [];
    if (this.flier) { this.flier.remove(); this.flier = null; this.body?.querySelector('.ws-mark')?.classList.remove('is-wait'); }
    this.ending = null;
    this.fit();
  }

  // Where the panel sits, for the Create tabs' fixed composer (theme.css): its centre line, its width and the room under it,
  // written on the body as --ws-x, --ws-w and --ws-b, so the composer floats over the panel's foot and never over the dock. Never
  // read while the panel moves (round 8, W12, brief L10: mid-transform its box is the dock item's, which put the composer in a 50
  // px column): the box written as the panel was laid out, before the motion, holds until settle() writes it again.
  fit() {
    if (typeof document === 'undefined') return;
    const b = document.body;
    if (!this.panel || this.panel.hidden || !(this.hm?.classList.contains('is-work') || this.hm?.classList.contains('is-split'))) { for (const v of VARS) b.style.removeProperty(v); return; }
    if (this.moving()) return;
    const r = this.panel.getBoundingClientRect();
    if (!r.width) return;
    b.style.setProperty('--ws-x', `${Math.round(r.left + r.width / 2)}px`);
    b.style.setProperty('--ws-w', `${Math.round(r.width)}px`);
    b.style.setProperty('--ws-b', `${Math.max(0, Math.round((window.innerHeight || 0) - r.bottom) + 14)}px`);
  }

  // ---- The split screen (round 7, W9) ----

  // The tab app.js has open (the body carries it, setTab).
  openTab() { return (typeof document !== 'undefined' && document.body?.dataset.tab) || 'home'; }
  wide() { return typeof window === 'undefined' || canSplit(window.innerWidth); }
  // The tabs on screen, the open one first: the dock marks each (home.js syncDeck).
  panes() { const L = this.layout; return L.other ? [L.open, L.other] : [L.open]; }
  // The hash app.js writes for `tab`, with the split when the layout holds one (split-layout.js hashFor).
  hashFor(tab) { return hashFor(this.layout, tab); }
  sectionOf(tab) {
    if (!tab || tab === 'home') return null;
    if (this.sectionFn) return this.sectionFn(tab) || null;
    return typeof document !== 'undefined' ? document.getElementById(`page-${pageOf(tab)}`) : null;
  }
  // A feature's name, as the dock shows it (already in the member's language), or as the bar's tab does before the dock has
  // drawn it (the account's tabs arrive after the first paint), else the tab's own word.
  labelOf(tab) {
    if (tab === 'home') return this.dockItem('home')?.querySelector('.hm-deck-l')?.textContent.trim() || '';
    const nav = typeof document !== 'undefined' ? document.querySelector(`.tab[data-tab="${tab}"]`) : null;
    return this.dockItem(tab)?.querySelector('.hm-deck-l')?.textContent.trim() || (nav?.querySelector('span') || nav)?.textContent.trim() || tab;
  }
  // The rail closes (brief L7): the frame's rail-off state (home.js draws it so by default and its toggle lifts it), and the
  // drawer a narrow screen opens instead.
  closeRail() { this.hm?.classList.remove('drawer'); this.hm?.classList.add('rail-off'); }
  stored() { try { return localStorage.getItem(SPLIT_KEY); } catch { return null; } }
  save() { try { localStorage.setItem(SPLIT_KEY, serialize(this.layout)); } catch { /* a private window: the layout lives for this page only */ } }
  // The words on the controls (WORDS), written here so the markup in home.js carries none.
  dress() {
    for (const g of this.hm?.querySelectorAll?.('.ws-grip') || []) { g.setAttribute('aria-label', WORDS.grip); g.title = WORDS.grip; }
    for (const x of this.hm?.querySelectorAll?.('.ws-x') || []) { x.setAttribute('aria-label', WORDS.close); x.title = WORDS.close; }
  }

  // route() read the address: `other` and `edge` name the split it carries, or nothing. The first time, with no split in the
  // address, the browser's memory of the layout comes back around the open tab. A later plain address leaves the layout as
  // open() or close() already left it (the open pane followed the address).
  sync(other, edge) {
    const open = this.openTab();
    let next;
    if (other && edge) next = make(open, other, edge, this.restored ? this.layout.ratio : storedRatio(this.stored(), open, other, edge));
    else if (!this.restored) next = restore(this.stored(), open);
    else next = this.layout;
    this.restored = true;
    if (same(next, this.layout)) return;
    this.apply(next);
  }

  // The layout changes to `next`. A second pane whose feature has never been opened is opened once through app.js (its tab
  // button, so the feature builds itself), then the open tab is set again; both calls come back here through open() or close(),
  // which keep the layout's shape (openIn). Otherwise the column is redrawn in place.
  apply(next) {
    const before = this.layout;
    this.layout = next;
    const wake = next.other && !this.seen.has(pageOf(next.other));
    if (wake && !this.go(next.other)) { this.layout = single(before.open); this.render(); this.save(); return; }
    if (wake || next.open !== this.openTab()) { if (!this.go(next.open)) this.render(); }
    else this.render();
    this.save();
  }
  // Open `tab` the way a click in the top bar does (app.js setTab), so its feature runs its own show().
  go(tab) {
    if (typeof document === 'undefined') return false;
    const b = tab === 'admin' ? document.getElementById('open-admin') : document.querySelector(`.tab[data-tab="${tab}"]`);
    if (!b) return false;
    b.click();
    return true;
  }

  // open() or close() while two panes are on: the layout follows the dock (openIn) and the column is redrawn in place.
  openSplit(tab, head) {
    const before = this.layout;
    this.layout = openIn(before, tab);
    this.cancel();
    if (head && tab !== 'home') this.mountHead(head);
    this.tab = tab;
    this.hm?.classList.remove('drawer');
    const was = this.sectionOf(before.open === 'home' ? before.other : before.open);
    this.render();
    const now = this.sectionOf(this.layout.open === 'home' ? this.layout.other : this.layout.open);
    if (now && now !== was) { if (this.body) this.body.scrollTop = 0; this.swap(); }
    this.save();
  }

  // A drop on an edge (split-layout.js split): the new pane slides in from its edge.
  dropOn(tool, edge) {
    if (!this.wide()) return;
    const next = split(this.layout, tool, edge);
    if (same(next, this.layout)) return;
    this.entering = next.other !== this.layout.other || next.edge !== this.layout.edge ? 'other' : null;
    this.apply(next);
  }

  // A pane's x: `which` is 'open' or 'other' (split-layout.js closePane). Closing the open pane makes the other tab the open one
  // through app.js; closing the second pane redraws in place, and the chat alone hides the panel.
  closePane(which) {
    const before = this.layout;
    if (!before.other) return;
    const next = closePane(before, which);
    this.layout = next;
    if (next.open !== before.open) { if (!this.go(next.open)) this.render(); }
    else {
      this.render();
      if (next.open === 'home' && !this.panel.hidden) { this.panel.hidden = true; this.settle(); }
    }
    this.save();
  }
  // Which pane an x closes: the panel's x closes the feature it holds, the chat strip's x closes the chat.
  whichOf(x) {
    const L = this.layout;
    if (x.closest('.ws-chat-h')) return L.open === 'home' ? 'open' : 'other';
    if (x.closest('.hm-work-2')) return 'other';
    return L.open === 'home' ? 'other' : 'open';
  }

  // Draw the layout: one pane is the frame as it was; two panes make the column a grid (home.css reads the vars), put the one
  // feature in this panel (or the open one here and the second in panel 2), show the second pane's section (app.js hides every
  // section but the open tab's), the divider and, beside the chat, its strip, and mark the frame's work state (no chat on screen)
  // and where the chat sits (the rail goes beside it). Under 900 px wide a split layout draws as one pane.
  render() {
    const hm = this.hm; const main = this.main;
    if (!hm || !main) return;
    const L = this.layout;
    const g = L.other && this.wide() ? grid(L) : null;
    const show = (el, on) => { if (el) el.hidden = !on; };
    if (!g) {
      hm.classList.remove('is-split');
      delete hm.dataset.wsChat; delete hm.dataset.wsAxis; delete hm.dataset.wsEdge;
      for (const v of GRID_VARS) main.style.removeProperty(v);
      show(this.panel2, false); show(this.divider, false); show(this.chatHead, false);
      const open = this.sectionOf(L.open);
      if (this.otherEl && this.otherEl !== open) this.otherEl.hidden = true;
      this.otherEl = null;
      hm.classList.toggle('is-work', L.open !== 'home');
      if (open) { this.mount(open); open.hidden = false; }
      if (this.panel) this.panel.dataset.wsTab = L.open === 'home' ? '' : L.open;
      this.marks(null);
      this.fit();
      this.writeHash();
      this.onLayout?.();
      return;
    }
    const chat = L.open === 'home' ? opposite(L.edge) : L.other === 'home' ? L.edge : null; // where the chat sits, if on screen
    const feat = L.open === 'home' ? L.other : L.open; // the feature in this panel
    const second = chat ? null : L.other; // the feature in panel 2
    hm.classList.add('is-split');
    this.closeRail(); // a split: the rail is closed (brief L7)
    hm.classList.toggle('is-work', !chat);
    hm.dataset.wsAxis = axis(L.edge); hm.dataset.wsEdge = L.edge;
    if (chat) hm.dataset.wsChat = chat; else delete hm.dataset.wsChat;
    for (const v of GRID_VARS) main.style.removeProperty(v);
    main.style.setProperty('--ws-cols', g.cols); main.style.setProperty('--ws-rows', g.rows);
    for (const [k, v] of Object.entries(g.areas)) main.style.setProperty(`--ws-${k}`, v);
    const s1 = this.sectionOf(feat);
    if (s1) { this.mount(s1); s1.hidden = false; }
    if (this.panel) { this.panel.hidden = false; this.panel.dataset.wsTab = feat; }
    const s2 = second ? this.sectionOf(second) : null;
    if (s2 && this.body2) { if (s2.parentElement !== this.body2) this.body2.append(s2); s2.hidden = false; }
    show(this.panel2, Boolean(s2));
    if (this.panel2) this.panel2.dataset.wsTab = second || '';
    this.otherEl = this.sectionOf(L.other);
    show(this.divider, true); show(this.chatHead, Boolean(chat));
    if (this.divider) this.divider.setAttribute('aria-orientation', axis(L.edge) === 'x' ? 'vertical' : 'horizontal');
    this.marks(second);
    this.slideIn(chat);
    this.fit();
    this.writeHash();
    this.onLayout?.();
  }
  // The strips: each panel's label (empty where the page header names it), the chat strip's label (the Home item's word), and
  // the x on every pane while split.
  marks(second) {
    const L = this.layout;
    const head = this.body?.querySelector('.phead');
    const named = head && !head.hidden; // the page header is in this panel and shown: it names the feature
    const feat = L.open === 'home' ? L.other : L.open;
    const l1 = this.panel?.querySelector('.ws-ph-l'); if (l1) l1.textContent = L.other && !named ? this.labelOf(feat) : '';
    const l2 = this.panel2?.querySelector('.ws-ph-l'); if (l2) l2.textContent = second ? this.labelOf(second) : '';
    const lc = this.chatHead?.querySelector('.ws-ph-l'); if (lc) lc.textContent = this.labelOf('home');
    for (const x of this.hm?.querySelectorAll?.('.ws-x') || []) x.hidden = !L.other;
  }
  // The new pane slides in from its edge (home.css wsIn on .ws-in, a fade under reduced motion); the class leaves when it ends.
  slideIn(chat) {
    const who = this.entering; this.entering = null;
    if (!who || !this.motion() || typeof document === 'undefined') return;
    const L = this.layout;
    const chatIsNew = L.other === 'home';
    const els = chatIsNew ? [this.chat] : [chat ? this.panel : this.panel2];
    for (const el of els) { if (!el) continue; el.classList.remove('ws-in'); void el.offsetWidth; el.classList.add('ws-in'); }
    const end = () => { for (const el of els) el?.classList.remove('ws-in'); };
    setTimeout(end, this.ms + 120);
  }
  // The address keeps the split while two panes are on, whoever wrote it last (a feature writes its own words after the slash):
  // written after the current task, so app.js's own write for the tab has happened.
  writeHash() {
    if (typeof location === 'undefined' || typeof history === 'undefined' || typeof queueMicrotask !== 'function') return;
    queueMicrotask(() => {
      const [first, ...rest] = location.hash.slice(1).split('/');
      const tab = first.split('+')[0];
      if (!tab || tab !== this.layout.open) return;
      const want = [hashFor(this.layout, tab), ...rest].join('/');
      if (location.hash !== want) history.replaceState(null, '', want);
    });
  }

  // Dragging: a dock item is a source through HTML drag and drop (so a click stays a click); a panel's grip drags with pointer
  // events from its first pixel of movement, mouse or touch (round 8, W12, brief M14: the HTML drag needed a few pixels and a
  // drag image, and the grip would not start at ~2000 wide); the column shows the drop zone for the edge under the pointer and
  // takes the drop. The divider drags with pointer events too. Nothing happens under 900 px wide, and Settings (a pop-up, not a
  // feature) never drags.
  bindSplit() {
    const hm = this.hm; const main = this.main;
    if (!hm || !main || typeof document === 'undefined') return;
    hm.addEventListener('dragstart', (e) => {
      const src = e.target?.closest?.('[data-tool]');
      if (!src) return;
      const tool = src.dataset.tool || '';
      if (!tool || tool === 'settings' || tool === 'topup' || !this.wide()) { e.preventDefault(); return; }
      this.drag = tool;
      try { e.dataTransfer.setData('text/plain', `rendr-tool:${tool}`); e.dataTransfer.effectAllowed = 'move'; } catch { /* a test runtime without dataTransfer */ }
      hm.classList.add('is-drag');
    });
    hm.addEventListener('dragend', () => this.dragEnd());
    main.addEventListener('dragover', (e) => { if (!this.drag) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; this.showZone(zoneAt(e.clientX, e.clientY, main.getBoundingClientRect())); });
    main.addEventListener('dragleave', (e) => { if (!this.drag) return; if (!e.relatedTarget || !main.contains(e.relatedTarget)) this.showZone(null); });
    main.addEventListener('drop', (e) => {
      if (!this.drag) return;
      e.preventDefault();
      const edge = zoneAt(e.clientX, e.clientY, main.getBoundingClientRect());
      const tool = this.drag;
      this.dragEnd();
      if (edge) this.dropOn(tool, edge);
    });
    hm.addEventListener('click', (e) => { const x = e.target?.closest?.('.ws-x'); if (x && hm.contains(x)) this.closePane(this.whichOf(x)); });
    // The grip: pointer down takes it, the first move starts the drag (so a plain click or tap does nothing), the pointer up drops.
    hm.addEventListener('pointerdown', (e) => {
      const g = e.target?.closest?.('.ws-grip');
      if (!g || !hm.contains(g)) return;
      const tool = g.closest('.hm-work')?.dataset.wsTab || '';
      if (!tool || !this.wide()) return;
      e.preventDefault();
      this.grip = { el: g, tool, x: e.clientX, y: e.clientY };
      try { g.setPointerCapture(e.pointerId); } catch { /* no capture: the moves still reach the frame */ }
    });
    hm.addEventListener('pointermove', (e) => {
      const g = this.grip;
      if (!g) return;
      if (!this.drag) { if (e.clientX === g.x && e.clientY === g.y) return; this.drag = g.tool; hm.classList.add('is-drag'); }
      this.showZone(zoneAt(e.clientX, e.clientY, main.getBoundingClientRect()));
    });
    const gripEnd = (e) => {
      if (!this.grip) return;
      const tool = this.drag;
      const edge = tool && e.type === 'pointerup' ? zoneAt(e.clientX, e.clientY, main.getBoundingClientRect()) : null;
      this.grip = null;
      this.dragEnd();
      if (edge) this.dropOn(tool, edge);
    };
    hm.addEventListener('pointerup', gripEnd);
    hm.addEventListener('pointercancel', gripEnd);
    const d = this.divider;
    if (!d) return;
    d.addEventListener('pointerdown', (e) => { if (!this.layout.other) return; e.preventDefault(); this.dragging = true; d.classList.add('is-on'); try { d.setPointerCapture(e.pointerId); } catch { /* no capture: the move still reaches the divider */ } });
    d.addEventListener('pointermove', (e) => { if (this.dragging) this.dragTo(e.clientX, e.clientY); });
    const end = () => { if (!this.dragging) return; this.dragging = false; d.classList.remove('is-on'); this.save(); };
    d.addEventListener('pointerup', end);
    d.addEventListener('pointercancel', end);
  }
  showZone(edge) { if (!this.drop) return; if (edge) this.drop.dataset.edge = edge; else delete this.drop.dataset.edge; }
  dragEnd() { this.drag = null; this.hm?.classList.remove('is-drag'); this.showZone(null); }
  // The divider is at (x, y): the second pane's share of the axis follows, clamped to the minimums (split-layout.js resize).
  dragTo(x, y) {
    const L = this.layout;
    if (!L.other || !this.main) return;
    const r = this.main.getBoundingClientRect();
    const ax = axis(L.edge);
    const deck = ax === 'y' ? this.main.querySelector('.hm-deckwrap')?.getBoundingClientRect()?.height || 0 : 0;
    const total = (ax === 'x' ? r.width : r.height - deck) - DIVIDER;
    const pos = ax === 'x' ? (x - r.left) / Math.max(1, r.width) : (y - r.top) / Math.max(1, r.height - deck);
    const ratio = L.edge === 'left' || L.edge === 'top' ? pos : 1 - pos;
    this.layout = resize(L, ratio, total, minFor(L.edge));
    const g = grid(this.layout);
    if (g) { this.main.style.setProperty('--ws-cols', g.cols); this.main.style.setProperty('--ws-rows', g.rows); }
    this.fit();
  }
}
