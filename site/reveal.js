// How a quote appears (DESIGN.md "Voice and quotes"): each word rises out of a blur, 60ms apart, then one platinum light
// band crosses the line. With `loop` (a tile being made), the band keeps crossing the letters, first to last, until the
// tile is redrawn as finished. The look is in theme.css (.q, .qw, .q-swept, .q-loading); reduced motion keeps only the fades.
const WORD_MS = 560;
const STAGGER_MS = 60;

export function revealQuote(el, text, { animate = true, loop = false } = {}) {
  clearTimeout(el._sweep);
  el.classList.add('q');
  el.classList.remove('q-swept', 'q-in', 'q-loading', 'q-held');
  el.removeAttribute('translate');
  if (!animate) { el.textContent = text; if (loop) el.classList.add('q-loading', 'q-held'); return; }
  // The site translator swaps the whole line before it is cut into words, so no word is translated on its own.
  const t = window.__i18n?.translate;
  if (t) { text = t(String(text)); el.setAttribute('translate', 'no'); }
  const words = String(text).split(/\s+/).filter(Boolean);
  el.replaceChildren();
  words.forEach((w, i) => {
    const s = document.createElement('span');
    s.className = 'qw';
    s.textContent = w;
    s.style.animationDelay = `${i * STAGGER_MS}ms`;
    el.append(s);
    if (i < words.length - 1) el.append(' ');
  });
  // A frame later, so a quote swapped in place starts its words again.
  requestAnimationFrame(() => el.classList.add('q-in'));
  el._sweep = setTimeout(() => el.classList.add(loop ? 'q-loading' : 'q-swept'), (words.length - 1) * STAGGER_MS + WORD_MS);
}

// A list that could not load: the reason (the app's own sentence, never the browser's) over a Try again button (F17).
export function loadFailed(el, message, retry) {
  const again = document.createElement('button');
  again.type = 'button'; again.className = 'pill-btn ghost'; again.textContent = 'Try again';
  again.addEventListener('click', retry);
  const line = (node) => { const p = document.createElement('p'); p.append(node); return p; };
  el.replaceChildren(line(message), line(again));
  el.hidden = false;
}

// An empty page: a quote of any length over a plain note.
export function emptyState(el, note, quote) {
  el.replaceChildren();
  const q = document.createElement('div');
  q.className = 'empty-q wide';
  const n = document.createElement('p');
  n.textContent = note;
  el.append(q, n);
  revealQuote(q, quote);
}
