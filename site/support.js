// Help, in the studio's bottom-left corner (2026-11-21, Clark, with Christian's OK). A small round glass button opens a
// glass menu: Tutorial videos (the same pop-up as the account menu's, web/tutorials.js), Report a bug, Share an idea
// and Get help. The last three open one glass form that sends POST /api/support (worker/support.js); the owner reads
// what comes in under Admin, Support.
import { api } from './api.js';
import { toast } from './grid.js';

export const SUPPORT_EMAIL = 'support@trycreatestudio.app';
const SHOT_MAX = 8 * 1024 * 1024;
const SHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const FORMS = {
  bug: {
    title: 'Report a bug',
    text: 'Tell us what happened and what you expected. A screenshot helps a lot.',
    placeholder: 'What did you click, and what went wrong?',
    sent: 'Thanks. Your bug report is in, and we will look at it.',
  },
  idea: {
    title: 'Share an idea',
    text: 'What would make Create Studio better for you? Every idea gets read.',
    placeholder: 'I wish Create Studio could…',
    sent: 'Thanks. Your idea is in.',
  },
  help: {
    title: 'Get help',
    text: `Ask us anything. We answer at your account's email. You can also email ${SUPPORT_EMAIL}.`,
    placeholder: 'What do you need a hand with?',
    sent: 'Thanks. We will reply to your account\'s email.',
  },
};

const ICONS = {
  help: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.2 9.3a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.6-2.8 4.2"/><circle cx="12" cy="18" r="0.6" fill="currentColor"/></svg>',
  play: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  bug: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="7" y="8" width="10" height="12" rx="5"/><path d="M9 8a3 3 0 0 1 6 0M3 13h4M17 13h4M4 7l3 2M20 7l-3 2M4 19l3-2M20 19l-3-2"/></svg>',
  idea: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
  chat: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l.9-4.4A8 8 0 1 1 20 12z"/></svg>',
  x: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
};

const toBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error('The screenshot could not be read'));
  r.readAsDataURL(file);
});

