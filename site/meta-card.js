// The "Connect your Meta account" card (2026-12-11), shown first on Ad Stats and the Ad Uploader while Meta is not
// linked or needs a reconnect. One black button starts the existing flow (the Ad Uploader's Connect page). Which tabs show it,
// and when, is web/shared/meta-connect-spec.js.
import { META_CARD_LINES } from './shared/meta-connect-spec.js';

export function metaCard(state, onConnect) {
  const t = META_CARD_LINES[state];
  const card = document.createElement('section');
  card.className = 'meta-card';
  card.setAttribute('role', 'status');
  const h = document.createElement('strong'); h.textContent = t.title;
  const p = document.createElement('p'); p.textContent = t.body;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'pill-btn primary'; b.textContent = t.button;
  b.addEventListener('click', onConnect);
  card.append(h, p, b);
  return card;
}
