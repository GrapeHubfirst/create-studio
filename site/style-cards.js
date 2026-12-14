// The poster grid for the ad style cards (memo _admin/memos/create_studio_style_examples.md, option A of its mockup,
// picked by Christian on 2026-11-30): each card is its style's example clip, dimmed, with the title and line on a
// bottom gradient. Hovering plays it muted with a thin progress bar; "Watch" opens it big with "Use this style"; the
// picked card has the chrome top bar and a tick. A style with no clip (Other always) is a plain textured poster.
//
// Used on every grid of style cards: Make ads (web/edit.js), and the Plan and Swipe pages (web/plan.js). The pages
// build their usual `.style-card[data-style]` radios and keep their own click handling; enhanceStyleGrid only dresses
// them up, so picking works exactly as before. While no style has a clip (web/shared/style-examples.js) it changes
// nothing. Fast: preload none, a clip loads only when its card is hovered or tapped, and only one plays at a time.
// Phones: a tap picks and plays the preview, a second tap on the playing card (or Watch) opens it big. Reduced motion:
// nothing plays by itself; the lightbox opens paused and a tap plays it. The clips are silent: no player controls.
import { EDIT_STYLES } from './shared/edit-spec.js';
import { exampleOf, hasExamples } from './shared/style-examples.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const PLAY = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 1.4v7.2L8.6 5z" fill="currentColor"/></svg>';
const TICK = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m2.6 6.3 2.2 2.2 4.6-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ---- The one clip playing ----------------------------------------------------------------------------------------

let playing = null;   // the card whose preview plays
function stop(card) {
  const v = card?.querySelector('video');
  if (v) { v.pause(); try { v.currentTime = 0; } catch { /* not loaded */ } }
  card?.classList.remove('playing');
  card?.style.setProperty('--p', '0');
  if (playing === card) playing = null;
}
function play(card) {
  if (reduced()) return;
  const v = card.querySelector('video');
  if (!v) return;
  if (playing && playing !== card) stop(playing);
  if (!v.getAttribute('src')) v.src = v.dataset.src;   // the clip loads on its first hover, never before
  playing = card;
  card.classList.add('playing');
  v.play().catch(() => { if (playing === card) stop(card); });
  const tick = () => {
    if (playing !== card) return;
    if (v.duration) card.style.setProperty('--p', String(v.currentTime / v.duration));
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
// A page that redraws its grid (the Plan page does on every pick) leaves no clip playing in a card that is gone: the
// same style's new card takes over, so a phone's second tap still finds it playing.
let lastPointer = 'mouse';
function forget() {
  if (!playing || playing.isConnected) return null;
  const id = playing.dataset.style;
  playing = null;
  return id;
}

// ---- The lightbox ------------------------------------------------------------------------------------------------

let box = null;
let boxState = null;   // { id, card, onUse, from }
function lightbox() {
  if (box?.isConnected) return box;
  box = el('div', 'style-lb');
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'style-lb-name');
  const inner = el('div', 'style-lb-box');
  const v = el('video', 'style-lb-video');
  // The clips have no sound (Christian, 2026-11-30), so no player controls (their volume button promises audio):
  // the clip loops silently and a tap pauses or plays it.
  v.muted = true; v.loop = true; v.playsInline = true; v.controls = false; v.preload = 'none';
  v.setAttribute('aria-label', 'Example clip');
  v.tabIndex = 0;
  const toggle = () => { if (v.paused) v.play().catch(() => {}); else v.pause(); };
  v.addEventListener('click', toggle);
  v.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } });
  const row = el('div', 'style-lb-row');
  const text = el('div', 'style-lb-text');
  const name = el('div', 'style-lb-name'); name.id = 'style-lb-name';
  text.append(name, el('div', 'style-lb-line'));
  const use = el('button', 'pill-btn primary style-lb-use', 'Use this style');
  use.type = 'button';
  const close = el('button', 'style-lb-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  row.append(text, use);
  inner.append(close, v, row);
  box.append(inner);
  box.addEventListener('click', (e) => { if (e.target === box) closeLightbox(); });
  close.addEventListener('click', closeLightbox);
  use.addEventListener('click', () => {
    const s = boxState;
    closeLightbox();
    if (s?.onUse && !s.card.disabled) s.onUse(s.id);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); return; }
    if (e.key !== 'Tab') return;
    // Focus stays inside: the close button, the video's controls and Use this style.
    const stops = [...box.querySelectorAll('button:not([hidden]), video')].filter((x) => x.offsetParent !== null);
    const i = stops.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); stops.at(-1).focus(); } else if (!e.shiftKey && i === stops.length - 1) { e.preventDefault(); stops[0].focus(); }
  });
  document.body.append(box);
  return box;
}
function openLightbox(card, onUse) {
  const id = card.dataset.style;
  const ex = exampleOf(id);
  if (!ex) return;
  stop(playing);
  const b = lightbox();
  const st = EDIT_STYLES.find((s) => s.id === id);
  const v = b.querySelector('video');
  v.poster = ex.poster;
  v.src = ex.video;
  b.querySelector('.style-lb-name').textContent = card.querySelector('strong')?.textContent || st?.title || '';
  b.querySelector('.style-lb-line').textContent = card.querySelector('.poster-tx span')?.textContent || st?.line || '';
  const use = b.querySelector('.style-lb-use');
  use.hidden = card.disabled || !onUse;
  boxState = { id, card, onUse, from: document.activeElement };
  b.hidden = false;
  requestAnimationFrame(() => b.classList.add('on'));
  (use.hidden ? b.querySelector('.style-lb-close') : use).focus({ preventScroll: true });
  if (!reduced()) v.play().catch(() => {});
}
function closeLightbox() {
  if (!box || box.hidden) return;
  const v = box.querySelector('video');
  v.pause();
  v.removeAttribute('src'); v.load();
  box.classList.remove('on');
  box.hidden = true;
  const from = boxState?.from;
  boxState = null;
  if (from?.isConnected) from.focus({ preventScroll: true });
}