export class Support {
  // tutorials: the Tutorials pop-up. tab: a function that says which tab is open now, sent with each report.
  constructor({ tutorials, tab = () => '' }) {
    this.tutorials = tutorials;
    this.tab = tab;
    this.kind = 'bug';
    this.file = null;

    const wrap = Object.assign(document.createElement('div'), { className: 'help', id: 'help' });
    wrap.innerHTML = `
      <div class="help-menu" id="help-menu" role="menu" aria-label="Help" hidden>
        <button type="button" role="menuitem" data-act="videos">${ICONS.play}<span>Tutorial videos</span></button>
        <button type="button" role="menuitem" data-act="bug">${ICONS.bug}<span>Report a bug</span></button>
        <button type="button" role="menuitem" data-act="idea">${ICONS.idea}<span>Share an idea</span></button>
        <button type="button" role="menuitem" data-act="help">${ICONS.chat}<span>Get help</span></button>
      </div>
      <button type="button" class="help-btn" id="help-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="help-menu" title="Help" aria-label="Help">${ICONS.help}</button>`;
    document.body.append(wrap);
    this.wrap = wrap;
    this.menu = wrap.querySelector('#help-menu');
    this.btn = wrap.querySelector('#help-btn');

    const back = Object.assign(document.createElement('div'), { className: 'modal-backdrop help-back', id: 'help-modal', hidden: true });
    back.innerHTML = `<form class="tut help-form" id="help-form" role="dialog" aria-modal="true" aria-labelledby="help-title" novalidate>
        <button type="button" class="tut-x" id="help-x" aria-label="Close">${ICONS.x}</button>
        <div class="tut-head">
          <span class="caps tut-kicker">Help</span>
          <h2 id="help-title"></h2>
          <p id="help-text"></p>
        </div>
        <textarea class="field help-msg" id="help-msg" rows="6" maxlength="4000" required></textarea>
        <div class="help-shot" id="help-shot-row">
          <button type="button" class="pill-btn ghost" id="help-shot-btn">Add a screenshot</button>
          <span class="help-shot-name" id="help-shot-name"></span>
          <button type="button" class="link-btn" id="help-shot-clear" hidden>Remove</button>
          <input type="file" id="help-shot" accept="image/png,image/jpeg,image/webp" hidden>
        </div>
        <p class="help-err" id="help-err" role="alert" hidden></p>
        <div class="help-actions">
          <a class="link-btn" href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>
          <button type="submit" class="pill-btn primary" id="help-send">Send</button>
        </div>
      </form>`;
    document.body.append(back);
    this.back = back;
    const q = (s) => back.querySelector(s);
    this.q = q;

    this.btn.addEventListener('click', (e) => { e.stopPropagation(); this.setMenu(this.menu.hidden); });
    this.menu.addEventListener('click', (e) => {
      e.stopPropagation();
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      this.setMenu(false);
      if (act === 'videos') this.tutorials.list();
      else this.open(act);
    });
    document.addEventListener('click', () => this.setMenu(false));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!this.menu.hidden) { this.setMenu(false); this.btn.focus(); }
      else if (!back.hidden) { e.preventDefault(); this.close(); }
    });

    q('#help-x').addEventListener('click', () => this.close());
    back.addEventListener('click', (e) => { if (e.target === back) this.close(); });
    q('#help-shot-btn').addEventListener('click', () => q('#help-shot').click());
    q('#help-shot').addEventListener('change', (e) => this.pick(e.target.files?.[0] || null));
    q('#help-shot-clear').addEventListener('click', () => this.pick(null));
    // A screenshot pasted straight into the form (Cmd+V after a screen grab) is added too.
    q('#help-form').addEventListener('paste', (e) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => SHOT_TYPES.includes(x.type));
      if (f) { e.preventDefault(); this.pick(f); }
    });
    q('#help-form').addEventListener('submit', (e) => { e.preventDefault(); this.send(); });
  }

  setMenu(open) {
    this.menu.hidden = !open;
    this.btn.setAttribute('aria-expanded', String(open));
    if (open) this.menu.querySelector('button')?.focus({ preventScroll: true });
  }

  open(kind) {
    this.kind = kind;
    const f = FORMS[kind];
    const q = this.q;
    q('#help-title').textContent = f.title;
    q('#help-text').textContent = f.text;
    q('#help-msg').placeholder = f.placeholder;
    q('#help-msg').value = '';
    q('#help-shot-row').hidden = kind === 'idea';
    this.pick(null);
    this.error('');
    this.lastFocus = document.activeElement;
    this.back.hidden = false;
    q('#help-msg').focus({ preventScroll: true });
  }

  close() {
    if (this.back.hidden) return;
    this.back.hidden = true;
    this.lastFocus?.focus?.({ preventScroll: true });
  }

  pick(file) {
    const q = this.q;
    q('#help-shot').value = '';
    if (file && !SHOT_TYPES.includes(file.type)) { this.error('The screenshot has to be a PNG, JPG or WEBP'); return; }
    if (file && file.size > SHOT_MAX) { this.error('The screenshot has to be under 8 MB'); return; }
    this.error('');
    this.file = file;
    q('#help-shot-name').textContent = file ? (file.name || 'Pasted screenshot') : '';
    q('#help-shot-clear').hidden = !file;
    q('#help-shot-btn').textContent = file ? 'Change screenshot' : 'Add a screenshot';
  }

  error(text) {
    const el = this.q('#help-err');
    el.textContent = text;
    el.hidden = !text;
  }

  async send() {
    const q = this.q;
    const message = q('#help-msg').value.trim();
    if (!message) { this.error('Write a few words first'); q('#help-msg').focus(); return; }
    const button = q('#help-send');
    button.disabled = true;
    button.textContent = 'Sending…';
    try {
      const context = {
        tab: String(this.tab() || ''),
        page: location.pathname + location.hash,
        browser: navigator.userAgent,
        screen: `${innerWidth}x${innerHeight}`,
        look: document.documentElement.dataset.look || '',
      };
      const shot = this.file && this.kind !== 'idea' ? { type: this.file.type, data: await toBase64(this.file) } : undefined;
      await api('POST', '/api/support', { kind: this.kind, message, context, shot });
      this.close();
      toast(FORMS[this.kind].sent);
    } catch (e) {
      this.error(e.message || 'It did not send. Try again, or email us.');
    } finally {
      button.disabled = false;
      button.textContent = 'Send';
    }
  }
}
