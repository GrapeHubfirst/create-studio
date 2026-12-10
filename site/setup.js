// A new customer's first-run setup, one step per page: the subscription, the KIE key (the only one needed), connecting
// their AI assistant, and a last page offering the optional OpenAI and ElevenLabs keys, each opened in place. Closing it
// before the KIE key says how to come back. It reads the same account data the app already has (/api/me) and saves keys
// with the same route as Settings, which keeps every control for later changes. Team accounts never see it.
import { api } from './api.js';
import { renderAssistants } from './assistants.js';
import { VIDEOS, videoSrc, posterSrc } from './shared/tutorial-videos.js';

const PAID_TEXT = { active: 'Active', trialing: 'Trial' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const longDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

const KEY_STEPS = {
  kie: {
    title: 'Your KIE key.',
    why: 'This is the only key you need. KIE makes every video, image and song in Create Studio. You pay KIE directly at its own prices, and we never mark it up.',
    steps: [
      'Go to <a href="https://kie.ai" target="_blank" rel="noopener">kie.ai</a> and sign up.',
      'Go to <a href="https://kie.ai/billing" target="_blank" rel="noopener">kie.ai/billing</a> and buy credits. $5 is enough to try everything.',
      'Go to <a href="https://kie.ai/api-key" target="_blank" rel="noopener">kie.ai/api-key</a> and make a new key. Pick <strong>Never</strong> for when it expires, <strong>Allow any IP</strong> and <strong>All Models</strong>. Tick <strong>I understand the risk</strong>, then click <strong>Create</strong>. Create Studio needs these: a key limited to some IPs is refused, and a key that expires stops your studio without warning.',
      'Copy the key and paste it below.',
    ],
  },
  openai: {
    title: 'Your OpenAI key (optional).',
    why: 'GPT images already work on your KIE key. Your own OpenAI key adds the Fidelity setting: Low, Medium or High. This is OpenAI\'s developer site; a ChatGPT subscription is separate and doesn\'t count here.',
    steps: [
      'Go to <a href="https://platform.openai.com" target="_blank" rel="noopener">platform.openai.com</a> and sign up.',
      'Go to <a href="https://platform.openai.com/account/billing" target="_blank" rel="noopener">Billing</a> and add at least $5 of credit.',
      '<strong>Verify your organization</strong> under <a href="https://platform.openai.com/settings/organization/general" target="_blank" rel="noopener">Settings, Organization, General</a>. Your OpenAI key doesn\'t work until this is done, and it can take up to 30 minutes to start working.',
      'Go to <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">API keys</a> and click <strong>Create new secret key</strong>.',
      'Copy the key right away, because OpenAI shows it only once, and paste it below.',
    ],
  },
  // Christian's approved wording (PRD create-studio-audio §9.7).
  elevenlabs: {
    title: 'Your ElevenLabs key (optional).',
    why: 'ElevenLabs reads your voiceover scripts in any voice on your ElevenLabs account, including voices you clone there. You only need this key for voiceovers. You pay ElevenLabs directly.',
    steps: [
      'Go to <a href="https://elevenlabs.io" target="_blank" rel="noopener">elevenlabs.io</a> and sign up. A paid plan gives you more credits and lets you clone your own voices.',
      'Open <strong>Developers</strong>, then <strong>API Keys</strong>, and click <strong>Create API Key</strong>. Name it Create Studio.',
      'Leave <strong>Restrict Key</strong> on, and set Text to Speech to <strong>Access</strong>, Voices to <strong>Read</strong> and User to <strong>Read</strong>.',
      'Leave the credit limit off, or set it high. A key with a limit of 0 can\'t make anything, and a one minute voiceover uses about 900 credits.',
      'Leave the IP allow list empty, or Create Studio can\'t use the key.',
      'Copy the key and paste it below.',
    ],
  },
};
const NAMES = { kie: 'KIE', openai: 'OpenAI', elevenlabs: 'ElevenLabs' };

export class Setup {
  constructor(root, { getAccount, setAccount, onFinish, onClose }) {
    Object.assign(this, { root, getAccount, setAccount, onFinish, onClose });
    this.at = 0;
    this.msg = { text: '', err: false };
  }

  // The connector step shows only on a copy that has the connector (claude_connected is null where it is off).
  steps() {
    const a = this.getAccount();
    return ['plan', 'kie', ...(a.claude_connected == null ? [] : ['connect']), 'first'];
  }

  done(step) {
    const a = this.getAccount();
    return { plan: a.paid, kie: Boolean(a.kie_key_last4), connect: a.claude_connected === true, first: false }[step];
  }

  open() {
    const a = this.getAccount();
    const list = this.steps();
    // Coming back picks up at the first step not done (the last page once everything is).
    this.at = !a.kie_key_last4 ? (this.seen ? 1 : 0) : list.findIndex((s) => s !== 'plan' && !this.done(s));
    this.seen = true;
    this.extra = null; // 'openai' or 'elevenlabs' while an optional key's steps are open from the last page
    this.skipped = false; // the "you can finish anytime" page
    this.msg = { text: '', err: false };
    this.root.hidden = false;
    document.body.style.overflow = 'hidden';
    this.render();
  }

  close() { this.root.hidden = true; document.body.style.overflow = ''; this.onClose?.(); }

  get isOpen() { return !this.root.hidden; }

  go(n) {
    this.at = Math.min(this.steps().length - 1, Math.max(0, n));
    this.extra = null;
    this.msg = { text: '', err: false };
    this.render();
    this.root.scrollTop = 0;
    this.root.querySelector('#setup-title')?.focus({ preventScroll: true });
  }

  render() {
    const list = this.steps();
    const step = this.extra || list[this.at];
    const a = this.getAccount();
    const last = !this.extra && this.at === list.length - 1;
    const top = this.skipped ? '' : this.extra ? '<span class="caps">Optional</span>'
      : `<span class="caps">Step ${this.at + 1} of ${list.length}</span><span class="setup-bars" aria-hidden="true">${list.map((_, i) => `<i class="${i <= this.at ? 'on' : ''}"></i>`).join('')}</span>`;
    this.root.innerHTML = `
      <div class="setup-top">
        <span class="logo"><svg class="mark" width="22" height="22" aria-hidden="true"><use href="#mark"/></svg><span class="word wide">Create Studio</span></span>
        ${this.skipped ? '' : '<button type="button" class="link-btn" id="setup-skip">Skip setup for now</button>'}
      </div>
      <div class="setup-main">
        <div class="setup-step-of">${top}</div>
        <h1 class="wide" id="setup-title" tabindex="-1"></h1>
        <div class="setup-body"></div>
      </div>
      <div class="setup-foot">
        <button type="button" class="pill-btn ghost" id="setup-back"${this.at === 0 && !this.extra || this.skipped ? ' style="visibility:hidden"' : ''}>Back</button>
        <div class="right"><button type="button" class="pill-btn" id="setup-next"></button></div>
      </div>`;
    const q = (s) => this.root.querySelector(s);
    const body = q('.setup-body');
    const next = q('#setup-next');
    q('#setup-skip')?.addEventListener('click', () => this.skip());
    q('#setup-back').addEventListener('click', () => (this.extra ? this.go(this.at) : this.go(this.at - 1)));
    next.addEventListener('click', () => (this.skipped ? this.close() : this.extra ? this.go(this.at) : last ? this.finish() : this.go(this.at + 1)));
    const nextLabel = (ok, label = 'Next') => { next.textContent = ok ? label : 'Skip this step'; next.classList.toggle('primary', ok); next.classList.toggle('ghost', !ok); };

    if (this.skipped) {
      q('#setup-title').textContent = 'No problem, you can finish anytime.';
      body.innerHTML = '<p>Click your initial at the top right and choose <strong>Finish setup</strong> whenever you\'re ready. It takes about 5 minutes, and you\'ll pick up right where you left off.</p>';
      nextLabel(true, 'Got it');
    } else if (step === 'plan') {
      q('#setup-title').textContent = 'Welcome to Create Studio.';
      const renews = a.current_period_end ? `<li><span>${a.cancel_at_period_end ? 'Ends' : 'Renews'}</span><b>${esc(longDate(a.current_period_end))}</b></li>` : '';
      body.innerHTML = `<p>Setup takes about 5 to 10 minutes. You only need one thing: a KIE key. Every video, image and song in Create Studio runs on it. You can add more later if you want them.</p>
        <figure class="setup-video"><video controls playsinline preload="metadata" poster="${posterSrc(VIDEOS.setup)}" src="${videoSrc(VIDEOS.setup)}"></video>
          <figcaption>Watch this 3 minute tutorial first. It walks through the whole setup: your KIE key, then connecting your AI.</figcaption></figure>
        <ul class="setup-list"><li><span>Subscription</span><b>${esc(PAID_TEXT[a.status] || 'Not active')}</b></li>${renews}</ul>
        ${a.manage_url ? `<p><a href="${esc(a.manage_url)}" target="_blank" rel="noopener">Manage your subscription in Whop</a></p>` : ''}`;
      nextLabel(true, 'Start');
    } else if (KEY_STEPS[step]) {
      const k = KEY_STEPS[step];
      const name = NAMES[step];
      const last4 = a[`${step}_key_last4`];
      q('#setup-title').textContent = k.title;
      body.innerHTML = `<p>${k.why}</p>
        <ol class="steps">${k.steps.map((s) => `<li>${s}</li>`).join('')}</ol>
        <form class="setup-key" id="setup-key-form">
          <input class="field" id="setup-key" type="password" autocomplete="off" placeholder="Paste your ${name} key" aria-label="${name} key">
          <button class="pill-btn ${last4 ? 'ghost' : 'primary'}" type="submit">${last4 ? 'Replace key' : 'Save and check'}</button>
        </form>
        <div class="setup-saved${this.msg.err ? ' err' : ''}" id="setup-saved" role="status"></div>
        <div class="note-box"><strong>Keep your key private.</strong> Paste it only here, never into a chat. Create Studio checks it with ${name}, stores it encrypted and never shows it again in full. <a href="/keys-guide.html#${step}" target="_blank" rel="noopener">The full guide</a>.</div>`;
      q('#setup-saved').textContent = this.msg.text || (last4 ? `Saved. Your key ends in ${last4}.` : '');
      q('#setup-key-form').addEventListener('submit', (e) => { e.preventDefault(); this.saveKey(step, q('#setup-key').value.trim()); });
      if (this.extra) nextLabel(true, last4 ? 'Done' : 'Not now');
      else nextLabel(Boolean(last4));
    } else if (step === 'connect') {
      q('#setup-title').textContent = 'Connect your AI assistant.';
      body.innerHTML = '<p>Your assistant (Claude, ChatGPT or Codex) makes batches on your Dashboard, carries out the clips you click Regenerate on and edits your ads. Pick the app you use.</p><div id="setup-asst"></div><div class="asst-state" id="setup-asst-state" role="status"></div>';
      renderAssistants(q('#setup-asst'));
      const ok = a.claude_connected === true;
      q('#setup-asst-state').textContent = ok ? 'Connected.' : 'Not connected yet. This page checks again when you come back to it.';
      q('#setup-asst-state').classList.toggle('ok', ok);
      nextLabel(ok);
    } else {
      const ready = Boolean(a.kie_key_last4);
      q('#setup-title').textContent = ready ? "You're set." : 'Almost there.';
      const row = (label, ok, yes) => `<li><span>${label}</span><b>${ok ? yes : 'Not yet'}</b></li>`;
      const extra = (provider, label, what) => `<li><span><b>${label}</b> ${what}</span><button type="button" class="link-btn" data-extra="${provider}">${a[`${provider}_key_last4`] ? `Saved, ends in ${esc(a[`${provider}_key_last4`])}` : 'Add it now'}</button></li>`;
      body.innerHTML = `<p>${ready ? 'Everything works now. Describe an image or video, pick a model and press Make.' : 'Add your KIE key and everything works. You can do it now or later: click your initial at the top right and choose <strong>Finish setup</strong>.'}</p>
        <ul class="setup-list">${row('KIE key', a.kie_key_last4, `Ends in ${esc(a.kie_key_last4)}`)}${list.includes('connect') ? row('AI assistant', a.claude_connected === true, 'Connected') : ''}</ul>
        <h2 class="setup-sub">Optional extras. Add them anytime under API keys.</h2>
        <ul class="setup-list setup-extras">
          ${extra('openai', 'OpenAI key.', 'Unlocks Low, Medium and High fidelity on GPT images. About 5 minutes.')}
          ${extra('elevenlabs', 'ElevenLabs key.', 'For voiceovers, in your own voices, including ones you clone. About 5 minutes.')}
        </ul>`;
      for (const b of body.querySelectorAll('[data-extra]')) b.addEventListener('click', () => this.openExtra(b.dataset.extra));
      nextLabel(true, ready ? 'Start making' : 'Finish later');
    }
  }

  openExtra(provider) {
    this.extra = provider;
    this.msg = { text: '', err: false };
    this.render();
    this.root.scrollTop = 0;
    this.root.querySelector('#setup-title')?.focus({ preventScroll: true });
  }

  // Closing before the KIE key shows one page saying how to come back; after it, setup just closes.
  skip() {
    try { sessionStorage.setItem('cs_setup_skip', '1'); } catch {}
    if (this.getAccount().kie_key_last4) { this.close(); return; }
    this.skipped = true;
    this.extra = null;
    this.render();
  }

  async saveKey(provider, value) {
    if (!value) { this.root.querySelector('#setup-key')?.focus(); return; }
    const saved = this.root.querySelector('#setup-saved');
    saved.classList.remove('err');
    saved.textContent = 'Checking with ' + NAMES[provider] + '…';
    try {
      this.setAccount(await api('PUT', '/api/account/keys', { [provider]: value }));
      this.msg = { text: '', err: false };
    } catch (e) { this.msg = { text: e.message, err: true }; }
    this.render();
  }

  // Coming back to the tab (after connecting the assistant elsewhere) redraws the open step with fresh data.
  // A key step is left alone, so a half-pasted key survives: the KIE step, and an optional key opened from the last page.
  refresh() { if (this.isOpen && !this.extra && !KEY_STEPS[this.steps()[this.at]]) this.render(); }

  finish() { this.close(); this.onFinish?.(); }
}