// ---- The grid ----------------------------------------------------------------------------------------------------

// Turns a grid of `.style-card[data-style]` radios into posters. onUse(id) is what "Use this style" does: pick that
// style (never clear it). Safe to call again after the page redraws the grid.
export function enhanceStyleGrid(grid, { onUse } = {}) {
  if (!grid || !hasExamples() || grid.classList.contains('posters')) return;
  grid.classList.add('posters');
  for (const card of [...grid.querySelectorAll('.style-card[data-style]')]) {
    const id = card.dataset.style;
    const ex = exampleOf(id);
    const cell = el('div', 'poster-cell');
    card.replaceWith(cell);
    cell.append(card);
    card.classList.add('poster', ex ? 'has-clip' : 'no-clip');
    const tx = el('span', 'poster-tx');
    tx.append(...card.childNodes);
    const tick = el('i', 'poster-tick'); tick.innerHTML = TICK;
    if (ex) {
      const v = el('video', 'poster-video');
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'none';
      v.poster = ex.poster;
      v.dataset.src = ex.video;
      v.setAttribute('aria-hidden', 'true');
      v.tabIndex = -1;
      // A poster that is missing (the file not uploaded yet) leaves the card as a textured one, still pickable.
      const probe = new Image();
      probe.onerror = () => { card.classList.replace('has-clip', 'no-clip'); v.remove(); watch.remove(); };
      probe.src = ex.poster;
      const bar = el('i', 'poster-bar');
      card.append(v, bar, tick, tx);
      const watch = el('button', 'poster-watch');
      watch.type = 'button';
      watch.innerHTML = PLAY;
      watch.append(el('span', '', 'Watch'));
      watch.setAttribute('aria-label', `Watch the ${card.querySelector('strong')?.textContent || id} example`);
      watch.addEventListener('click', (e) => { e.stopPropagation(); openLightbox(card, onUse); });
      cell.append(watch);
    } else {
      card.append(tick, tx);
    }
  }

  // Once this grid is on the page, the grid it replaced is gone: its playing card hands over to this one.
  requestAnimationFrame(() => {
    if (!grid.isConnected) return;
    const again = forget();
    const card = again && grid.querySelector(`.style-card.has-clip[data-style="${again}"]`);
    if (card && (lastPointer !== 'mouse' || card.parentElement.matches(':hover'))) play(card);
  });

  // Hover with a mouse plays the card under it; leaving stops it.
  grid.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const cell = e.target.closest('.poster-cell');
    const card = cell?.querySelector('.has-clip');
    if (card && playing !== card) play(card);
  });
  grid.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'mouse') return;
    const cell = e.target.closest('.poster-cell');
    if (cell && !cell.contains(e.relatedTarget)) stop(cell.querySelector('.has-clip.playing'));
  });
  grid.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType; }, true);
  // A tap: the first picks (the page's own handler) and plays; a second tap on the card that is playing opens it big
  // instead of clearing the pick.
  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.style-card.poster');
    if (!card || lastPointer === 'mouse' || !card.classList.contains('has-clip')) return;
    if (playing === card) {
      e.stopPropagation(); e.preventDefault();
      openLightbox(card, onUse);
      return;
    }
    // A tap on the picked card that isn't playing clears the pick, as a click does, so it plays nothing.
    if (card.getAttribute('aria-checked') !== 'true') play(card);   // before the page's handler picks it (and maybe redraws)
  }, true);
}

// A style's card in a grid, wherever enhanceStyleGrid moved it: the radios to walk when the pick changes.
export const styleCards = (grid) => [...grid.querySelectorAll('.style-card[data-style]')];
