// Pronunciations (D-155, D-170, D-174): the window where a person keeps their own words and how each one is said,
// opened from the account menu, from the Pronunciation dictionary button in the top bar and from the
// "Pronunciations (N)" link beside every script and prompt box (pronounceBar). Saved
// with PUT /api/settings/pronunciations (worker/pronounce.js); every voiceover reads the words respelled
// (worker/elevenlabs.js) and every clip a video model speaks gets the guide (worker/submit.js), while their script and
// captions keep the real spelling.
import { api } from './api.js';
import { wordsIn } from './shared/pronounce.js';

const $ = (id) => document.getElementById(id);

// The person's list, read once and shared by every box on the page; each bar redraws when it changes.
let saved = null;
let reading = null;
const listeners = new Set();
function loadWords() {
  if (saved) return Promise.resolve(saved);
  reading ||= api('GET', '/api/settings/pronunciations').then((r) => { saved = r.words || []; return saved; }).catch(() => { reading = null; return []; });
  return reading;
}
function setWords(words) {
  saved = words;
  for (const f of listeners) f();
}
let openWindow = () => {};

export function mountPronounce({ closeCard }) {
  const modal = $('pronounce-modal');
  const list = $('pronounce-list');
  const msg = (text, ok = false) => { $('pronounce-msg').textContent = text; $('pronounce-msg').classList.toggle('ok', ok); };

  // One row: the word, how to say it, and Remove. The translator never touches what is typed in a field.
  function row(word = '', say = '') {
    const r = document.createElement('div');
    r.className = 'pron-row';
    const w = Object.assign(document.createElement('input'), { className: 'field', value: word, placeholder: 'Word', maxLength: 60, autocomplete: 'off', spellcheck: false });
    w.setAttribute('aria-label', 'Word');
    const s = Object.assign(document.createElement('input'), { className: 'field', value: say, placeholder: 'How to say it', maxLength: 120, autocomplete: 'off', spellcheck: false });
    s.setAttribute('aria-label', 'How to say it');
    const x = Object.assign(document.createElement('button'), { type: 'button', className: 'link-btn', textContent: 'Remove' });
    x.addEventListener('click', () => {
      r.remove();
      if (!list.children.length) list.append(row());
      msg('');
    });
    r.append(w, s, x);
    return r;
  }
  // An empty list shows how it is used (D-174): two greyed rows above the first empty one. They are not fields, so they
  // are never saved, and they go once the person has saved a word. The words are examples, kept as written.
  const EXAMPLES = [['ROAS', 'ROW-ass'], ['melatonin', 'mel-uh-TOH-nin']];
  const examples = document.createElement('div');
  examples.className = 'pron-examples';
  examples.hidden = true;
  const own = (text) => { const n = Object.assign(document.createElement('span'), { className: 'pron-ex-cell', textContent: text }); n.setAttribute('translate', 'no'); return n; };
  examples.append(Object.assign(document.createElement('span'), { className: 'pron-ex-label', textContent: 'Examples (not saved)' }),
    ...EXAMPLES.map(([w, s]) => {
      // The rows' own grid; an unseen Remove keeps the columns lined up with the fields under them.
      const r = document.createElement('div');
      r.className = 'pron-row pron-ex-row';
      const gap = Object.assign(document.createElement('span'), { className: 'link-btn pron-ex-gap', textContent: 'Remove' });
      gap.setAttribute('aria-hidden', 'true');
      r.append(own(w), own(s), gap);
      return r;
    }));
  list.before(examples);
  // `loaded` is false while the list is still being read, so the examples never flash up for someone who has words.
  const draw = (words, loaded = true) => {
    list.replaceChildren(...(words.length ? words : [{}]).map((w) => row(w.word, w.say)));
    examples.hidden = !loaded || words.length > 0;
  };
  const rows = () => [...list.children].map((r) => { const [w, s] = r.querySelectorAll('input'); return { word: w.value, say: s.value }; });

  async function open() {
    closeCard();
    msg('');
    draw([], false);
    modal.hidden = false;
    try { draw((await api('GET', '/api/settings/pronunciations')).words || []); } catch (e) { msg(e.message); }
    list.querySelector('input')?.focus();
  }
  openWindow = open;
  const close = () => { modal.hidden = true; };

  $('open-pronounce').addEventListener('click', () => open());
  $('open-pronounce-top')?.addEventListener('click', () => open()); // beside the AI status in the top bar (D-174)
  for (const id of ['pronounce-close', 'pronounce-x']) $(id).addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  $('pronounce-add').addEventListener('click', () => {
    const r = row();
    list.append(r);
    r.querySelector('input').focus();
  });
  $('pronounce-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const save = $('pronounce-save');
    save.disabled = true;
    msg('');
    try {
      const { words } = await api('PUT', '/api/settings/pronunciations', { words: rows() });
      draw(words);
      setWords(words);
      msg('Saved. Your next voiceovers and talking clips say these words your way.', true);
    } catch (err) { msg(err.message); } finally { save.disabled = false; }
  });
}

