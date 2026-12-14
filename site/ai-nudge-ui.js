// The "Use your own AI for free" pop-up (web/shared/ai-nudge.js decides when). A calm modal in the app's own style, one black
// button that opens Settings at connecting the AI, and a white Not now.
import { NUDGE_LINES } from './shared/ai-nudge.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function showAiNudge(onConnect) {
  const back = el('div', 'modal-backdrop'); back.id = 'ai-nudge-modal';
  const box = el('div', 'modal'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'ai-nudge-title');
  const title = el('strong', null, NUDGE_LINES.title); title.id = 'ai-nudge-title';
  const text = el('p', null, NUDGE_LINES.body);
  const actions = el('div', 'modal-actions');
  const later = el('button', 'pill-btn ghost', NUDGE_LINES.later); later.type = 'button';
  const go = el('button', 'pill-btn primary', NUDGE_LINES.go); go.type = 'button';
  const close = () => back.remove();
  later.addEventListener('click', close);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  go.addEventListener('click', () => { close(); onConnect(); });
  actions.append(later, go);
  box.append(title, text, actions);
  back.append(box);
  document.body.append(back);
}
