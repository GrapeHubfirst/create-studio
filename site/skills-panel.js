// The Prompt skills panel on the Image and Video tabs: what the person's AI agent can do, and the words to ask for it.
import { PROMPT_SKILL_CARDS } from './shared/prompt-skills.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let wired = false;

function fill(kind) {
  $('skills-list').replaceChildren(...PROMPT_SKILL_CARDS.filter((s) => s.kind === kind).map((s) => {
    const row = el('div', 'skill-row');
    const copy = el('button', 'pill-btn ghost', 'Copy');
    copy.type = 'button';
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(s.ask); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1400); } catch { copy.textContent = 'Copy failed'; }
    });
    const head = el('div', 'skill-head');
    head.append(el('strong', '', s.title), copy);
    row.append(head, el('p', 'skill-line', s.line), el('code', 'skill-ask', s.ask));
    return row;
  }));
}

export function openPromptSkills(kind) {
  const modal = $('skills-modal');
  if (!wired) {
    wired = true;
    $('skills-close').addEventListener('click', () => { modal.hidden = true; });
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.hidden = true; });
  }
  fill(kind);
  modal.hidden = false;
}