// The one-time hint, the first time someone opens a script or prompt box in this browser (kept in localStorage; when
// storage is blocked it shows each time the page is loaded, which is harmless).
const HINT_KEY = 'cs-pron-hint';
const hintSeen = () => { try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return false; } };
const markHint = () => { try { localStorage.setItem(HINT_KEY, '1'); } catch { /* storage blocked */ } };

// The line beside a script or prompt box (D-170): "Pronunciations (N)", which opens the window, and every listed word
// the box's text says, underlined, with how it will be said on hover or focus. `getText` reads the box; `boxes` are the
// fields whose typing redraws it and whose first focus shows the hint; `found` is the words a server already matched
// (a script the page does not hold). Returns {el, update}.
export function pronounceBar({ getText = () => '', boxes = [], found = null } = {}) {
  const el = document.createElement('div');
  el.className = 'pron-bar';
  const link = Object.assign(document.createElement('button'), { type: 'button', className: 'link-btn pron-open' });
  link.addEventListener('click', () => openWindow());
  const said = document.createElement('div');
  said.className = 'pron-said';
  said.hidden = true;
  const hint = Object.assign(document.createElement('button'), { type: 'button', className: 'pron-hint', hidden: true, textContent: 'Words AI says wrong? Add them to Pronunciations' });
  hint.addEventListener('click', () => { hint.hidden = true; openWindow(); });
  el.append(link, said, hint);

  // One found word, underlined; its tooltip says how it will be said. The word and the respelling are the person's own
  // (translate="no"); only "Said as" is translated.
  const own = (tag, text) => { const n = Object.assign(document.createElement(tag), { textContent: text }); n.setAttribute('translate', 'no'); return n; };
  function word(w) {
    const s = document.createElement('span');
    s.className = 'pron-word';
    s.tabIndex = 0;
    const tip = document.createElement('span');
    tip.className = 'pron-tip';
    tip.setAttribute('role', 'tooltip');
    tip.id = `pron-tip-${Math.random().toString(36).slice(2, 9)}`;
    s.setAttribute('aria-describedby', tip.id);
    tip.append(Object.assign(document.createElement('span'), { textContent: 'Said as' }), ' ', own('b', w.say));
    s.append(own('span', w.word), tip);
    return s;
  }

  function update() {
    const words = saved || [];
    link.textContent = `Pronunciations (${words.length})`;
    const hits = found && !boxes.some((b) => b.value?.trim()) ? found.filter((f) => words.some((w) => w.word === f.word)) : wordsIn(getText(), words);
    said.replaceChildren(...(hits.length ? [Object.assign(document.createElement('span'), { className: 'pron-lead', textContent: 'Said your way:' }), ...hits.map(word)] : []));
    said.hidden = !hits.length;
  }
  // A box that outlives its bar (the composer's prompt is kept across redraws) stops feeding it once the bar is gone.
  const off = new AbortController();
  const live = () => { if (el.isConnected) return true; off.abort(); listeners.delete(redraw); return false; };
  for (const b of boxes) {
    b.addEventListener('input', () => { if (live()) update(); }, { signal: off.signal });
    b.addEventListener('focus', () => { if (live() && !hintSeen()) { markHint(); hint.hidden = false; } }, { once: true, signal: off.signal });
  }
  const redraw = () => { if (live()) update(); };
  listeners.add(redraw);
  update();
  loadWords().then(update);
  return { el, update };
}
