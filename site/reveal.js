// How a quote appears (DESIGN.md "Voice and quotes"): each word rises out of a blur, 60ms apart, then one platinum light
// band crosses the line. With `loop` (a tile being made), the band keeps crossing the letters, first to last, until the
// tile is redrawn as finished. The look is in theme.css (.q, .qw, .q-swept, .q-loading); reduced motion keeps only the fades.
const WORD_MS = 560;
const STAGGER_MS = 60;

export function revealQuote(el, text, { animate = true, loop = false } = {}) {
  clearTimeout(el._sweep);
  el.classList.add('q');
  el.classList.remove('q-swept', 'q-in', 'q-loading', 'q-held');
  if (!animate) { el.textContent = text; if (loop) el.classList.add('q-loading', 'q-held'); return; }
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
