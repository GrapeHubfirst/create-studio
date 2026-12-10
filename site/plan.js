// The Plan tab (PRD create-studio-plan-tab §9.5): a person's plans as storyboard rows with their saved characters on
// top, and one plan walked page by page from a script to clips. The tab only collects and shows: every page that spends
// credits sends one request with its models, the person's own AI agent does the work through the connector, and the
// results come back as tiles in the plan's Dashboard project. Built from Video Editing's request loop and the composer's
// model menus, so the menus, the estimate and the voice samples behave the same here.
import { api } from './api.js';
import { getToken } from './auth.js';
import { toast } from './grid.js';
import { SENT_TOAST, TELL_AGENT, waitLine, agentState, sayRow, asksList } from './shared/waiting.js';
import { icon } from './icons.js';
import { emptyState } from './reveal.js';
import { quoteAt } from './shared/quotes.js';
import { Composer } from './composer.js';
import { EDIT_STYLES, STYLE_ALIASES, LIMITS } from './shared/edit-spec.js';
import { MODELS, IMAGE_MODEL_KEYS, VIDEO_MODEL_KEYS, VOICE_MODEL_KEYS, SONG_MODEL_KEYS, FIDELITY, VOICE_SPEEDS, routeModel, allowedRatios, creditsToUsd, needsFidelityNote } from './shared/models.js';
import { SWIPE_FILE_LIMITS } from './shared/swipe-files-spec.js';
import { PLAN_LIMITS, TALKING_TYPES, VIDEO_DEFAULT, IMAGE_DEFAULT, VOICE_DEFAULT, SONG_DEFAULT, stepItems, stepEstimate, autoSteps, autoTotal, AUTO_REDO_NOTE, scenePlan, oldDrama, draftsFirst, draftLabel, SCENE_MODEL } from './shared/plan-spec.js';

// What the Plan page says about a drama, which is made scene by scene (D-89).
const SCENE_TIP = 'Each scene is one clip, made in one pass from your character sheets and sets.';
const DRAFT_TIP = 'At 1080p each scene is drafted at 480p first. After your go-ahead in chat, that same draft is rendered up to 1080p.';
const OLD_DRAMA_NOTE = 'This plan was written before dramas were made scene by scene. Everything it made is still here and in its project. To make more of it, click Ask for changes on this page and your AI agent rewrites the plan as scenes. Your character sheets and sets are used again at no cost.';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (cls, text, onClick) => { const b = el('button', cls, text); b.type = 'button'; if (onClick) b.addEventListener('click', onClick); return b; };
const ago = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min` : `${Math.round(m / 60)} h`;
};
// "2 hours ago" for today, "Nov 9" before that.
const when = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) { const h = Math.round(m / 60); return `${h} ${h === 1 ? 'hour' : 'hours'} ago`; }
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
// A saved ad's title: the page that ran it, else its file name without the extension.
const adTitle = (a) => a.copy?.page_name || String(a.name || '').replace(/\.(mp4|mov|png|jpe?g|webp)$/i, '') || 'Saved ad';
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const n0 = (x) => Math.round(Number(x) || 0).toLocaleString('en-US');
const adTypeOf = (t) => { const id = STYLE_ALIASES[t] || t; return EDIT_STYLES.some((s) => s.id === id) ? id : null; };
// An image swipe (the winning ad is a picture) has no video type: its steps and its row read as an image ad.
const IMAGE_AD = 'image-ad';
const adKeyOf = (p) => (p?.kind === 'swipe' && (p?.reference_ad?.kind === 'image' || p?.image_ad) ? IMAGE_AD : p?.ad_type);
const typeTitle = (t) => (t === IMAGE_AD ? 'Image ad' : EDIT_STYLES.find((s) => s.id === adTypeOf(t))?.title || 'No ad type yet');
const STEP_COLUMN = { plan: 'plan_at', voice: 'voice_done_at', cast: 'cast_done_at', frames: 'frames_done_at', clips: 'clips_done_at', broll: 'broll_done_at' };
// Each page's name in the step bar (PRD §9.5).
function stepLabel(step, adType, { short = false } = {}) {
  const t = adTypeOf(adType);
  if (step === 'cast') return t === 'drama' && !short ? 'Characters and sets' : 'Characters';
  if (step === 'clips') return t === 'voiceover-broll' ? 'B-roll clips' : TALKING_TYPES.includes(t) ? 'Talking clips' : 'Clips';
  if (step === 'frames' && adType === IMAGE_AD) return 'Image ads';
  return { script: 'Script', plan: 'Plan', voice: 'Voice', frames: 'Start frames', broll: 'B-roll clips' }[step] || step;
}
const SCRIPT_TYPES = { pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown' };
const VOICE_TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4' };
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const REFERENCE_TYPES = { mp4: 'video/mp4', mov: 'video/quicktime' };
// A swipe's winning ad may be an image ad too (PRD swipe-engine-remake §9 item 10), up to 30 MB.
const REFERENCE_IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const REFERENCE_IMAGE_MAX = 30 * 1024 * 1024;
const SINGER = [{ value: 'any', label: 'Any' }, { value: 'm', label: 'Male' }, { value: 'f', label: 'Female' }];
const SCRIPT_MAX = 25 * 1024 * 1024;
const PHOTO_MAX = 20 * 1024 * 1024;
const PDF_WAIT_MS = 3 * 60000;
const CHANGE_CLEARS = 'Changing this clears the later steps, so you\'ll say yes to them again.';
// Reasons the person gave themselves, never shown as "turned down".
const OWN_REASONS = ['Cancelled', 'Plan deleted', 'You uploaded your own voiceover', 'You skipped B-roll'];
// The signed links change on every read, so the change signature leaves them out.
const sigOf = (v) => JSON.stringify(v, (k, x) => (k === 'preview_url' || k === 'filmstrip' || k === 'url' ? undefined : x));

// One class, two tabs (the owner, 2026-11-15: the swipe "should have its own tab ... the same structure as the plan
// tab, where they could see all their past swipes ... their brands at the top instead of their characters"). The Plan
// tab lists plans from a script; the Swipe tab (swipe: true) lists swipes, opens on a box that takes a winning ad's
// link or file, and shows the person's brands on top. A plan's pages are the same in both.
export class PlanTab {
  constructor(root, { swipe = false } = {}) {
    this.root = root;
    this.swipe = swipe;
    this.base = swipe ? 'swipe' : 'plan';
    this.account = { role: null, claude_connected: null, eleven: true, openai: true, auto: false };
    this.planId = null;      // the open plan
    this.view = null;        // its last planView
    this.page = null;        // the page shown: script, plan, voice, cast, frames, clips, broll
    this.sig = null;
    this.listSig = null;
    this.models = {};        // this plan's picks per paid step
    this.voices = null;      // the person's ElevenLabs voices, loaded once
    this.hiddenChars = new Set(); // characters deleted a moment ago, while Undo is still on screen
    this.hiddenPlans = new Set(); // plans deleted a moment ago, while Undo is still on screen
    this.resume = null;      // {id, stage, count} for "Pick up where you left off"
    // The composer's sample player (playSample) and menus run on these.
    this.player = new Audio();
    this.samples = new Map();
    this.build();
    document.addEventListener('click', (e) => { if (!e.target.closest?.('.control')) this.closeMenus(); });
    setInterval(() => this.tick(), 5000);
  }

  // Who is looking: the owner bills the team's keys; a customer their own (setAccount from app.js after /api/me).
  setAccount(a) {
    this.account = { ...this.account, ...a };
    if (this.view && !this.root.hidden) this.render();
  }
  get hasOpenAI() { return this.account.openai !== false; }
  // The top bar's Auto mode switch (D-83). Off, every page here is what it was before the switch existed.
  get auto() { return this.account.auto === true; }

  build() {
    // The Swipe tab has two views (PRD swipe-engine-swipe-files §9 item 6): My swipes (#swipe) and Swipe Files
    // (#swipe/files[/<folder id>]). The switch is hidden while a swipe's own pages are open.
    this.root.innerHTML = `
      ${this.swipe ? `<div class="segmented swipe-views" id="swipe-views"><button type="button" data-v="mine">My swipes</button><button type="button" data-v="files">Swipe Files</button></div>
      <section class="plan-wrap" id="swipe-files" hidden></section>` : ''}
      <section class="plan-wrap" id="plan-history">
        <div id="plan-faces-block" hidden><p class="plan-label">${this.swipe ? 'Your brands' : 'Your characters'}</p><div class="plan-faces" id="plan-faces"></div></div>
        ${this.swipe ? `<div class="swipe-start" id="swipe-start">
          <h2 class="plan-title">Swipe a winning ad</h2>
          <p class="muted">Remake any ad that already works for your brand, beat for beat. Your AI agent studies it, rewrites it for your product and makes it.</p>
          <div class="swipe-start-link"><input class="field" id="swipe-start-url" type="url" maxlength="500" placeholder="Paste a Meta Ads Library link"><button class="pill-btn primary" type="button" id="swipe-start-get">Get the ad</button></div>
          <div class="clean-drop swipe-start-drop" id="swipe-start-drop"><p>or drop its video or image here</p><button class="link-btn" type="button" id="swipe-start-pick">choose a file</button><input type="file" id="swipe-start-file" accept=".mp4,.mov,.png,.jpg,.jpeg,.webp,video/mp4,video/quicktime,image/png,image/jpeg,image/webp" hidden></div>
        </div>` : ''}
        <div id="plan-resume-slot"></div>
        <div class="plan-bar">
          <p class="plan-label">${this.swipe ? 'All swipes' : 'All plans'}</p>
          ${this.swipe ? '' : `<form class="edit-new" id="plan-new"><input class="field" id="plan-new-name" maxlength="${PLAN_LIMITS.nameChars}" placeholder="Name your new plan"><button class="pill-btn primary" type="submit">New plan</button></form>`}
        </div>
        <div class="empty-note" id="plan-empty" hidden></div>
        <div class="plan-rows" id="plan-rows"></div>
      </section>
      <section class="plan-wrap" id="plan-page" hidden></section>
      <div class="modal-backdrop" id="plan-ask-modal" hidden>
        <form class="modal" id="plan-ask-form">
          <strong>Ask for changes</strong>
          <p id="plan-ask-text"></p>
          <p id="plan-ask-warn" hidden>${CHANGE_CLEARS}</p>
          <textarea class="field area" id="plan-ask-note" rows="4" maxlength="${PLAN_LIMITS.noteChars}" placeholder="For example: make her older and put the scene at night"></textarea>
          <div class="modal-actions"><button type="button" class="pill-btn ghost" id="plan-ask-cancel">Cancel</button><button class="pill-btn primary" type="submit">Send</button></div>
          <div class="msg" id="plan-ask-msg"></div>
        </form>
      </div>`;
    this.$ = (id) => this.root.querySelector(`#${id}`);
    if (this.swipe) {
      const file = this.$('swipe-start-file'); const drop = this.$('swipe-start-drop');
      this.$('swipe-start-get').addEventListener('click', () => this.startSwipe({ url: this.$('swipe-start-url').value }));
      this.$('swipe-start-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.startSwipe({ url: this.$('swipe-start-url').value }); } });
      this.$('swipe-start-pick').addEventListener('click', () => file.click());
      file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) this.startSwipe({ file: f }); });
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) this.startSwipe({ file: f }); });
      this.$('swipe-views').addEventListener('click', (e) => {
        const v = e.target.closest('button')?.dataset.v;
        if (v === 'files' && !this.filesOpen) this.openFiles(this.folderId);
        if (v === 'mine' && this.filesOpen) this.openHistory();
      });
    } else {
      this.$('plan-new').addEventListener('submit', (e) => { e.preventDefault(); this.create(); });
    }
    this.$('plan-ask-cancel').addEventListener('click', () => { this.$('plan-ask-modal').hidden = true; });
    this.$('plan-ask-form').addEventListener('submit', (e) => { e.preventDefault(); this.sendChange(); });
  }

  // ---- Where the tab opens: #plan is the history, #plan/<id> a plan at its current page ----

  show(hash) {
    const [, id, page] = (hash || '').split('/');
    if (this.swipe && id === 'files') this.openFiles(page || null);
    else if (id) this.openPlan(id, page); else this.openHistory();
  }

  // Which part of the tab shows: the list ('history'), Swipe Files ('files') or one plan's pages ('page').
  showSection(which) {
    this.filesOpen = which === 'files';
    this.$('plan-history').hidden = which !== 'history';
    this.$('plan-page').hidden = which !== 'page';
    if (!this.swipe) return;
    this.$('swipe-files').hidden = which !== 'files';
    this.$('swipe-views').hidden = which === 'page';
    for (const b of this.$('swipe-views').children) b.classList.toggle('on', b.dataset.v === (which === 'files' ? 'files' : 'mine'));
  }

  async openHistory() {
    this.planId = null; this.view = null; this.sig = null;
    this.showSection('history');
    history.replaceState(null, '', `#${this.base}`);
    await this.loadHistory(true);
  }

  async loadHistory(force = false) {
    let items; let chars;
    try {
      // The Swipe tab shows the person's brands where the Plan tab shows saved characters.
      [{ items }, { items: chars }] = await Promise.all([api('GET', '/api/plans'), api('GET', this.swipe ? '/api/brands' : '/api/characters')]);
    } catch (e) { this.$('plan-empty').hidden = false; this.$('plan-empty').textContent = e.message; this.emptyDrawn = false; return; }
    if (this.planId) return;
    // Each tab lists its own kind: swipes in Swipe, plans from a script in Plan.
    items = items.filter((p) => !this.hiddenPlans.has(p.id) && (p.kind === 'swipe') === this.swipe);
    const sig = JSON.stringify([items.map((p) => [p.id, p.name, p.ad_type, p.steps, p.stage, p.waiting, p.filmstrip.length, p.updated_at]), chars.map((c) => c.id), [...this.hiddenChars], [...this.hiddenPlans]]);
    if (!force && sig === this.listSig) return;
    this.listSig = sig;
    this.items = items; this.chars = chars;
    this.renderFaces();
    await this.renderResume(items);
    this.$('plan-empty').hidden = items.length > 0;
    if (!items.length && !this.emptyDrawn) {
      this.emptyDrawn = true;
      emptyState(this.$('plan-empty'), this.swipe ? 'No swipes yet. Paste a winning ad\'s link above, or drop its video or image, and your AI agent remakes it for your brand.' : 'No plans yet. Name one, drop in your script, and your AI agent plans every scene.', quoteAt(Math.floor(Math.random() * 1000)));
    }
    this.$('plan-rows').replaceChildren(...items.map((p) => this.row(p)));
  }

  // "Your characters": round faces cut from each saved sheet, each with a delete x and Undo.
  renderFaces() {
    if (this.swipe) return this.renderBrands();
    const chars = (this.chars || []).filter((c) => !this.hiddenChars.has(c.id));
    this.$('plan-faces-block').hidden = !chars.length;
    this.$('plan-faces').replaceChildren(...chars.map((c) => {
      const f = this.face(c);
      const x = btn('x', '×', () => this.deleteCharacter(c));
      x.setAttribute('aria-label', `Delete ${c.name}`);
      f.append(x);
      return f;
    }));
  }

  // The Swipe tab's top row: each brand as a round photo with its name (a click opens it in Brands), then Add brand.
  renderBrands() {
    const go = (hash) => document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash } }));
    const chips = (this.chars || []).map((b) => {
      const f = el('button', 'plan-face brand');
      f.type = 'button';
      const ph = el('div', 'ph');
      const src = b.photo_previews?.[0];
      if (src) ph.append(Object.assign(document.createElement('img'), { src, alt: '', loading: 'lazy' }));
      f.append(ph, el('span', '', b.name));
      f.title = `Open ${b.name} in Brands`;
      f.addEventListener('click', () => go(`#brands/${b.id}`));
      return f;
    });
    const add = el('button', 'plan-face brand add');
    add.type = 'button';
    const ph = el('div', 'ph'); ph.textContent = '+';
    add.append(ph, el('span', '', 'Add brand'));
    add.addEventListener('click', () => go('#brands/new'));
    this.$('plan-faces-block').hidden = false;
    this.$('plan-faces').replaceChildren(...chips, add);
  }

  // The Swipe tab's start box: a winning ad by its Ads Library link or as a file makes a new swipe with the ad already
  // in, picks the brand when the person has only one, and opens the swipe's page 1. A link that cannot be fetched
  // leaves nothing behind and says why.
  async startSwipe({ url = '', file = null }) {
    const link = String(url || '').trim();
    if (!file && !link) { toast('Paste the ad\'s Meta Ads Library link, or drop its video or image'); this.$('swipe-start-url').focus(); return; }
    const box = this.$('swipe-start');
    if (box.classList.contains('busy')) return;
    if (file) {
      const ext = file.name.split('.').pop().toLowerCase();
      const type = REFERENCE_IMAGE_TYPES[ext] || REFERENCE_TYPES[ext] || '';
      if (!type) { toast('Upload the ad as an MP4 or MOV video, or a PNG, JPG or WEBP image'); return; }
      if (type.startsWith('image/') && file.size > REFERENCE_IMAGE_MAX) { toast('Images can be up to 30 MB'); return; }
      if (file.size > LIMITS.uploadBytes) { toast(`Files can be up to ${LIMITS.uploadCapText}`); return; }
    }
    box.classList.add('busy');
    const status = el('p', 'muted swipe-start-status', file ? `Uploading ${file.name}` : 'Getting the ad from the Meta Ads Library. This takes up to a minute.');
    box.append(status);
    let made = null;
    try {
      const base = file ? file.name.replace(/\.[^.]+$/, '') : 'the winning ad';
      made = await api('POST', '/api/plans', { name: `Swipe of ${base}`.slice(0, PLAN_LIMITS.nameChars), kind: 'swipe' });
      let v;
      if (file) {
        const ext = file.name.split('.').pop().toLowerCase();
        const type = REFERENCE_IMAGE_TYPES[ext] || REFERENCE_TYPES[ext];
        v = !type.startsWith('image/') && file.size > LIMITS.singleUploadBytes
          ? await this.sendParts(`/api/plans/${made.id}/reference/uploads`, { name: file.name, type, size: file.size }, file, (p) => { status.textContent = `Uploading ${file.name} · ${Math.round(p * 100)}%`; })
          : await this.xhr('POST', `/api/plans/${made.id}/reference`, file, { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, (p) => { status.textContent = `Uploading ${file.name} · ${Math.round(p * 100)}%`; });
      } else {
        v = await api('POST', `/api/plans/${made.id}/reference/link`, { url: link });
        const page = v.plan.reference_ad?.copy?.page_name;
        if (page) await api('PATCH', `/api/plans/${made.id}`, { name: `Swipe of ${page}`.slice(0, PLAN_LIMITS.nameChars) });
      }
      const brands = (this.chars || []);
      if (brands.length === 1) await api('PATCH', `/api/plans/${made.id}`, { brand_id: brands[0].id }).catch(() => {});
      this.$('swipe-start-url').value = '';
      this.openPlan(made.id, 'script');
    } catch (e) {
      toast(e.message);
      if (made) await api('POST', `/api/plans/${made.id}/delete`).catch(() => {});
    } finally {
      box.classList.remove('busy');
      status.remove();
    }
  }

  face(c, cls = '') {
    const f = el('div', `plan-face${cls}`);
    const ph = el('div', 'ph');
    if (c.preview_url) ph.append(Object.assign(document.createElement('img'), { src: c.preview_url, alt: '', loading: 'lazy' }));
    f.append(ph, el('span', '', c.name));
    f.title = c.about || c.name;
    return f;
  }

  // The delete waits out the toast, so Undo needs no route: the file is only deleted once Undo is gone.
  deleteCharacter(c) {
    this.hiddenChars.add(c.id);
    this.renderFaces();
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      try { await api('POST', `/api/characters/${c.id}/delete`); } catch (e) { toast(e.message); }
      this.hiddenChars.delete(c.id);
      if (!this.planId) this.loadHistory(true).catch(() => {});
    }, 6500);
    toast(`${c.name} deleted`, 'Undo', () => {
      undone = true; clearTimeout(timer);
      this.hiddenChars.delete(c.id);
      this.renderFaces();
    });
  }

  deletePlan(p) {
    this.hiddenPlans.add(p.id);
    this.loadHistory(true).catch(() => {});
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      try { await api('POST', `/api/plans/${p.id}/delete`); } catch (e) { toast(e.message); }
      this.hiddenPlans.delete(p.id);
      if (!this.planId) this.loadHistory(true).catch(() => {});
    }, 6500);
    toast(`${p.name} deleted`, 'Undo', () => {
      undone = true; clearTimeout(timer);
      this.hiddenPlans.delete(p.id);
      this.loadHistory(true).catch(() => {});
    });
  }

  // "Pick up where you left off": the newest plan not done yet, with its next step and how many things it makes.
  async renderResume(items) {
    const slot = this.$('plan-resume-slot');
    const p = items.find((x) => x.stage !== 'done');
    if (!p) { slot.replaceChildren(); this.resume = null; return; }
    if (!this.resume || this.resume.id !== p.id || this.resume.stage !== p.stage) {
      let count = 0;
      if (!['script', 'plan'].includes(p.stage)) {
        // Only the labels still to make: a step cancelled halfway keeps its finished tiles (planView.tiles by label).
        try { const v = await api('GET', `/api/plans/${p.id}`); count = stepItems(v.plan, p.stage).filter((k) => v.tiles?.[k]?.state !== 'success').length; } catch {}
      }
      this.resume = { id: p.id, stage: p.stage, count };
    }
    const card = el('div', 'plan-resume');
    const left = el('div');
    const next = p.waiting ? 'Waiting for your AI agent' : p.stage === 'script' ? 'Next: Add your script'
      : `Next: ${stepLabel(p.stage, adKeyOf(p))}${this.resume.count ? `, ${this.resume.count} to make` : ''}`;
    left.append(el('p', 'plan-label', 'Pick up where you left off'), el('h2', 'plan-title', p.name), el('div', 'next', `${typeTitle(adKeyOf(p))} · ${next}`));
    const right = el('div', 'right');
    if (p.filmstrip.length) right.append(this.film(p));
    right.append(btn('pill-btn primary', 'Continue', () => this.openPlan(p.id)));
    card.append(left, right);
    slot.replaceChildren(card);
  }

  // A storyboard row: name, type and time, this plan's steps, its faces and frames, and Continue.
  row(p) {
    const r = el('div', 'plan-row');
    const name = el('div');
    name.append(el('div', 'name', p.name), el('div', 'sub', `${p.kind === 'swipe' ? 'Swipe · ' : ''}${typeTitle(adKeyOf(p))} · ${when(p.updated_at)}`));
    // A waiting plan keeps its filmstrip; the waiting note sits under its step bar (PRD §9.5).
    const steps = el('div', 'plan-row-steps');
    steps.append(this.progress(['script', ...p.steps], p.stage, adKeyOf(p)));
    if (p.waiting) steps.append(el('span', 'plan-waiting', 'Waiting for your AI agent'));
    const done = p.stage === 'done';
    const go = btn('pill-btn ghost', done || p.waiting ? 'Open' : `Continue: ${p.stage === 'script' ? 'Script' : stepLabel(p.stage, adKeyOf(p))}`, (e) => { e.stopPropagation(); this.openPlan(p.id); });
    // The trash beside Open or Continue deletes the plan, with Undo (the owner, 2026-11-12).
    const trash = btn('plan-trash', '', (e) => { e.stopPropagation(); this.deletePlan(p); });
    trash.innerHTML = icon('trash', 16); trash.setAttribute('aria-label', `Delete ${p.name}`); trash.title = 'Delete plan';
    const actions = el('div', 'plan-row-go'); actions.append(go, trash);
    r.append(name, steps, this.film(p), actions);
    r.addEventListener('click', () => this.openPlan(p.id));
    return r;
  }

  film(p) {
    const f = el('div', 'plan-film');
    p.filmstrip.forEach((url, i) => {
      const it = el('i', i < (p.faces || 0) ? 'face' : '');
      it.style.backgroundImage = `url("${url}")`;
      f.append(it);
    });
    return f;
  }

  // The step bar: done steps a grey line, the current one a chrome line with a bold name. `onPick` makes reached steps
  // clickable (the plan page); the rows only show it.
  progress(pages, current, adType, { done = null, onPick = null, reached = null } = {}) {
    const bar = el('div', `plan-progress${onPick ? ' big' : ''}`);
    const at = current === 'done' ? pages.length : pages.indexOf(current);
    pages.forEach((page, i) => {
      const isDone = done ? done(page) : i < at;
      const s = el(onPick ? 'button' : 'div', `s${isDone ? ' done' : ''}${page === current ? ' now' : ''}`);
      // The rows are narrow, so a drama's "Characters and sets" is just "Characters" there.
      s.append(el('i'), el('span', '', stepLabel(page, adType, { short: !onPick })));
      if (onPick) {
        s.type = 'button';
        s.dataset.page = page;
        if (reached(page)) s.addEventListener('click', () => onPick(page)); else s.disabled = true;
        if (page === current) s.setAttribute('aria-current', 'step');
      }
      bar.append(s);
    });
    return bar;
  }

  // A swipe (Swipe an ad) remakes a winning ad for one of their brands; it is a plan of its own kind.
  async create(kind = 'plan') {
    const name = this.$('plan-new-name').value.trim();
    if (!name) { this.$('plan-new-name').focus(); toast(kind === 'swipe' ? 'Name your swipe first' : 'Name your plan first'); return; }
    try {
      const p = await api('POST', '/api/plans', kind === 'swipe' ? { name, kind } : { name });
      this.$('plan-new-name').value = '';
      this.openPlan(p.id, 'script');
    } catch (e) { toast(e.message); }
  }

  // ---- One plan ----

  async openPlan(id, page = null) {
    if (this.planId !== id) { this.models = {}; this.pasting = false; }
    this.brands = null; // read again: a brand may have been made in the Brands tab meanwhile
    this.planId = id; this.view = null; this.sig = null; this.page = null; this.wantPage = page || null;
    this.showSection('page');
    this.$('plan-page').replaceChildren();
    history.replaceState(null, '', `#${this.base}/${id}`);
    try { await this.refresh(true); } catch (e) { toast(e.message); this.openHistory(); }
  }

  async refresh(force = false) {
    if (!this.planId) return;
    const id = this.planId;
    const v = await api('GET', `/api/plans/${id}`);
    if (this.planId !== id || v.plan.id !== id) return;
    // A swipe opens in the Swipe tab and a plan in the Plan tab (an older link, or Back to your plan from Brands).
    if ((v.plan.kind === 'swipe') !== this.swipe) {
      this.planId = null;
      document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: `#${v.plan.kind === 'swipe' ? 'swipe' : 'plan'}/${id}` } }));
      return;
    }
    this.apply(v, force);
  }

  apply(v, force = false) {
    const sig = sigOf(v);
    const changed = force || sig !== this.sig;
    this.view = v; this.sig = sig;
    if (!this.page || !this.reached(this.page)) {
      this.page = this.wantPage && this.reached(this.wantPage) ? this.wantPage : this.defaultPage();
      this.wantPage = null;
    }
    if (changed) { if (!force && this.busy()) this.pending = true; else this.render(); }
    this.renderStatus();
  }

  // A menu open or a box being typed in: the poll waits so nothing is pulled out from under the person.
  busy() {
    if (this.root.querySelector('.control .menu:not([hidden])')) return true;
    const a = document.activeElement;
    return Boolean(a && this.root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName));
  }

  pages() { return ['script', ...this.view.steps]; }
  stageOf() { return this.view.stage; }
  isDone(page) {
    const p = this.view.plan;
    return page === 'script' ? p.has_script : Boolean(p[STEP_COLUMN[page]]);
  }
  reached(page) {
    const pages = this.pages();
    if (!pages.includes(page)) return false;
    const stage = this.stageOf();
    if (stage === 'done') return true;
    return pages.indexOf(page) <= pages.indexOf(stage);
  }
  // The page a plan opens on: its stage, page 1 while there is no plan and nobody is writing one, the last page when done.
  defaultPage() {
    const { stage, request, plan } = this.view;
    if (stage === 'done') return this.view.steps[this.view.steps.length - 1];
    if (stage === 'plan' && !plan.plan && request?.step !== 'plan') return 'script';
    // With Auto mode on, a plan that still has steps to make opens on the plan, where the total and the one yes are.
    if (this.auto && !request && plan.plan && stage !== 'plan') return 'plan';
    return stage;
  }
  // The request step each page sends: page 1 and the plan page both ask for the plan.
  stepOf(page) { return page === 'script' ? 'plan' : page; }

  go(page) {
    if (!this.reached(page)) return;
    this.page = page;
    this.render();
    window.scrollTo({ top: 0 });
  }

  render() {
    if (!this.view) return;
    this.pending = false;
    const box = this.$('plan-page');
    // Keep what the person is typing in the description through a redraw.
    const brief = this.root.querySelector('#plan-brief');
    const keep = brief && document.activeElement === brief ? { value: brief.value, start: brief.selectionStart, end: brief.selectionEnd } : null;
    const { plan } = this.view;
    const page = this.page;
    const pages = this.pages();
    const head = el('div', 'plan-head');
    const back = btn('pill-btn ghost back', page === 'script' ? (this.swipe ? '‹ All swipes' : '‹ All plans') : '‹ Back', () => {
      if (page === 'script') this.openHistory(); else this.go(pages[pages.indexOf(page) - 1]);
    });
    back.id = 'plan-back';
    head.append(back, el('h2', 'plan-title', plan.name), el('span', 'spacer'));
    if (this.canChange(page)) head.append(btn('pill-btn ghost', 'Ask for changes', () => this.openChange()));
    if (plan.project) head.append(btn('pill-btn ghost', 'Go to project', () => this.openProject()));
    if (plan.project && this.hasClips()) head.append(this.editorButton('pill-btn ghost'));
    const bar = this.progress(pages, page, adKeyOf(plan), { done: (p) => this.isDone(p), onPick: (p) => this.go(p), reached: (p) => this.reached(p) });
    const body = page === 'script' ? this.scriptPage() : page === 'plan' ? this.planPage() : this.stepPage(page);
    box.replaceChildren(head, bar, ...[].concat(body));
    box.dataset.page = page;
    if (keep) {
      const b = this.root.querySelector('#plan-brief');
      if (b) { b.value = keep.value; b.focus(); b.setSelectionRange(keep.start, keep.end); }
    }
    this.renderStatus();
  }

  // Ask for changes is there once a page has something to change: the plan once it exists, a step once it is made.
  canChange(page) {
    if (page === 'script') return false;
    if (page === 'plan') return Boolean(this.view.plan.plan);
    return this.isDone(page);
  }

  // ---- Page 1: the script and the questions ----

  scriptPage() {
    const { plan } = this.view;
    const locked = Boolean(plan.plan_at);
    // A swipe's page 1 (PRD swipe-engine-remake §9 item 10): the winning ad first and required, the brand required, and
    // the script and the type optional, because their AI agent rewrites the winner's script and finds its style.
    const swipe = plan.kind === 'swipe';
    const imageAd = adKeyOf(plan) === IMAGE_AD;
    const wrap = el('div', 'plan-two');

    const left = el('div', 'plan-card plan-script');
    left.id = 'plan-script';
    if (swipe) left.append(...this.referencePicker(locked, true));
    const h1 = el('div', swipe ? 'edit-head plan-sub' : 'edit-head');
    h1.append(el('strong', '', swipe ? 'Your own script' : 'Your script'), el('span', 'muted', swipe ? '(optional) PDF, TXT or MD' : 'PDF, TXT or MD'));
    left.append(h1);
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.pdf,.txt,.md,application/pdf,text/plain,text/markdown', hidden: true });
    input.id = 'plan-script-file';
    input.addEventListener('change', () => { const f = input.files[0]; input.value = ''; if (f) this.uploadScript(f); });
    left.append(input);
    if ((plan.has_script || plan.script_pending || this.view.plan.script_requested_at) && !this.pasting) {
      const file = el('div', 'plan-file');
      const ext = plan.script_name ? plan.script_name.split('.').pop().toUpperCase() : 'TXT';
      const info = el('div');
      info.append(el('strong', '', plan.script_name || 'Pasted script'), Object.assign(el('span', '', ''), { id: 'plan-script-state' }));
      file.append(el('div', 'ic', plan.script_name ? ext.slice(0, 4) : '¶'), info, el('span', 'spacer'));
      if (!locked) file.append(btn('link-btn', 'Replace', () => input.click()));
      left.append(file);
      this.scriptState();
    } else if (this.pasting) {
      const area = el('textarea', 'field area');
      area.id = 'plan-paste'; area.rows = 8; area.placeholder = 'Paste your script here';
      const row = el('div', 'edit-actions');
      row.append(btn('pill-btn primary', 'Use this script', () => this.pasteScript(area.value)), btn('pill-btn ghost', 'Cancel', () => { this.pasting = false; this.render(); }));
      left.append(area, row);
    } else {
      const drop = el('div', 'clean-drop plan-drop');
      drop.id = 'plan-script-drop';
      drop.append(el('p', '', swipe ? 'Leave this empty and your AI agent rewrites the winning ad\'s script for your brand' : 'Drop your script here'), btn(swipe ? 'pill-btn ghost' : 'pill-btn primary', 'Upload script', () => input.click()), btn('link-btn', 'Paste text instead', () => { this.pasting = true; this.render(); this.root.querySelector('#plan-paste')?.focus(); }));
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) this.uploadScript(f); });
      left.append(drop);
    }
    // The reference ad sits right under the script, above Describe your ad (the owner, 2026-11-12).
    if (!swipe) left.append(...this.referencePicker(locked));
    // A swipe's angle and who it talks to, both optional (the owner, 2026-11-15); the swipe scriptwriter reads them.
    if (swipe) {
      for (const [key, title, hint, max] of [
        ['angle', 'The angle', 'Why this buyer wants it, for example: a mother who feels guilty her son left the faith. Leave it empty and your AI agent picks one from your brand.', PLAN_LIMITS.angleChars],
        ['avatar', 'Who the ad talks to', 'For example: mothers in their fifties. Leave it empty and your AI agent picks from your brand.', PLAN_LIMITS.avatarChars],
      ]) {
        const h = el('div', 'edit-head plan-sub'); h.append(el('strong', '', title), el('span', 'muted', '(optional)'));
        const box = el('textarea', 'field area');
        box.id = `swipe-${key}`; box.rows = 2; box.maxLength = max; box.value = plan[key] || ''; box.disabled = locked;
        box.addEventListener('change', () => { if (box.value.trim() !== (this.view.plan[key] || '')) this.quietPatch({ [key]: box.value }); });
        left.append(h, box, el('p', 'edit-hint plan-hint', hint));
      }
    }
    const h2 = el('div', 'edit-head plan-sub'); h2.append(el('strong', '', swipe ? 'What to change in the script' : 'Describe your ad'));
    if (swipe) h2.append(el('span', 'muted', '(optional)'));
    const brief = el('textarea', 'field area');
    brief.id = 'plan-brief'; brief.rows = 4; brief.maxLength = PLAN_LIMITS.briefChars; brief.value = plan.brief || ''; brief.disabled = locked;
    brief.addEventListener('input', () => this.goState());
    brief.addEventListener('change', () => this.saveBrief());
    left.append(h2, brief, el('p', 'edit-hint plan-hint', swipe ? 'For example: say it is 30 days, not 60, or end on our free shipping. Your AI agent asks you about anything else in your AI chat.' : 'Your idea, if you have one. For example: she talks to the camera while walking on a treadmill.'));

    const right = el('div', 'plan-card');
    right.append(this.brandPicker(locked, swipe));
    if (swipe && !imageAd && plan.brand) right.append(this.brollQuestion(locked));
    const h3 = el('div', 'edit-head'); h3.append(el('strong', '', 'What kind of ad is it?'));
    if (swipe) h3.append(el('span', 'muted', '(optional)'));
    const grid = el('div', 'style-grid three');
    grid.id = 'plan-styles'; grid.setAttribute('role', 'radiogroup'); grid.setAttribute('aria-label', 'Ad type');
    const type = adTypeOf(plan.ad_type);
    for (const st of EDIT_STYLES) {
      const card = btn('style-card', null, () => {
        if (locked) return;
        for (const c of grid.children) c.setAttribute('aria-checked', String(c === card && st.id !== type));
        this.pickType(st.id === type ? null : st.id);
      });
      card.setAttribute('role', 'radio'); card.setAttribute('aria-checked', String(st.id === type)); card.dataset.style = st.id;
      card.append(el('strong', '', st.title), el('span', '', st.line));
      card.disabled = locked;
      grid.append(card);
    }
    if (imageAd) {
      // An image ad has no video type: it is remade as image ads, one per hook.
      const q = el('div', 'plan-q plan-q-wide'); q.id = 'swipe-image-ad';
      q.append(h3, el('span', 'line', 'An image ad. Your AI agent remakes it as image ads in the same shape, one per hook.'));
      right.append(q);
    } else {
      right.append(h3, grid);
      if (swipe && !type) { const l = el('p', 'edit-hint plan-hint', 'Leave it empty and your AI agent finds it in the winning ad, then checks it with you in your AI chat.'); l.id = 'swipe-type-hint'; right.append(l); }
    }
    if (TALKING_TYPES.includes(type)) {
      right.append(this.question('What should we make?', 'make', [['talking', 'Just the person talking'], ['talking_broll', 'The person talking plus B-roll']], plan.make, locked));
      right.append(this.question('Where are they?', 'places', [['one', 'One place'], ['many', 'Different places']], plan.places, locked, 'Say where in your description.'));
    } else if (type === 'animation') {
      right.append(this.question('Who speaks?', 'speech', [['characters', 'The characters talk'], ['voiceover', 'A narrator reads over it'], ['song', 'A song']], plan.speech, locked));
    }

    const inline = el('div', 'plan-inline');
    // How many hooks
    const hooks = el('div', 'plan-q');
    const hh = el('div', 'edit-head'); hh.append(el('strong', '', swipe ? 'How many hook variations?' : 'How many hooks?'));
    if (swipe) hh.append(el('span', 'muted', 'Required'));
    const stepper = el('div', 'stepper plan-stepper');
    stepper.title = 'How many hooks (1 to 10)';
    const minus = btn('', '−', () => this.patch({ hooks: Math.max(1, (plan.hooks || 1) - 1) }));
    const plus = btn('', '+', () => this.patch({ hooks: Math.min(10, (plan.hooks || 1) + 1) }));
    minus.setAttribute('aria-label', 'Fewer hooks'); plus.setAttribute('aria-label', 'More hooks');
    minus.disabled = locked || (plan.hooks || 1) <= 1; plus.disabled = locked || (plan.hooks || 1) >= 10;
    const count = el('span', '', String(plan.hooks || 1)); count.id = 'plan-hooks';
    stepper.append(minus, count, plus);
    hooks.append(hh, stepper, el('span', 'line', swipe ? 'Each hook is its own opening, and each one becomes its own finished ad.' : 'Each hook is its own opening that leads into the same ad.'));
    inline.append(hooks, this.productPicker(locked), this.characterPicker(locked), this.projectPicker());
    right.append(inline);

    const goRow = el('div', 'edit-go');
    if (locked) {
      goRow.append(btn('pill-btn primary', `Next: ${stepLabel('plan', adKeyOf(plan))}`, () => this.go('plan')), el('span', 'muted', 'Your plan is already made. Ask for changes on the plan instead.'));
      right.append(goRow);
    } else {
      const go = btn('pill-btn primary', swipe ? 'Swipe it' : 'Plan my ad', () => this.planMyAd());
      go.id = 'plan-go';
      goRow.append(go, el('span', 'muted', swipe ? 'Free. Your AI agent studies the winning ad and plans your remake. It asks you anything else in your AI chat.' : 'Free. Your AI agent reads your script and plans every scene.'));
      const missing = el('p', 'edit-hint plan-missing'); missing.id = 'plan-missing';
      right.append(goRow, missing, this.conn(), this.statusBox());
    }
    wrap.append(left, right);
    queueMicrotask(() => this.goState());
    return wrap;
  }

  // One of the type's questions: plain choices with one line under it.
  question(title, key, options, value, locked, line = '') {
    const q = el('div', 'plan-q');
    q.dataset.q = key;
    const h = el('div', 'edit-head'); h.append(el('strong', '', title));
    const seg = el('div', 'segmented');
    seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', title);
    for (const [v, label] of options) {
      const b = btn(v === value ? 'on' : '', label, () => {
        if (locked || v === value) return;
        for (const x of seg.children) x.classList.toggle('on', x === b);
        this.patch({ [key]: v });
      });
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(v === value)); b.dataset.value = v; b.disabled = locked;
      seg.append(b);
    }
    q.append(h, seg);
    if (line) q.append(el('span', 'line', line));
    return q;
  }

  // What brand the plan is for (optional; PRD swipe-engine-brands §9.8). The list loads once per plan, like the projects;
  // Add brand opens the Brands tab, which comes back here with the new brand picked.
  brandPicker(locked, swipe = false) {
    const { plan } = this.view;
    const q = el('div', 'plan-q plan-q-wide');
    // A swipe always needs a brand (north_star principle 5): it remakes the winner for that brand.
    const h = el('div', 'edit-head'); h.append(el('strong', '', 'What brand is this for?'), el('span', 'muted', swipe ? 'Required' : '(optional)'));
    const pick = el('div', 'plan-brand-pick');
    const add = () => document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: `#brands/new/for/${this.planId}` } }));
    const brands = this.brands || (plan.brand ? [plan.brand] : []);
    if (brands.length) {
      const sel = document.createElement('select');
      sel.className = 'field'; sel.id = 'plan-brand'; sel.setAttribute('aria-label', 'Brand');
      const mine = plan.brand?.id || '';
      const option = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; o.selected = value === mine; return o; };
      sel.append(option('', swipe ? 'Pick a brand' : 'No brand'), ...brands.map((b) => option(b.id, b.name)));
      if (mine && !brands.some((b) => b.id === mine)) sel.append(option(mine, plan.brand.name));
      sel.disabled = locked;
      sel.addEventListener('change', () => this.patch({ brand_id: sel.value || null }));
      pick.append(sel);
      if (!locked) pick.append(btn('link-btn', 'Add brand', add));
    } else if (!locked) {
      pick.append(btn('pill-btn ghost', 'Add brand', add));
    }
    q.append(h, pick, el('span', 'line', plan.brand ? "Your AI agent reads everything in this brand before it plans, so it won't ask you again."
      : swipe ? 'A swipe remakes the ad for one of your brands, so your AI agent knows your product, customers and angles.'
        : 'Set up a brand once, with your products, customers and angles, and every plan uses it.'));
    if (!this.brands && !this.loadingBrands) {
      this.loadingBrands = true;
      const id = this.planId;
      api('GET', '/api/brands').then((r) => { if (this.planId !== id) return; this.brands = (r.items || []).map((b) => ({ id: b.id, name: b.name })); if (this.page === 'script' && !this.busy()) this.render(); })
        .catch(() => { this.brands = []; }).finally(() => { this.loadingBrands = false; });
    }
    return q;
  }

  // A swipe's "Use your B-roll from <brand>?" (2026-11-17, the owner: "ask them if they want to use any B-roll that
  // they uploaded into the brand folder (yes or no), and then you pick"). Required while the brand has B-roll; the AI
  // agent picks which clips go where. A brand with none says where to add some.
  brollQuestion(locked) {
    const { plan } = this.view;
    const brand = plan.brand;
    const to = () => document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: `#brands/${brand.id}/for/${this.planId}` } }));
    if (!brand.broll) {
      const q = el('div', 'plan-q plan-q-wide');
      q.id = 'swipe-broll';
      const h = el('div', 'edit-head'); h.append(el('strong', '', 'Your B-roll'), el('span', 'muted', '(optional)'));
      const line = el('span', 'line', `${brand.name} has no B-roll yet. Add your own clips in `);
      line.append(btn('link-btn', 'Brands', to), ' and your AI agent can use them in your swipes.');
      q.append(h, line);
      return q;
    }
    const n = brand.broll;
    const q = this.question(`Use your B-roll from ${brand.name}?`, 'use_brand_broll', [[true, 'Yes'], [false, 'No']], plan.use_brand_broll, locked,
      `${n} clip${n === 1 ? '' : 's'} in ${brand.name}. Say yes and your AI agent picks which ones fit the winning ad, at no cost.`);
    q.id = 'swipe-broll';
    q.classList.add('plan-q-wide');
    q.querySelector('.edit-head').append(el('span', 'muted', 'Required'));
    return q;
  }

  // With a brand picked, its product photos stand in for the plan's own: shown here and changed in Brands. A brand with
  // no photo is said in red and never blocks Plan my ad (the owner, 2026-11-14).
  brandProduct(brand) {
    const q = el('div', 'plan-q');
    q.id = 'plan-product-brand';
    const h = el('div', 'edit-head'); h.append(el('strong', '', 'Product photos'), el('span', 'muted', `from ${brand.name}`));
    const to = () => document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: `#brands/${brand.id}/for/${this.planId}` } }));
    q.append(h);
    if (brand.photos?.length) {
      const shots = el('div', 'plan-brand-shots');
      for (const p of brand.photos.slice(0, 5)) shots.append(Object.assign(document.createElement('img'), { src: p.preview_url, alt: p.name, loading: 'lazy' }));
      const line = el('span', 'line', 'Change them in ');
      line.append(btn('link-btn', 'Brands', to), '.');
      q.append(shots, line);
    } else {
      q.append(el('span', 'line bad', `${brand.name} has no product photo yet. Your AI agent will ask you for one.`), btn('link-btn plan-brand-add', 'Add one in Brands', to));
    }
    return q;
  }

  productPicker(locked) {
    const { product, brand } = this.view.plan;
    if (brand) return this.brandProduct(brand);
    const q = el('div', 'plan-q');
    const h = el('div', 'edit-head'); h.append(el('strong', '', 'Product photo'), el('span', 'muted', '(optional)'));
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: PHOTO_TYPES.join(','), hidden: true });
    input.id = 'plan-product-file';
    input.addEventListener('change', () => { const f = input.files[0]; input.value = ''; if (f) this.uploadProduct(f); });
    const drop = el('div', 'plan-mini-drop');
    drop.id = 'plan-product';
    if (product) {
      const th = el('span', 'plan-thumb');
      if (product.preview_url) th.append(Object.assign(document.createElement('img'), { src: product.preview_url, alt: 'Product photo' }));
      drop.append(th, el('span', '', 'Product photo added'));
      if (!locked) drop.append(btn('link-btn', 'Remove', () => this.removeProduct()));
    } else {
      drop.append(el('span', '', 'Drop a photo or'), btn('link-btn', 'choose one', () => { if (!locked) input.click(); }));
      if (!locked) {
        drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('over'));
        drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) this.uploadProduct(f); });
      }
    }
    q.append(h, input, drop, el('span', 'line', 'We use it for product shots.'));
    return q;
  }

  // The winning ad they're remaking, if they have one (optional): styled like the product photo drop, read only once
  // the plan is made. Their AI agent studies it shot by shot.
  referencePicker(locked, swipe = false) {
    const ad = this.view.plan.reference_ad;
    if (locked && !ad && !swipe) return [];
    const h = el('div', swipe ? 'edit-head' : 'edit-head plan-sub'); h.append(el('strong', '', swipe ? 'The winning ad' : 'Reference ad'), el('span', 'muted', swipe ? 'Required. A video or an image' : '(optional)'));
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: swipe ? '.mp4,.mov,.png,.jpg,.jpeg,.webp,video/mp4,video/quicktime,image/png,image/jpeg,image/webp' : '.mp4,.mov,video/mp4,video/quicktime', hidden: true });
    input.id = 'plan-reference-file';
    input.addEventListener('change', () => { const f = input.files[0]; input.value = ''; if (f) this.uploadReference(f, drop); });
    const drop = el('div', 'plan-mini-drop');
    drop.id = 'plan-reference';
    if (ad) {
      // A swipe shows the winning ad itself, small, so the person sees what is being remade.
      if (swipe) {
        const th = el('span', 'plan-thumb plan-ref-thumb');
        th.append(ad.kind === 'image' ? Object.assign(document.createElement('img'), { src: ad.url, alt: 'The winning ad' })
          : Object.assign(document.createElement('video'), { src: ad.url, muted: true, playsInline: true, preload: 'metadata' }));
        drop.append(th);
      }
      const name = el('span', '', ad.name); name.id = 'plan-reference-name';
      drop.append(name);
      if (!locked) drop.append(btn('link-btn', 'Replace', () => input.click()), btn('link-btn', 'Remove', () => this.removeReference()));
      // Keep this winning ad in a Swipe File (PRD swipe-engine-swipe-files §9 item 6); it changes nothing in the swipe.
      if (swipe) { const save = btn('link-btn', 'Save to Swipe Files', () => this.saveToFilesModal()); save.id = 'swipe-save-to-files'; drop.append(save); }
    } else {
      drop.append(el('span', '', swipe ? 'Drop its video (MP4, MOV) or its image (PNG, JPG, WEBP) or' : 'Drop an MP4 or MOV or'), btn('link-btn', 'choose one', () => input.click()));
    }
    if (!locked) {
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) this.uploadReference(f, drop); });
    }
    if (!swipe) return [h, input, drop, el('p', 'edit-hint plan-hint', "The winning ad you're remaking, if you have one. Your AI agent studies it shot by shot.")];
    // Its Meta Ads Library link: kept with the ad, and Get the ad downloads the ad from it (T-163, through Apify).
    const link = el('input', 'field');
    link.id = 'swipe-source'; link.type = 'url'; link.maxLength = 500; link.disabled = locked;
    link.placeholder = 'https://www.facebook.com/ads/library/?id=…'; link.value = this.view.plan.source_url || '';
    link.addEventListener('change', () => { if (link.value.trim() !== (this.view.plan.source_url || '')) this.quietPatch({ source_url: link.value.trim() }); });
    const lh = el('div', 'edit-head plan-sub'); lh.append(el('strong', '', 'Or paste its Meta Ads Library link'));
    const row = el('div', 'edit-actions');
    row.append(link);
    if (!locked) {
      const get = btn('pill-btn ghost', 'Get the ad', () => this.getFromLink(link.value, drop));
      get.id = 'swipe-get';
      row.append(get);
    }
    return [h, input, drop, el('p', 'edit-hint plan-hint', 'Drop the video or image, or paste its link below and get it from the Meta Ads Library. Your AI agent studies it shot by shot, word for word.'),
      lh, row, el('p', 'edit-hint plan-hint', 'For example https://www.facebook.com/ads/library/?id=1123225530627648. It takes up to a minute.')];
  }

  // Saved characters as face cards with a check when picked. The + says where saved characters come from.
  // Which Dashboard project the plan's pictures and clips go into: a new one named after the plan (the default), or
  // one the person already has, whose clips their AI agent then offers to reuse. It can change until a paid step is done.
  projectPicker() {
    const { plan } = this.view;
    const fixed = ['voice_done_at', 'cast_done_at', 'frames_done_at', 'clips_done_at', 'broll_done_at'].some((c) => plan[c]);
    const q = el('div', 'plan-q plan-q-wide');
    const h = el('div', 'edit-head'); h.append(el('strong', '', 'Project'), el('span', 'muted', '(optional)'));
    const sel = document.createElement('select');
    sel.className = 'field plan-project'; sel.id = 'plan-project'; sel.setAttribute('aria-label', 'Project');
    const mine = plan.project_adopted_at && plan.project ? plan.project.id : '';
    const option = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; o.selected = value === mine; return o; };
    sel.append(option('', 'A new project for this plan'));
    for (const p of this.projects || []) sel.append(option(p.id, p.name));
    // The plan's own project is not in the list yet when the list has not loaded: show it by name so the pick reads right.
    if (mine && !(this.projects || []).some((p) => p.id === mine)) sel.append(option(mine, plan.project.name));
    sel.disabled = fixed;
    sel.addEventListener('change', () => this.patch({ project_id: sel.value || null }));
    q.append(h, sel, el('span', 'line', 'Pick a project you already have, and your AI agent asks which of its clips to reuse.'));
    if (!this.projects && !this.loadingProjects) {
      this.loadingProjects = true;
      api('GET', '/api/projects').then((r) => { this.projects = (r.items || []).map((p) => ({ id: p.id, name: p.name })); if (this.page === 'script' && !this.busy()) this.render(); })
        .catch(() => { this.projects = []; }).finally(() => { this.loadingProjects = false; });
    }
    return q;
  }

  characterPicker(locked) {
    const { characters } = this.view;
    const picked = new Set(this.view.plan.character_ids || []);
    const q = el('div', 'plan-q');
    const h = el('div', 'edit-head'); h.append(el('strong', '', 'Use saved characters'), el('span', 'muted', '(optional)'));
    const faces = el('div', 'plan-faces small');
    faces.id = 'plan-pick-characters';
    for (const c of characters) {
      const on = picked.has(c.id);
      const f = this.face(c, ` pick${on ? ' on' : ''}`);
      f.setAttribute('role', 'checkbox'); f.setAttribute('aria-checked', String(on)); f.tabIndex = locked ? -1 : 0;
      const flip = () => {
        if (locked) return;
        const next = new Set(picked);
        if (on) next.delete(c.id); else next.add(c.id);
        this.patch({ character_ids: [...next] });
      };
      f.addEventListener('click', flip);
      f.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
      faces.append(f);
    }
    const add = el('div', 'plan-face');
    const plus = btn('add', '+', () => toast('Save a character from the Characters page of any plan, and it shows up here.'));
    plus.setAttribute('aria-label', 'How to save a character');
    add.append(plus);
    faces.append(add);
    q.append(h, faces);
    return q;
  }

  // Plan my ad waits for a script and an ad type or a description, and names what is missing.
  goState() {
    const go = this.root.querySelector('#plan-go');
    if (!go || !this.view) return;
    const { plan, request } = this.view;
    const brief = this.root.querySelector('#plan-brief')?.value.trim() || '';
    const missing = plan.kind === 'swipe'
      ? (!plan.brand ? 'Pick the brand this swipe is for.' : !plan.reference_ad ? 'Add the winning ad: its video or its image.' : plan.script_pending ? 'Your script is still being read.'
        : plan.brand.broll && adKeyOf(plan) !== IMAGE_AD && plan.use_brand_broll == null ? `Say whether to use your B-roll from ${plan.brand.name}.` : '')
      : !plan.has_script ? (plan.script_pending ? 'Your script is still being read.' : 'Add your script first.')
        : !adTypeOf(plan.ad_type) && !brief ? 'Pick an ad type or describe your ad.' : '';
    go.disabled = Boolean(missing);
    go.textContent = request?.step === 'plan' ? 'Update request' : plan.kind === 'swipe' ? 'Swipe it' : 'Plan my ad';
    const m = this.root.querySelector('#plan-missing');
    if (m) { m.textContent = missing; m.hidden = !missing; }
  }

  scriptState() {
    const s = this.root.querySelector('#plan-script-state');
    if (!s || !this.view) return;
    const p = this.view.plan;
    if (p.has_script) s.textContent = 'Read. Ready to plan.';
    else if (p.script_requested_at && Date.now() - Date.parse(p.script_requested_at) > PDF_WAIT_MS) s.textContent = "We couldn't read that PDF. Paste the script or upload a TXT file.";
    else s.textContent = 'Reading your PDF…';
    s.classList.toggle('bad', !p.has_script && Boolean(p.script_requested_at) && Date.now() - Date.parse(p.script_requested_at) > PDF_WAIT_MS);
  }

  async patch(body) {
    try { this.apply(await api('PATCH', `/api/plans/${this.planId}`, body), true); } catch (e) { toast(e.message); }
  }

  // A text box saved when the person leaves it: the page is not drawn again, so the box they moved to keeps its focus.
  // A refused value is said and the page drawn again from the server.
  async quietPatch(body) {
    try { const v = await api('PATCH', `/api/plans/${this.planId}`, body); this.view = v; this.sig = sigOf(v); } catch (e) { toast(e.message); await this.refresh(true); }
  }

  // A new ad type starts on its questions' first choices, so the page always shows what the AI will be told.
  pickType(id) {
    const body = { ad_type: id };
    if (TALKING_TYPES.includes(id)) Object.assign(body, { make: 'talking', places: 'one' });
    if (id === 'animation') body.speech = 'characters';
    return this.patch(body);
  }

  async saveBrief() {
    const b = this.root.querySelector('#plan-brief');
    if (!b || b.value.trim() === (this.view.plan.brief || '')) return;
    await this.patch({ brief: b.value });
  }

  async planMyAd() {
    await this.saveBrief();
    try {
      await api('POST', `/api/plans/${this.planId}/requests`, { step: 'plan' });
      toast(SENT_TOAST);
      this.page = 'plan';
      await this.refresh(true);
    } catch (e) { toast(e.message); }
  }

  async uploadScript(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    const type = SCRIPT_TYPES[ext] || (Object.values(SCRIPT_TYPES).includes(file.type) ? file.type : '');
    if (!type) { toast('Upload your script as a PDF, TXT or MD file, or paste it'); return; }
    if (file.size > SCRIPT_MAX) { toast('Scripts can be up to 25 MB'); return; }
    try {
      this.pasting = false;
      this.apply(await this.xhr('POST', `/api/plans/${this.planId}/script`, file, { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, () => {}), true);
    } catch (e) { toast(e.message); }
  }

  async pasteScript(text) {
    if (!text.trim()) { toast('Paste your script first'); return; }
    try {
      const v = await api('POST', `/api/plans/${this.planId}/script`, { text });
      this.pasting = false;
      this.apply(v, true);
    } catch (e) { toast(e.message); }
  }

  async uploadProduct(file) {
    if (!PHOTO_TYPES.includes(file.type)) { toast('Use PNG, JPG or WEBP images'); return; }
    if (file.size > PHOTO_MAX) { toast('Product photos can be up to 20 MB'); return; }
    try { this.apply(await api('POST', `/api/plans/${this.planId}/product`, file, { contentType: file.type, headers: { 'X-File-Name': encodeURIComponent(file.name) } }), true); } catch (e) { toast(e.message); }
  }

  async removeProduct() {
    try { this.apply(await api('DELETE', `/api/plans/${this.planId}/product`), true); } catch (e) { toast(e.message); }
  }

  // Up to 95 MB in one request, over that in 50 MB parts (the voiceover's scheme), with a progress line in the drop.
  async uploadReference(file, drop) {
    const ext = file.name.split('.').pop().toLowerCase();
    const swipe = this.view.plan.kind === 'swipe';
    const image = swipe ? REFERENCE_IMAGE_TYPES[ext] || (Object.values(REFERENCE_IMAGE_TYPES).includes(file.type) ? file.type : '') : '';
    if (image) {
      if (file.size > REFERENCE_IMAGE_MAX) { toast('Images can be up to 30 MB'); return; }
      drop.replaceChildren(el('span', '', `Uploading ${file.name}`));
      try { this.apply(await this.xhr('POST', `/api/plans/${this.planId}/reference`, file, { 'Content-Type': image, 'X-File-Name': encodeURIComponent(file.name) }, () => {}), true); } catch (e) { toast(e.message); this.render(); }
      return;
    }
    const type = REFERENCE_TYPES[ext] || (Object.values(REFERENCE_TYPES).includes(file.type) ? file.type : '');
    if (!type) { toast(swipe ? 'Upload the ad as an MP4 or MOV video, or a PNG, JPG or WEBP image' : 'Upload your reference ad as an MP4 or MOV file'); return; }
    if (file.size > LIMITS.uploadBytes) { toast(`Files can be up to ${LIMITS.uploadCapText}`); return; }
    drop.replaceChildren(el('span', '', `Uploading ${file.name}`));
    const bar = el('i');
    const line = el('span', 'progress-line'); line.append(bar);
    drop.append(line);
    const progress = (p) => { bar.style.width = `${Math.round(p * 100)}%`; };
    try {
      const v = file.size > LIMITS.singleUploadBytes
        ? await this.sendParts(`/api/plans/${this.planId}/reference/uploads`, { name: file.name, type, size: file.size }, file, progress)
        : await this.xhr('POST', `/api/plans/${this.planId}/reference`, file, { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, progress);
      this.apply(v, true);
    } catch (e) { toast(e.message); this.render(); }
  }

  // The winning ad from its Ads Library link: the server gets it from Meta through Apify and keeps it like an upload.
  async getFromLink(url, drop) {
    const value = String(url || '').trim();
    if (!value) { toast('Paste the ad\'s link from the Meta Ads Library first'); return; }
    drop.replaceChildren(el('span', '', 'Getting the ad from the Meta Ads Library. This takes up to a minute.'));
    const go = this.root.querySelector('#swipe-get'); if (go) go.disabled = true;
    try { this.apply(await api('POST', `/api/plans/${this.planId}/reference/link`, { url: value }), true); toast('Got the ad'); } catch (e) { toast(e.message); this.render(); }
  }

  async removeReference() {
    try { this.apply(await api('DELETE', `/api/plans/${this.planId}/reference`), true); } catch (e) { toast(e.message); }
  }

  // ---- Page 2: the plan their AI wrote ----

  planPage() {
    const { plan: row } = this.view;
    const p = row.plan;
    if (!p) {
      const wait = el('div', 'plan-card plan-empty-plan');
      wait.append(el('p', 'plan-lead', 'Your AI agent writes your plan here: the voice, the characters, every start frame and every shot.'), this.statusBox(), this.conn());
      return [wait];
    }
    const out = [];
    const ready = el('div', 'plan-done-bar');
    const next = this.view.steps[this.view.steps.indexOf('plan') + 1];
    // Auto mode (D-83): a run in flight says where it is; with the switch on and steps left, the one yes is offered
    // below and Next steps aside for it. With the switch off and no run, this bar is the one it always was.
    const run = this.runOf(this.view.request);
    // An older drama plan (a start frame for each shot) makes nothing more until it is rewritten as scenes.
    const old = oldDrama(row) && this.view.stage !== 'done';
    const left = this.auto && !this.view.request && !old ? autoSteps(row) : [];
    if (run) {
      ready.id = 'auto-run';
      ready.append(el('span', 'ok', 'Auto mode is making your ad'), el('span', 'muted', this.runLine(run)), el('span', 'spacer'));
      const now = this.view.request.step;
      ready.append(btn('pill-btn ghost', `See ${stepLabel(now, adKeyOf(row), { short: true })}`, () => this.go(now)));
    } else {
      ready.append(el('span', 'ok', 'Your plan is ready'), el('span', 'muted', left.length ? 'Check it, then say yes once to make the whole ad.' : 'Check it, then say yes to each step.'), el('span', 'spacer'));
      if (next) ready.append(btn(left.length ? 'pill-btn ghost' : 'pill-btn primary', `Next: ${stepLabel(next, adKeyOf(row))}`, () => this.go(next)));
    }
    out.push(ready, this.statusBox());
    if (old) { const note = el('div', 'plan-card'); note.id = 'old-drama-note'; note.append(el('p', 'plan-text', OLD_DRAMA_NOTE)); out.push(note); }
    if (left.length) out.push(...this.autoBox(left));
    out.push(...this.autoNotes());
    const summary = el('div', 'plan-card plan-summary');
    summary.append(el('p', 'plan-label', 'Summary'), el('p', 'plan-lead', p.summary));
    if (row.reference_ad) { const r = el('p', 'plan-text muted', `${row.kind === 'swipe' ? 'Winning ad' : 'Reference ad'}: ${row.reference_ad.name}`); r.id = 'plan-reference-summary'; summary.append(r); }
    out.push(summary);
    // A swipe's script: the one their AI agent rewrote from the winning ad (or their own), which their yes to the next
    // step approves with the plan.
    if (row.kind === 'swipe' && row.script_text) {
      const g = this.group('Script');
      const d = el('details', 'plan-words'); d.open = true; d.id = 'swipe-script';
      d.append(el('summary', '', row.script_name || 'The script'), el('p', 'plan-script-text', row.script_text));
      g.append(d);
      out.push(g);
    }
    const v = p.voice || {};
    const voice = this.group('Voice');
    voice.append(el('p', 'plan-text', v.kind === 'voiceover' ? 'One voice reads over the pictures.' : v.kind === 'song' ? 'A song tells the story, and the characters act out the lines.' : 'People speak in their own clips.'));
    if (v.style) voice.append(el('p', 'plan-text muted', v.style));
    if (v.parts?.length) {
      const d = el('details', 'plan-words');
      d.append(el('summary', '', v.kind === 'song' ? 'The lyrics' : 'The words'));
      for (const part of v.parts) { const r = el('div', 'plan-word'); r.append(el('span', 'key', part.key), el('p', '', part.text)); d.append(r); }
      voice.append(d);
    }
    out.push(voice);
    if (p.characters?.length) out.push(this.itemsGroup('Characters', p.characters.map((c) => this.item(`${c.key} ${c.name}`, c.about, c.saved_ref_id ? ['Saved'] : []))));
    if (p.sets?.length) out.push(this.itemsGroup('Sets', p.sets.map((s) => this.item(s.key, s.about))));
    // A drama made scene by scene has no start frames, and each of its rows is a scene.
    if (p.frames?.length) out.push(this.itemsGroup(adKeyOf(row) === IMAGE_AD ? 'Image ads' : 'Start frames', p.frames.map((f) => this.frameItem(f, p))));
    if (p.shots?.length) out.push(scenePlan(row) ? this.sceneGroup('Scenes', p.shots) : this.tableGroup('Shots', p.shots, true));
    if (p.broll?.length) out.push(this.tableGroup('B-roll', p.broll, false));
    return out;
  }

  group(title) { const g = el('div', 'plan-group'); g.append(el('p', 'plan-label', title)); return g; }
  itemsGroup(title, items) { const g = this.group(title); const list = el('div', 'plan-items'); list.append(...items); g.append(list); return g; }

  item(key, text, tags = [], uses = '') {
    const it = el('div', 'plan-item');
    it.append(el('span', 'key', key), el('p', '', text));
    if (tags.length) { const t = el('div', 'plan-tags'); t.append(...tags.map((x) => el('span', 'plan-tag', x))); it.append(t); }
    if (uses) it.append(el('span', 'uses', uses));
    return it;
  }

  frameItem(f, p) {
    const users = [...(p.shots || []), ...(p.broll || [])].filter((r) => r.frame === f.key).map((r) => r.key);
    const tags = [f.talking ? 'Talking' : null, f.product_text ? 'Product with text' : null].filter(Boolean);
    return this.item(f.key, f.about, tags, users.length ? `Used by ${users.join(', ')}` : '');
  }

  // A drama's scenes: what happens, the numbered shots with their lines (kept on their own lines), who is in it and
  // where, and how long it runs.
  sceneGroup(title, rows) {
    const g = this.group(title);
    const wrap = el('div', 'plan-table-wrap');
    const t = el('table', 'plan-shots plan-scenes');
    const head = el('tr');
    for (const h of ['Key', 'What happens', 'Shots and lines', 'Cast and set', 'Seconds']) head.append(el('th', h === 'Seconds' ? 'num' : '', h));
    const thead = el('thead'); thead.append(head);
    const tbody = el('tbody');
    for (const r of rows) {
      const tr = el('tr');
      const shots = el('td', 'scene-shots', String(r.line || '').replace(/\s+(?=(?:Shot\s+\d{1,2}[,.:]|\d{1,2}[.)]\s))/g, '\n'));
      tr.append(el('td', 'key', r.key), el('td', '', r.see), shots, el('td', 'key', [...(r.who || []), r.set, r.product ? 'product' : ''].filter(Boolean).join(', ')), el('td', 'num', String(r.seconds)));
      tbody.append(tr);
    }
    t.append(thead, tbody);
    wrap.append(t);
    g.append(wrap);
    return g;
  }

  tableGroup(title, rows, shots) {
    const g = this.group(title);
    const wrap = el('div', 'plan-table-wrap');
    const t = el('table', 'plan-shots');
    const head = el('tr');
    for (const h of ['Key', 'Line', 'What we see', 'Frame', 'Seconds']) head.append(el('th', h === 'Seconds' ? 'num' : '', h));
    const thead = el('thead'); thead.append(head);
    const tbody = el('tbody');
    for (const r of rows) {
      const tr = el('tr');
      tr.append(el('td', 'key', r.key), el('td', '', r.line || ''), el('td', '', r.see), el('td', 'key', r.frame), el('td', 'num', String(r.seconds)));
      if (shots && r.talks) tr.title = 'Someone talks in this shot';
      tbody.append(tr);
    }
    t.append(thead, tbody);
    wrap.append(t);
    g.append(wrap);
    return g;
  }

  // ---- Auto mode (D-83): one total and one yes for every step still to make ----

  // The run a request belongs to: the paid steps the Worker opens by itself after the one yes.
  runOf(request) { return request?.auto?.run === 'make' ? request.auto : null; }

  runLine(run) {
    const step = stepLabel(this.view.request.step, adKeyOf(this.view.plan));
    if (!this.auto) return `Auto mode is off now, so the run stops after ${step}.`;
    return `Step ${run.step_n} of ${run.steps.length}: ${step}. Each step starts by itself, so you can leave this page.`;
  }

  // What each step makes, its model picks (the controls of its own page) and one total for all of them, with the one
  // yes. The models are asked here because no later page stops to ask. A plan with a voiceover needs its voice first.
  autoBox(steps) {
    const row = this.view.plan;
    const box = el('div', 'plan-make');
    box.id = 'auto-box';
    const left = el('div');
    left.append(el('div', 'count', 'Make the whole ad'));
    const estimates = {}; const models = {};
    let blocked = '';
    for (const step of steps) {
      const total = stepItems(row, step).length;
      const todo = step === 'voice' ? total : this.toDo(step).length;
      left.append(el('div', 'tip', `${stepLabel(step, adKeyOf(row))}: ${todo < total ? `${total - todo} of ${total} made` : this.countLine(step)}`));
      const settings = el('div', 'settings');
      if (step === 'voice') {
        const song = row.plan.voice?.kind === 'song';
        if (song) settings.append(...this.songControls());
        else if (this.account.eleven !== false) {
          // The voice is already picked: the one the plan names, or the first of the person's own voices once they
          // load (loadVoices). They can change it here, and the yes is held back only while there is none at all.
          settings.append(...this.voiceControls());
          if (!this.stepModels('voice').voice_id) blocked = this.voices?.loading ? 'Loading your voices.' : 'Pick the voice first.';
        } else {
          blocked = 'This plan has a voiceover.';
          const need = el('div', 'tip');
          need.append('Add your ElevenLabs key or upload your own voiceover first. ', btn('link-btn', 'Go to Voice', () => this.go('voice')));
          left.append(need);
        }
      } else if (step === 'cast' || step === 'frames') settings.append(...this.imageControls(step));
      else if (step === 'clips' || !steps.includes('clips')) settings.append(...this.videoControls(step));
      // One video model for the whole plan: the B-roll clips follow the clips' pick.
      else this.models.broll = { ...this.stepModels('clips') };
      if (settings.childNodes.length) left.append(settings);
      // Once in the box, under the first image step whose GPT model runs without an OpenAI key.
      if ((step === 'cast' || step === 'frames') && !left.querySelector('.fidelity-note') && needsFidelityNote(routeModel(this.stepModels(step).model, this.hasOpenAI))) left.append(this.fidelityNote('tip fidelity-note'));
      models[step] = this.modelsFor(step);
      estimates[step] = this.estimate(step);
    }
    const frames = row.plan.frames || [];
    if (steps.includes('frames') && frames.some((f) => f.product_text) && MODELS[routeModel(this.stepModels('frames').model, this.hasOpenAI)].fidelity) left.append(el('div', 'tip', 'Frames with product text use High.'));
    if (steps.includes('clips') || steps.includes('broll')) left.append(el('div', 'tip', 'We use the same video model for the whole plan.'));
    if (steps.includes('clips') && scenePlan(row)) {
      left.append(el('div', 'tip', SCENE_TIP));
      if (draftsFirst(row, models.clips?.settings)) left.append(el('div', 'tip', DRAFT_TIP.replace('After your go-ahead in chat, that', 'Your AI agent checks each draft, and that')));
    }

    const total = autoTotal(estimates, models);
    const go = el('div', 'go');
    const est = el('div', 'est', `About $${total.usd.toFixed(2)}`);
    est.id = 'auto-total';
    const bills = [
      total.credits ? `${n0(total.credits)} KIE credits` : '',
      total.openai_usd ? `$${total.openai_usd.toFixed(2)} on your OpenAI account` : '',
      total.elevenlabs_chars ? `${n0(total.elevenlabs_chars)} ElevenLabs credits` : '',
    ].filter(Boolean);
    est.append(el('small', '', bills.join(' · ') || 'Everything is already made'));
    // The total prices each missing piece once, and the yes also covers one redo of what fails its check (D-88).
    const redo = el('small', '', AUTO_REDO_NOTE);
    redo.id = 'auto-redo';
    if (bills.length) est.append(redo);
    // A balance the app already knows is empty would stop the run on its first step with nobody there, so it holds
    // the yes back like a missing key and says what to do (app.js refreshBalance; a balance it cannot know says nothing).
    if (!blocked && total.openai_usd && this.account.openai_empty) blocked = 'Your OpenAI balance in Create Studio is empty, so the GPT image steps would stop. Top up at platform.openai.com and update the balance on your account card, or pick another image model.';
    if (!blocked && total.credits && this.account.kie_empty) blocked = 'Your KIE balance is empty, so this run would stop on its first step. Top up at kie.ai, then say yes.';
    const yes = btn('pill-btn primary', 'Yes, make my whole ad', () => this.yesAll(steps));
    yes.id = 'auto-yes';
    yes.disabled = Boolean(blocked);
    go.append(est, yes, el('div', 'yes-line', blocked || 'One yes for every step. Your AI agent makes them in order, redoes once what fails its check, and edits the ad. Nothing is made before your yes.'));
    box.append(left, go);
    // The same line as beside every yes: their AI does it, and what to type if it does not start (D-86).
    const foot = el('div', 'plan-foot'); foot.append(this.conn());
    return [box, foot];
  }

  async yesAll(steps) {
    const b = this.root.querySelector('#auto-yes');
    if (b) b.disabled = true;
    try {
      // The B-roll clips run on the clips' video model, so it is sent once.
      const models = Object.fromEntries(steps.filter((s) => !(s === 'broll' && steps.includes('clips'))).map((s) => [s, this.modelsFor(s)]));
      await api('POST', `/api/plans/${this.planId}/auto`, { models });
      toast(SENT_TOAST);
      await this.refresh(true);
    } catch (e) { toast(e.message); if (b) b.disabled = false; }
  }

  // What a run left for the person: why it stopped, and the labels still wrong after their one redo.
  autoNotes() {
    const run = this.runOf(this.view.request) || this.runOf(this.view.last_request);
    if (!run) return [];
    const out = [];
    if (run.problem) {
      const card = el('div', 'plan-card');
      card.id = 'auto-problem';
      card.append(el('p', 'plan-label', 'Auto mode stopped'), el('p', 'plan-text', run.problem));
      out.push(card);
    }
    if (run.left?.length) {
      const g = this.group('Left as they are');
      g.id = 'auto-left';
      g.append(el('p', 'plan-text muted', 'These still failed the check after one redo. Regenerate one in your project if you want it fixed.'));
      const list = el('div', 'plan-items');
      list.append(...run.left.map((x) => this.item(x.key, x.why)));
      g.append(list);
      out.push(g);
    }
    return out;
  }

  // ---- The paid pages ----

  stepPage(step) {
    if (this.isDone(step)) return this.afterPage(step);
    if (step === 'voice') return this.voicePage();
    return this.beforePage(step);
  }

  // What a step makes, in words: "3 character sheets and 2 scenes", "12 clips, 58 seconds in all".
  countLine(step) {
    const p = this.view.plan.plan || {};
    const rows = (a) => (Array.isArray(a) ? a : []);
    if (step === 'cast') {
      const c = rows(p.characters).filter((x) => !x.saved_ref_id).length; const s = rows(p.sets).length;
      return [c ? plural(c, 'character sheet') : '', s ? plural(s, 'set') : ''].filter(Boolean).join(' and ');
    }
    if (step === 'frames') return plural(rows(p.frames).length, 'start frame');
    if (step === 'clips' && adTypeOf(this.view.plan.ad_type) !== 'voiceover-broll') {
      const list = rows(p.shots);
      return `${plural(list.length, scenePlan(this.view.plan) ? 'scene' : 'clip')}, ${n0(list.reduce((t, r) => t + (Number(r.seconds) || 0), 0))} seconds in all`;
    }
    if (step === 'clips' || step === 'broll') return plural(rows(p.broll).length, 'B-roll clip');
    if (step === 'voice') return p.voice?.kind === 'song' ? plural(rows(p.voice.parts).length, 'song') : plural(rows(p.voice?.parts).length, 'voiceover part');
    return '';
  }

  yesLabel(step) {
    const p = this.view.plan.plan || {};
    const total = stepItems(this.view.plan, step).length;
    // After a dismissed request some labels already have a tile: the yes makes only the rest.
    const left = this.toDo(step).length;
    if (step !== 'voice' && left < total) return !left ? 'Finish this step' : left === 1 ? 'Make the last one' : `Make the other ${left}`;
    const all = (what) => (total === 1 ? `Make 1 ${what.one}` : `Make all ${total} ${what.many}`);
    if (step === 'cast') {
      const sets = (p.sets || []).length; const chars = total - sets;
      if (!chars) return all({ one: 'set', many: 'sets' });
      return sets ? `Make all ${total} character sheets and sets` : all({ one: 'character sheet', many: 'character sheets' });
    }
    if (step === 'frames') return all({ one: 'start frame', many: 'start frames' });
    if (step === 'broll' || adTypeOf(this.view.plan.ad_type) === 'voiceover-broll') return all({ one: 'B-roll clip', many: 'B-roll clips' });
    if (scenePlan(this.view.plan)) return all({ one: 'scene', many: 'scenes' });
    return all({ one: 'clip', many: 'clips' });
  }

  // The models this page will send, starting from the plan's defaults: GPT Image 2 Medium for pictures, the plan's one
  // video model for clips (VIDEO_DEFAULT until the first video page sets it).
  stepModels(step) {
    if (this.models[step]) return this.models[step];
    const row = this.view.plan;
    let m;
    if (step === 'cast' || step === 'frames') {
      const d = IMAGE_DEFAULT(step, true);
      m = { model: d.model_key, resolution: d.settings.resolution, quality: d.settings.quality, ratio: d.settings.aspect_ratio };
    } else if (step === 'clips' || step === 'broll') {
      const d = row.video_model?.model_key ? row.video_model : VIDEO_DEFAULT(row);
      m = { model: d.model_key, resolution: d.settings?.resolution || MODELS[d.model_key].defaults.resolution, ratio: '9:16' };
    } else if (step === 'voice') {
      m = row.plan?.voice?.kind === 'song'
        ? { model: SONG_DEFAULT.model_key, style: row.plan.voice.style || '', vocal: 'any' }
        // The voice the plan itself names, when it names one (an Auto mode plan does, D-84).
        : { model: VOICE_DEFAULT.model_key, voice_id: row.plan?.voice?.voice_id || null, voice_name: row.plan?.voice?.voice_name || '', speed: VOICE_DEFAULT.speed };
    }
    this.models[step] = m;
    return m;
  }

  // The request body's models, in the shape checkModels takes.
  modelsFor(step) {
    const s = this.stepModels(step);
    if (step === 'voice') {
      return this.view.plan.plan?.voice?.kind === 'song'
        ? { model_key: s.model, style: s.style, vocal: s.vocal }
        : { model_key: s.model, voice_id: s.voice_id, voice_name: s.voice_name, speed: s.speed };
    }
    const key = routeModel(s.model, this.hasOpenAI);
    const settings = { aspect_ratio: s.ratio, resolution: s.resolution };
    if ((step === 'cast' || step === 'frames') && MODELS[key].fidelity) settings.quality = s.quality || 'medium';
    return { model_key: key, settings };
  }

  // A paid step's estimate covers only the labels with no finished tile yet (all of them until something is made).
  estimate(step) { return stepEstimate(this.view.plan, step, this.modelsFor(step), step === 'voice' ? null : this.toDo(step)); }

  beforePage(step) {
    const out = [this.statusBox()];
    const make = el('div', 'plan-make');
    make.id = 'plan-make';
    make.dataset.step = step;
    const left = el('div');
    const total = stepItems(this.view.plan, step).length;
    const todo = this.toDo(step);
    left.append(el('div', 'count', todo.length < total ? `${total - todo.length} of ${total} made` : this.countLine(step)));
    const settings = el('div', 'settings');
    const tips = [];
    if (step === 'cast' || step === 'frames') {
      settings.append(...this.imageControls(step));
      const frames = this.view.plan.plan?.frames || [];
      if (step === 'frames' && frames.some((f) => f.talking)) tips.push('High recommended for frames with a person talking.');
      if (step === 'frames' && frames.some((f) => f.product_text) && MODELS[routeModel(this.stepModels(step).model, this.hasOpenAI)].fidelity) tips.push('Frames with product text use High.');
    } else {
      settings.append(...this.videoControls(step));
      tips.push('We use the same video model for the whole plan.');
      if (scenePlan(this.view.plan)) tips.push(SCENE_TIP, ...(draftsFirst(this.view.plan, this.modelsFor(step).settings) ? [DRAFT_TIP] : []));
    }
    left.append(settings, ...tips.map((t) => el('div', 'tip', t)));
    if ((step === 'cast' || step === 'frames') && needsFidelityNote(routeModel(this.stepModels(step).model, this.hasOpenAI))) left.append(this.fidelityNote('tip fidelity-note'));
    // Where the video model is picked is where a person with Higgsfield credits looks for them (2026-11-13).
    if ((step === 'clips' || step === 'broll') && this.account.claude_connected != null) {
      const higgs = el('div', 'tip');
      higgs.append('Have Higgsfield credits? Your AI agent can make these clips there. ', btn('link-btn', 'Show me how', () => document.dispatchEvent(new CustomEvent('cs:open-settings', { detail: { section: 'higgsfield' } }))));
      left.append(higgs);
    }
    make.append(left, this.goBox(step));
    out.push(make);
    // Tiles already made stay on the page, open request or not; the list below them is what the yes still makes.
    const tiles = this.stepTiles(step);
    if (tiles.length) out.push(this.tilesGroups(step, true));
    if (this.view.request?.step !== step && (!tiles.length || todo.length)) out.push(this.toMake(step, tiles.length ? todo : null));
    const foot = el('div', 'plan-foot'); foot.append(this.conn());
    out.push(foot);
    return out;
  }

  // The estimate and the one yes. While the request is open the yes steps aside for the status box.
  goBox(step, { yes = this.yesLabel(step), line = null } = {}) {
    const go = el('div', 'go');
    const est = this.estimate(step);
    const total = stepItems(this.view.plan, step).length;
    const left = step === 'voice' ? total : this.toDo(step).length;
    const e = el('div', 'est');
    e.id = 'plan-estimate';
    if (est.elevenlabs_chars != null) {
      e.textContent = `About ${n0(est.elevenlabs_chars)} ElevenLabs credits`;
    } else {
      const openai = MODELS[this.modelsFor(step).model_key]?.provider === 'openai';
      e.textContent = openai ? `About $${creditsToUsd(est.credits).toFixed(2)}` : `About ${n0(est.credits)} credits`;
      e.append(el('small', '', openai ? 'on your OpenAI account' : 'from your KIE balance'));
    }
    // Everything made: nothing left to pay for, so no estimate.
    if (left) go.append(e);
    if (this.view.request?.step === step) return go;
    const b = btn('pill-btn primary', yes, () => this.yes(step));
    b.id = 'plan-yes';
    const ready = step !== 'voice' || this.view.plan.plan?.voice?.kind === 'song' || this.stepModels('voice').voice_id;
    b.disabled = !ready;
    go.append(b);
    if (step === 'broll') go.append(btn('link-btn', 'Skip B-roll', () => this.skipBroll()));
    const partLine = !left ? 'Everything here is made. Your AI agent checks it and finishes this step.' : left < total ? 'This makes only the ones not made yet.' : null;
    go.append(el('div', 'yes-line', line || partLine || 'This generates everything on this page.'));
    return go;
  }

  // The list of what a page will make, before the yes. `only` (labels) leaves out what already has a tile.
  toMake(step, only = null) {
    const p = this.view.plan.plan || {};
    const keep = only ? new Set(only.map((k) => k.toLowerCase())) : null;
    const wanted = (r) => !keep || keep.has(String(r.key).toLowerCase());
    const g = this.group('What will be made');
    if (step === 'cast') {
      const items = [...(p.characters || []).filter((c) => !c.saved_ref_id && wanted(c)).map((c) => this.item(`${c.key} ${c.name}`, c.about)), ...(p.sets || []).filter(wanted).map((s) => this.item(s.key, s.about))];
      const list = el('div', 'plan-items'); list.append(...items); g.append(list);
    } else if (step === 'frames') {
      const list = el('div', 'plan-items'); list.append(...(p.frames || []).filter(wanted).map((f) => this.frameItem(f, p))); g.append(list);
    } else {
      const rows = step === 'broll' || adTypeOf(this.view.plan.ad_type) === 'voiceover-broll' ? p.broll || [] : p.shots || [];
      if (step === 'clips' && scenePlan(this.view.plan)) return this.sceneGroup('What will be made', rows.filter(wanted));
      return this.tableGroup('What will be made', rows.filter(wanted), step === 'clips');
    }
    return g;
  }

  imageControls(step) {
    const s = this.stepModels(step);
    const key = routeModel(s.model, this.hasOpenAI);
    const m = MODELS[key];
    const redraw = () => this.redrawMake(step);
    const out = [this.menuControl('Model', m.label, IMAGE_MODEL_KEYS.map((k) => {
      const r = MODELS[routeModel(k, this.hasOpenAI)];
      return { value: k, label: r.label, hint: r.provider === 'openai' ? 'OpenAI · fidelity' : `from ${Math.min(...Object.values(r.price))} credits` };
    }), s.model, (v) => {
      s.model = v;
      const nm = MODELS[routeModel(v, this.hasOpenAI)];
      if (!nm.resolutions.includes(s.resolution)) s.resolution = nm.resolutions.includes('2K') ? '2K' : nm.defaults.resolution;
      if (!allowedRatios(routeModel(v, this.hasOpenAI), s.resolution).includes(s.ratio)) s.resolution = nm.defaults.resolution;
      redraw();
    })];
    if (m.twinOf) out.push(this.fidelityLocked());
    if (m.fidelity) {
      const fid = FIDELITY.find((f) => f.id === (s.quality || 'medium'));
      out.push(this.menuControl('Fidelity', fid.label, FIDELITY.map((f) => ({ value: f.id, label: f.label, hint: f.hint })), s.quality, (v) => { s.quality = v; redraw(); }));
    }
    out.push(this.menuControl('Size', `${s.resolution} · ${s.ratio}`, m.resolutions.filter((r) => allowedRatios(key, r).includes(s.ratio)).map((r) => ({ value: r, label: `${r} · ${s.ratio}` })), s.resolution, (v) => { s.resolution = v; redraw(); }));
    return out;
  }

  videoControls(step) {
    const s = this.stepModels(step);
    // A drama's scenes are made from reference images, which one model takes, so it is the only one offered.
    const scenes = scenePlan(this.view.plan);
    if (scenes && s.model !== SCENE_MODEL) { s.model = SCENE_MODEL; if (!MODELS[SCENE_MODEL].resolutions.includes(s.resolution)) s.resolution = MODELS[SCENE_MODEL].defaults.resolution; }
    const m = MODELS[s.model];
    const redraw = () => this.redrawMake(step);
    const keys = scenes ? [SCENE_MODEL] : VIDEO_MODEL_KEYS;
    return [
      this.menuControl('Video model', m.label, keys.map((k) => ({ value: k, label: MODELS[k].label, hint: scenes ? 'makes a scene from your sheets and sets' : MODELS[k].needsStart ? 'needs a start frame' : '' })), s.model, (v) => {
        s.model = v;
        if (!MODELS[v].resolutions.includes(s.resolution)) s.resolution = MODELS[v].defaults.resolution;
        redraw();
      }),
      this.menuControl('Resolution', s.resolution, m.resolutions.map((r) => ({ value: r, label: r })), s.resolution, (v) => { s.resolution = v; redraw(); }),
    ];
  }

  // A pick in a menu redraws only the page's yes panel, so the estimate follows it.
  redrawMake() { this.render(); }

  async yes(step) {
    const b = this.root.querySelector('#plan-yes');
    if (b) b.disabled = true;
    try {
      await api('POST', `/api/plans/${this.planId}/requests`, { step, models: this.modelsFor(step) });
      toast(SENT_TOAST);
      await this.refresh(true);
    } catch (e) { toast(e.message); if (b) b.disabled = false; }
  }

  async skipBroll() {
    try { this.apply(await api('POST', `/api/plans/${this.planId}/skip`, { step: 'broll' }), true); } catch (e) { toast(e.message); }
  }

  // ---- The voice page ----

  voicePage() {
    const p = this.view.plan.plan;
    const out = [this.statusBox()];
    if (p.voice.kind === 'song') {
      const make = el('div', 'plan-make'); make.id = 'plan-make'; make.dataset.step = 'voice';
      const left = el('div'); left.append(el('div', 'count', this.countLine('voice')));
      const settings = el('div', 'settings');
      settings.append(...this.songControls());
      left.append(settings);
      const est = this.estimate('voice');
      make.append(left, this.goBox('voice', { yes: 'Make the song', line: `This makes your song in 2 versions, about ${n0(est.credits)} credits from your KIE balance. Pick the one you like in your project.` }));
      out.push(make);
    } else if (this.account.eleven !== false) {
      const make = el('div', 'plan-make'); make.id = 'plan-make'; make.dataset.step = 'voice';
      const left = el('div'); left.append(el('div', 'count', this.countLine('voice')));
      const settings = el('div', 'settings');
      settings.append(...this.voiceControls());
      left.append(settings);
      if (p.voice.style) left.append(el('div', 'tip', `Your plan suggests: ${p.voice.style}`));
      make.append(left, this.goBox('voice', { yes: 'Make the voiceover', line: 'This makes every voiceover part, billed to your ElevenLabs account.' }));
      out.push(make, this.uploadChoice(true));
    } else {
      const two = el('div', 'plan-choices');
      two.id = 'plan-voice-choices';
      const connect = el('div', 'plan-card plan-choice');
      connect.id = 'plan-connect-eleven';
      const guide = Object.assign(el('a', '', 'How to get your ElevenLabs key'), { href: '/keys-guide.html#elevenlabs', target: '_blank', rel: 'noopener' });
      const actions = el('div', 'edit-actions');
      actions.append(btn('pill-btn primary', 'Open API keys', () => document.dispatchEvent(new CustomEvent('cs:open-keys', { detail: { focus: 'elevenlabs' } }))), guide);
      connect.append(el('strong', '', 'Connect ElevenLabs (recommended)'), el('p', '', 'Add your ElevenLabs key in API keys. It takes 2 minutes.'), actions);
      two.append(connect, this.uploadChoice(false));
      out.push(two);
    }
    out.push(this.voiceWords());
    const foot = el('div', 'plan-foot'); foot.append(this.conn());
    out.push(foot);
    return out;
  }

  // Upload your own voiceover: one drop per part. Big as the second choice, smaller under the ElevenLabs panel.
  uploadChoice(small) {
    const parts = this.view.plan.plan.voice.parts;
    const uploads = new Map((this.view.plan.voice_uploads || []).map((u) => [u.key, u]));
    const card = el('div', `plan-card plan-choice${small ? ' small' : ''}`);
    card.id = 'plan-upload-voice';
    card.append(el('strong', '', 'Upload your own voiceover'), el('p', '', 'Already have one? Upload the MP3 and your AI agent uses it for the timing and the edit.'));
    const list = el('div', 'plan-voice-drops');
    for (const part of parts) {
      const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4', hidden: true });
      input.dataset.part = part.key;
      input.addEventListener('change', () => { const f = input.files[0]; input.value = ''; if (f) this.uploadVoice(part.key, f, drop); });
      const drop = el('div', 'plan-mini-drop');
      drop.dataset.part = part.key;
      const have = uploads.get(part.key);
      drop.append(el('span', 'key', part.key), el('span', '', have ? `Uploaded: ${have.name}` : 'Drop an MP3, WAV or M4A or'), btn('link-btn', have ? 'Replace' : 'choose one', () => input.click()));
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) this.uploadVoice(part.key, f, drop); });
      list.append(input, drop);
    }
    card.append(list);
    return card;
  }

  voiceWords() {
    const v = this.view.plan.plan.voice;
    const g = this.group(v.kind === 'song' ? 'The lyrics' : 'The words to read');
    for (const part of v.parts) { const r = el('div', 'plan-item'); r.append(el('span', 'key', part.key), el('p', '', part.text)); g.append(r); }
    return g;
  }

  voiceControls() {
    const s = this.stepModels('voice');
    if (!this.voices) this.loadVoices();
    const list = this.voices?.list || [];
    const short = (v) => v.name.split(' - ')[0];
    const picked = list.find((v) => v.id === s.voice_id);
    const options = list.map((v) => ({ value: v.id, label: short(v), hint: [v.category === 'premade' ? null : 'Your voice', v.gender, v.accent].filter(Boolean).join(' · ') }));
    const voice = this.menuControl('Voice', picked ? short(picked) : this.voices?.loading ? 'Loading…' : 'Pick one', options, s.voice_id, (id) => {
      const v = list.find((x) => x.id === id);
      s.voice_id = id; s.voice_name = v?.name || '';
      this.render();
    });
    voice.classList.add('voice-control');
    voice.querySelectorAll('.menu .option').forEach((row, i) => {
      row.classList.add('voice-row');
      if (!list[i].has_preview) return;
      const play = el('span', 'play', '▶');
      play.setAttribute('role', 'button'); play.setAttribute('aria-label', `Play ${options[i].label}`);
      play.addEventListener('click', (e) => { e.stopPropagation(); this.playSample(list[i].id, play); });
      row.append(play);
    });
    if (this.voices?.error) {
      const note = el('div', 'voice-error');
      note.append(el('p', '', this.voices.error), btn('link', 'Open API keys', (e) => { e.stopPropagation(); this.closeMenus(); this.voices = null; document.dispatchEvent(new CustomEvent('cs:open-keys', { detail: { focus: 'elevenlabs' } })); }));
      voice.querySelector('.menu').append(note);
    }
    return [
      voice,
      this.menuControl('Model', MODELS[s.model].label, VOICE_MODEL_KEYS.map((k) => ({ value: k, label: MODELS[k].label, hint: `up to ${MODELS[k].maxPrompt.toLocaleString('en-US')} characters` })), s.model, (v) => { s.model = v; this.render(); }),
      this.menuControl('Speed', `${s.speed}x`, VOICE_SPEEDS.map((v) => ({ value: v, label: `${v}x` })), s.speed, (v) => { s.speed = v; this.render(); }),
    ];
  }

  songControls() {
    const s = this.stepModels('voice');
    const style = el('div', 'control song-style');
    const input = Object.assign(document.createElement('input'), { type: 'text', maxLength: 1000, placeholder: 'Style, for example slow gospel, piano', value: s.style });
    input.setAttribute('aria-label', 'Song style');
    input.addEventListener('input', () => { s.style = input.value; });
    style.append(input);
    return [
      this.menuControl('Model', MODELS[s.model].label, SONG_MODEL_KEYS.map((k) => ({ value: k, label: MODELS[k].label, hint: `${MODELS[k].price} credits · 2 versions` })), s.model, (v) => { s.model = v; this.render(); }),
      style,
      this.menuControl('Voice', SINGER.find((x) => x.value === s.vocal).label, SINGER, s.vocal, (v) => { s.vocal = v; this.render(); }),
    ];
  }

  async loadVoices() {
    this.voices = { loading: true, list: [] };
    try {
      const { voices } = await api('GET', '/api/voices');
      this.voices = { list: voices };
      const s = this.models.voice;
      // No voice yet, or one that is not among theirs (a plan can name a voice that was since deleted): the first.
      if (s && voices[0] && !voices.some((v) => v.id === s.voice_id)) { s.voice_id = voices[0].id; s.voice_name = voices[0].name; }
    } catch (e) { this.voices = { list: [], error: e.message }; }
    // The Voice page shows them, and so does the plan page's Auto mode box when it is on screen.
    if ((this.page === 'voice' || this.root.querySelector('#auto-box')) && !this.busy()) this.render();
  }

  async uploadVoice(part, file, drop) {
    const ext = file.name.split('.').pop().toLowerCase();
    const type = VOICE_TYPES[ext] || (Object.values(VOICE_TYPES).includes(file.type) ? file.type : '');
    if (!type) { toast('Upload an MP3, WAV or M4A file'); return; }
    if (file.size > LIMITS.uploadBytes) { toast(`Files can be up to ${LIMITS.uploadCapText}`); return; }
    const bar = el('i');
    const line = el('span', 'progress-line'); line.append(bar);
    drop.append(line);
    const progress = (p) => { bar.style.width = `${Math.round(p * 100)}%`; };
    try {
      if (file.size > LIMITS.singleUploadBytes) await this.sendParts(`/api/plans/${this.planId}/voice/uploads`, { name: file.name, type, size: file.size, part }, file, progress);
      else await this.xhr('POST', `/api/plans/${this.planId}/voice`, file, { 'Content-Type': type, 'X-Part': part, 'X-File-Name': encodeURIComponent(file.name) }, progress);
      toast(`${part} uploaded`);
      await this.refresh(true);
    } catch (e) { toast(e.message); line.remove(); }
  }

  // Over 95 MB a voiceover or a reference ad goes up in 50 MB parts, the bin's scheme (edit.js sendParts): `base` is
  // its uploads route, which takes `begin` to start, `base/<n>` for each part and `base/complete` to join them.
  async sendParts(base, begin, file, onProgress) {
    const start = await api('POST', base, begin);
    const parts = new Array(start.parts);
    const sent = new Array(start.parts).fill(0);
    let next = 1;
    const worker = async () => {
      while (next <= start.parts) {
        const n = next++;
        const from = (n - 1) * start.part_bytes;
        const piece = file.slice(from, Math.min(from + start.part_bytes, file.size));
        for (let attempt = 1; ; attempt += 1) {
          try {
            const r = await this.xhr('PUT', `${base}/${n}`, piece, { 'X-Upload-Token': start.token }, (p) => {
              sent[n - 1] = p * piece.size;
              onProgress(sent.reduce((s, b) => s + b, 0) / file.size);
            });
            parts[n - 1] = { part: r.part, etag: r.etag };
            break;
          } catch (e) { if (attempt >= 3) throw e; }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, start.parts) }, worker));
    return api('POST', `${base}/complete`, { token: start.token, parts });
  }

  async xhr(method, url, payload, headers, onProgress) {
    const token = await getToken();
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open(method, url);
      x.setRequestHeader('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
      x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = () => {
        let data = {}; try { data = JSON.parse(x.responseText); } catch {}
        if (x.status >= 200 && x.status < 300) resolve(data); else reject(new Error(data.message || `Upload failed (${x.status})`));
      };
      x.onerror = () => reject(new Error('The upload stopped. Check your connection and try again'));
      x.send(payload);
    });
  }

  // ---- A page after its step is made ----

  stepTiles(step) {
    const byLabel = new Map(Object.values(this.view.tiles || {}).map((t) => [String(t.label).toLowerCase(), t]));
    return stepItems(this.view.plan, step).map((k) => byLabel.get(k.toLowerCase())).filter(Boolean);
  }

  // The step's labels with no finished tile yet: what a yes still makes.
  toDo(step) {
    const made = new Set(this.stepTiles(step).filter((t) => t.state === 'success').map((t) => String(t.label).toLowerCase()));
    return stepItems(this.view.plan, step).filter((k) => !made.has(k.toLowerCase()));
  }

  afterPage(step) {
    const { plan: row, steps, stage } = this.view;
    const p = row.plan || {};
    const out = [];
    const bar = el('div', 'plan-done-bar');
    const last = stage === 'done' && step === steps[steps.length - 1];
    const next = steps[steps.indexOf(step) + 1];
    // An Auto mode run that reached the end already sent the clips to Video Editing and asked for the ad (D-83).
    const edit = last ? this.runOf(this.view.last_request)?.edit : null;
    if (edit) {
      bar.id = 'auto-done';
      bar.append(el('span', 'ok', 'Your clips are in Video Editing.'), el('span', 'muted', edit.request_id ? 'Auto mode asked your AI agent to edit the finished ad there.' : 'Auto mode put them there. Click Make ads in that project to have the ad edited.'), el('span', 'spacer'));
      if (row.project) bar.append(btn('pill-btn ghost', 'Go to project', () => this.openProject()));
      bar.append(btn('pill-btn primary', 'Open in Video Editing', () => document.dispatchEvent(new CustomEvent('cs:open-edit', { detail: { id: edit.id } }))));
    } else if (last) {
      bar.append(el('span', 'ok', 'Your clips are ready.'), el('span', 'muted', 'Send them to Video Editing to cut your ad, or go to your project to download them or Regenerate any clip.'), el('span', 'spacer'));
      if (row.project) bar.append(btn('pill-btn ghost', 'Go to project', () => this.openProject()), this.editorButton('pill-btn primary'));
    } else {
      const what = step === 'voice' ? (p.voice?.kind === 'song' ? 'Your song is ready' : 'Your voiceover is ready')
        : step === 'broll' && !this.stepTiles('broll').length ? 'B-roll skipped'
          : `${this.countLine(step).replace(/, .*$/, '')} ${stepItems(row, step).length === 1 ? 'is' : 'are'} ready`;
      bar.append(el('span', 'ok', what));
      if (step === 'cast' && (p.characters || []).some((c) => !c.saved_ref_id)) bar.append(el('span', 'muted', 'Save a character to use the same face in your next ads.'));
      if (step === 'voice' && p.voice?.kind === 'song') bar.append(el('span', 'muted', 'Pick the one you like in your project.'));
      bar.append(el('span', 'spacer'));
      if (next) bar.append(btn('pill-btn primary', `Next: ${stepLabel(next, adKeyOf(row))}`, () => this.go(next)));
    }
    out.push(bar, this.statusBox());
    if (last) out.push(...this.autoNotes());
    if (step === 'voice' && row.voice_uploads?.length) {
      const g = this.group('Your uploaded voiceover');
      const list = el('div', 'plan-items');
      list.append(...row.voice_uploads.map((u) => this.item(u.key, u.name)));
      g.append(list);
      out.push(g);
    }
    out.push(this.tilesGroups(step, false));
    return out;
  }

  // The step's tiles with their labels: Characters and Scenes on the cast page, one tall grid for frames and clips.
  tilesGroups(step, partial) {
    const { plan: row, characters } = this.view;
    const p = row.plan || {};
    const byLabel = new Map(Object.values(this.view.tiles || {}).map((t) => [String(t.label).toLowerCase(), t]));
    const tile = (key) => byLabel.get(key.toLowerCase());
    const wrap = el('div', 'plan-groups');
    const grid = (cls, nodes) => { const g = el('div', `plan-tiles${cls}`); g.append(...nodes); return g; };
    if (step === 'cast') {
      const chars = (p.characters || []).filter((c) => !c.saved_ref_id);
      if (chars.length) {
        const g = this.group('Characters');
        g.append(grid('', chars.map((c) => {
          const saved = characters.some((x) => x.name === c.name && x.about === c.about);
          const t = tile(c.key);
          const action = partial || t?.state !== 'success' ? null
            : saved ? Object.assign(btn('pill-btn ghost small', 'Saved ✓'), { disabled: true })
              : btn('pill-btn ghost small', 'Save character', (e) => this.saveCharacter(c, e.currentTarget));
          return this.tile(t, `${c.key} ${c.name}`, c.about, action);
        })));
        wrap.append(g);
      }
      if (p.sets?.length) {
        const g = this.group('Sets');
        g.append(grid('', p.sets.map((s) => this.tile(tile(s.key), s.key, s.about))));
        wrap.append(g);
      }
      return wrap;
    }
    if (step === 'voice') {
      wrap.append(grid(' audio', (p.voice?.parts || []).filter((x) => tile(x.key)).map((x) => this.tile(tile(x.key), x.key, ''))));
      return wrap;
    }
    const rows = step === 'frames' ? p.frames || [] : step === 'broll' || adTypeOf(row.ad_type) === 'voiceover-broll' ? p.broll || [] : p.shots || [];
    // A drama scene's 480p draft stands in its place, named as a draft, until the scene itself is made.
    const draft = (r) => (step === 'clips' && scenePlan(row) && !tile(r.key) ? tile(draftLabel(r.key)) : null);
    wrap.append(grid(' tall', rows.filter((r) => !partial || tile(r.key) || draft(r)).map((r) => (draft(r)
      ? this.tile(draft(r), draftLabel(r.key), r.see)
      : this.tile(tile(r.key), r.key, step === 'frames' ? r.about : r.see)))));
    return wrap;
  }

  tile(t, title, sub, action = null) {
    const box = el('div', 'plan-tile');
    const m = el('div', 'm');
    if (t?.state === 'success' && t.preview_url) {
      if (t.kind === 'audio') m.append(Object.assign(document.createElement('audio'), { src: t.preview_url, controls: true, preload: 'metadata' }));
      else if (t.kind === 'video') {
        // Plays silently while the mouse is over it, like a Dashboard tile, and goes back to its first frame after.
        const video = Object.assign(document.createElement('video'), { src: t.preview_url, muted: true, loop: true, playsInline: true, preload: 'metadata' });
        m.addEventListener('mouseenter', () => video.play().catch(() => {}));
        m.addEventListener('mouseleave', () => { video.pause(); video.currentTime = 0; });
        m.append(video);
      } else m.append(Object.assign(document.createElement('img'), { src: t.preview_url, alt: '', loading: 'lazy' }));
      // A click expands it in the Dashboard's viewer; its arrows walk this plan's finished pictures and clips.
      if (t.kind !== 'audio') {
        m.classList.add('open');
        m.addEventListener('click', () => {
          const list = () => Object.values(this.view?.tiles || {}).filter((x) => x?.state === 'success' && x.kind !== 'audio');
          document.dispatchEvent(new CustomEvent('cs:open-tile', { detail: { tile: t, list } }));
        });
      }
    } else m.append(el('span', 'state', !t ? 'Not made yet' : t.state === 'failed' ? 'This one failed' : t.state === 'success' ? 'Deleted after 30 days' : 'Being made…'));
    const info = el('div', 'info');
    const words = el('div');
    words.append(el('b', '', title), document.createTextNode(' '), el('span', '', sub || ''));
    info.append(words);
    if (action) info.append(action);
    box.append(m, info);
    return box;
  }

  async saveCharacter(c, b) {
    b.disabled = true;
    try {
      await api('POST', `/api/plans/${this.planId}/characters`, { key: c.key });
      toast(`${c.name} saved. Pick them on page 1 of your next plan`);
      await this.refresh(true);
    } catch (e) { toast(e.message); b.disabled = false; }
  }

  // ---- Every page: Ask for changes, the status box, the connection line ----

  openChange() {
    const step = this.stepOf(this.page);
    const steps = this.view.steps;
    const later = steps.slice(steps.indexOf(step) + 1).some((s) => this.isDone(s));
    this.$('plan-ask-text').textContent = step === 'plan' ? 'What should change in the plan? Your AI agent changes only what you ask.' : 'What should change? Your AI agent redoes only what you name.';
    this.$('plan-ask-warn').hidden = !later;
    this.$('plan-ask-note').value = '';
    this.$('plan-ask-msg').textContent = '';
    this.$('plan-ask-modal').hidden = false;
    this.$('plan-ask-note').focus();
  }

  async sendChange() {
    const step = this.stepOf(this.page);
    const note = this.$('plan-ask-note').value.trim();
    if (!note) { this.$('plan-ask-msg').textContent = 'Say what should change'; return; }
    const body = { step, note };
    if (step !== 'plan') body.models = this.modelsFor(step);
    try {
      await api('POST', `/api/plans/${this.planId}/requests`, body);
      this.$('plan-ask-modal').hidden = true;
      toast(SENT_TOAST);
      await this.refresh(true);
    } catch (e) { this.$('plan-ask-msg').textContent = e.message; }
  }

  // The status box (Video Editing's, edit.js renderStatus): waiting with Cancel, or the AI's reason for turning it down.
  statusBox() { const s = el('div', 'edit-status plan-status'); s.hidden = true; return s; }

  renderStatus() {
    if (!this.view) return;
    const { request, last_request: last } = this.view;
    const step = this.stepOf(this.page);
    for (const s of this.root.querySelectorAll('.plan-status')) {
      if (request && request.step === step) {
        s.hidden = false;
        // A step of an Auto mode run says so, and cancelling it stops the whole run, so the button says that (D-83).
        const run = this.runOf(request);
        const head = [el('strong', '', `Waiting for your AI agent · ${ago(request.created_at)}`)];
        if (run) head.push(el('span', 'muted', `Auto mode, step ${run.step_n} of ${run.steps.length}. ${this.auto ? 'The next step starts by itself.' : 'Auto mode is off now, so the run stops after this step.'}`));
        // The one line every waiting box has (web/shared/waiting.js, D-86), after what is made so far when the step
        // is already under way.
        s.replaceChildren(...head, ...this.waitLines(request).map((l) => el('span', 'muted', l)));
        // The questions their agent asked, while it waits on their answers in the AI chat (ask_user).
        const asks = asksList();
        if (asks) s.append(asks);
        const cancel = btn('pill-btn ghost', run ? 'Stop Auto mode' : 'Cancel request', async () => {
          try { await api('POST', `/api/plan-requests/${request.id}/dismiss`, { reason: 'Cancelled' }); await this.refresh(true); } catch (e) { toast(e.message); }
        });
        s.append(sayRow(toast, cancel));
      } else if (!request && last?.status === 'dismissed' && last.step === step && !OWN_REASONS.includes(last.dismiss_reason)) {
        s.hidden = false;
        s.replaceChildren(el('strong', '', 'Your AI agent turned down the last request'), el('span', 'muted', last.dismiss_reason || ''));
      } else s.hidden = true;
    }
    // The line beside the button says what the waiting box now says in full, so it steps aside while a request waits.
    for (const c of this.root.querySelectorAll('.plan-conn-row')) c.hidden = Boolean(request && request.step === step);
    this.scriptState();
    this.goState();
  }

  // The lines under "Waiting for your AI agent". Always the one line (their AI is listening and this starts by itself,
  // or what to type in the AI chat). Once the step's first tile shows up the agent is at work, so what is made so far
  // comes first, and while their AI is listening that count is all there is to say. A change request (it has a note)
  // redoes tiles that already exist, so it gets the one line alone.
  waitLines(request) {
    // Questions waiting on them come before everything else (waitLine says so; asksList shows them).
    if (agentState().asks) return [waitLine()];
    const step = request.step;
    const total = stepItems(this.view.plan, step).length;
    if (!request.note && total && this.stepTiles(step).length) {
      const made = total - this.toDo(step).length;
      const progress = made >= total ? 'Waiting for your AI agent to finish this step' : `Your AI agent is working on it · ${made} of ${total} made`;
      return agentState().listening ? [progress] : [progress, waitLine()];
    }
    return [waitLine()];
  }

  // Next to every request button: whether their AI is connected (null for the team and copies without the connector).
  conn() {
    const line = el('div', 'plan-conn-row');
    if (this.account.claude_connected === false) {
      const s = el('span', 'plan-conn off');
      s.append('Your AI agent isn\'t connected yet. ', btn('link-btn', 'Connect it in Settings', () => document.dispatchEvent(new CustomEvent('cs:open-settings'))), ', then come back.');
      line.append(s);
    } else line.append(el('span', 'plan-conn', `Your AI agent does this step. If it does not start, go to your AI chat and type: ${TELL_AGENT}`));
    return line;
  }

  // Any finished clip, voiceover or song in the plan: the things Send to Video Editing carries over.
  hasClips() { return Object.values(this.view?.tiles || {}).some((t) => t?.state === 'success' && (t.kind === 'video' || t.kind === 'audio')); }

  // Send to Video Editing: a new editing project named after the plan, with every finished clip and the voiceover or song
  // in its bin (the Dashboard's Open in editor, run from here). Go to project only opens the project.
  editorButton(cls) {
    const b = btn(`${cls} plan-editor`, 'Send to Video Editing', () => this.openEditor(b));
    b.id = 'plan-editor'; b.title = 'Puts every clip, and your voiceover or song, in a new Video Editing project';
    return b;
  }

  openEditor(b) {
    const project = this.view?.plan.project;
    // The plan's id goes along, so the editing project opens knowing its ad type, its hooks and its script.
    if (project) document.dispatchEvent(new CustomEvent('cs:open-in-editor', { detail: { id: project.id, name: project.name, button: b, noDrafts: scenePlan(this.view.plan), planId: this.view.plan.id } }));
  }

  openProject() {
    const id = this.view?.plan.project?.id;
    if (id) document.dispatchEvent(new CustomEvent('cs:open-project', { detail: { id } }));
  }

  // ---- The composer's menus, reused ----

  menuControl(...args) { return Composer.prototype.menuControl.apply(this, args); }
  fidelityLocked() { return Composer.prototype.fidelityLocked.call(this); }
  fidelityNote(cls) { return Composer.prototype.fidelityNote.call(this, cls); }
  playSample(id, b) { return Composer.prototype.playSample.call(this, id, b); }
  closeMenus() {
    this.root.querySelectorAll('.control .menu').forEach((m) => { m.hidden = true; });
    this.root.querySelectorAll('.control > button[aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }

  // Every 5 seconds while the tab is open: the history, or the open plan.
  tick() {
    if (document.hidden || this.root.hidden) return;
    if (this.planId) {
      if (this.pending && !this.busy()) this.render();
      this.refresh().catch(() => {});
    } else if (this.filesOpen) this.loadFiles().catch(() => {});
    else this.loadHistory().catch(() => {});
  }

  // ---- Swipe Files (PRD swipe-engine-swipe-files §9 item 6): folders of saved winning ads in the Swipe tab ----

  async openFiles(folderId = null) {
    this.planId = null; this.view = null; this.sig = null;
    this.folderId = folderId; this.filesSig = null;
    this.hiddenAds ||= new Set(); this.hiddenFolders ||= new Set();
    this.showSection('files');
    history.replaceState(null, '', `#swipe/files${folderId ? `/${folderId}` : ''}`);
    await this.loadFiles(true);
  }

  // The folders and the open folder's ads. The poll draws again only when something changed, and never while the
  // person types, saves or watches an ad.
  async loadFiles(force = false) {
    let folders; let open = null;
    try {
      ({ items: folders } = await api('GET', '/api/swipe-files'));
      folders = folders.filter((f) => !this.hiddenFolders.has(f.id));
      if (!folders.some((f) => f.id === this.folderId)) this.folderId = folders[0]?.id || null;
      if (this.folderId) open = await api('GET', `/api/swipe-files/${this.folderId}`);
    } catch (e) {
      if (force && this.filesOpen) { const n = el('div', 'empty-note', e.message); this.$('swipe-files').replaceChildren(n); }
      return;
    }
    if (!this.filesOpen) return;
    history.replaceState(null, '', `#swipe/files${this.folderId ? `/${this.folderId}` : ''}`);
    const sig = JSON.stringify([folders, open && [open.folder, open.ads.map((a) => a.id)], [...this.hiddenAds]]);
    if (!force && (sig === this.filesSig || this.filesBusy())) return;
    this.filesSig = sig; this.folders = folders; this.openFolder = open;
    this.renderFiles();
  }

  filesBusy() {
    const box = this.$('swipe-files');
    if (box.querySelector('.sf-save.busy') || this.root.querySelector('.sf-modal')) return true;
    if ([...box.querySelectorAll('video')].some((v) => !v.paused)) return true;
    const a = document.activeElement;
    return Boolean(a && box.contains(a) && a.tagName === 'INPUT');
  }

  pickFolder(id) {
    if (id === this.folderId) return;
    this.folderId = id;
    this.loadFiles(true);
  }

  renderFiles() {
    const box = this.$('swipe-files');
    const folders = this.folders || [];
    if (!folders.length) {
      const intro = el('div', 'swipe-start sf-intro');
      intro.append(el('h2', 'plan-title', 'Your Swipe Files'),
        el('p', 'muted', 'Keep every winning ad you find in one place. Save an ad by its Meta Ads Library link or drop its video or image, swipe it for your brand whenever you are ready, and share a file with anyone by link.'));
      const go = btn('pill-btn primary', 'New file', () => this.folderModal()); go.id = 'sf-new-first';
      const row = el('div', 'sf-intro-go'); row.append(go);
      intro.append(row);
      box.replaceChildren(intro);
      return;
    }
    const chips = el('div', 'sf-folders'); chips.id = 'sf-folders';
    for (const f of folders) {
      const c = btn(`sf-folder${f.id === this.folderId ? ' on' : ''}`, '', () => this.pickFolder(f.id));
      c.dataset.id = f.id;
      c.append(el('span', 'nm', f.name), el('span', 'n', String(f.count)));
      if (f.shared) { const d = el('i', 'sh'); d.title = 'Shared'; c.append(d); }
      chips.append(c);
    }
    const add = btn('sf-folder add', '+ New file', () => this.folderModal());
    add.id = 'sf-new';
    if (folders.length >= SWIPE_FILE_LIMITS.folders) { add.disabled = true; add.title = `You have ${SWIPE_FILE_LIMITS.folders} files. Delete one to add another.`; }
    chips.append(add);
    const out = [chips];
    const v = this.openFolder;
    if (v) out.push(this.folderHead(v.folder), this.saveBox(v.folder), this.adGrid(v));
    box.replaceChildren(...out);
  }

  folderHead(f) {
    const head = el('div', 'sf-head');
    const t = el('div', 'sf-title');
    const h = el('h2', 'plan-title', f.name); h.id = 'sf-name';
    t.append(h, el('span', 'muted', plural(f.count, 'ad')));
    if (f.shared) t.append(el('span', 'sf-tag', f.with_affiliate ? 'Shared with your affiliate link' : 'Shared'));
    const share = btn('pill-btn ghost', f.shared ? 'Share link' : 'Share', () => this.shareModal(f)); share.id = 'sf-share';
    const rename = btn('pill-btn ghost', 'Rename', () => this.folderModal(f)); rename.id = 'sf-rename';
    const trash = btn('plan-trash', '', () => this.deleteFolder(f));
    trash.innerHTML = icon('trash', 16); trash.setAttribute('aria-label', `Delete ${f.name}`); trash.title = 'Delete file'; trash.id = 'sf-delete';
    const tools = el('div', 'sf-tools'); tools.append(share, rename, trash);
    head.append(t, tools);
    return head;
  }

  // Save an ad to the open folder: its Ads Library link, or its video or image dropped or chosen (several at once).
  saveBox(f) {
    const box = el('div', 'sf-save'); box.id = 'sf-save';
    const link = el('input', 'field'); link.id = 'sf-url'; link.type = 'url'; link.maxLength = 500; link.placeholder = 'Paste a Meta Ads Library link';
    const save = btn('pill-btn primary', 'Save', () => this.saveLink(link.value)); save.id = 'sf-url-save';
    link.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.saveLink(link.value); } });
    const row = el('div', 'swipe-start-link'); row.append(link, save);
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, hidden: true, accept: '.mp4,.mov,.png,.jpg,.jpeg,.webp,video/mp4,video/quicktime,image/png,image/jpeg,image/webp' });
    input.id = 'sf-file';
    input.addEventListener('change', () => { const files = [...input.files]; input.value = ''; this.saveFiles(files); });
    const drop = el('div', 'sf-drop'); drop.id = 'sf-drop';
    drop.append(el('span', '', 'or drop its video or image here'), btn('link-btn', 'choose a file', () => input.click()));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); this.saveFiles([...e.dataTransfer.files]); });
    const status = el('p', 'muted sf-status'); status.id = 'sf-status'; status.hidden = true;
    box.append(el('p', 'plan-label', `Save an ad to ${f.name}`), row, drop, input, status);
    return box;
  }

  saving(text) {
    const box = this.$('sf-save'); const s = this.$('sf-status');
    if (!box) return;
    box.classList.toggle('busy', Boolean(text));
    s.hidden = !text; s.textContent = text || '';
  }

  async saveLink(url) {
    const link = String(url || '').trim();
    if (!link) { toast('Paste the ad\'s Meta Ads Library link first'); this.$('sf-url')?.focus(); return; }
    if (this.$('sf-save')?.classList.contains('busy')) return;
    this.saving('Getting the ad from the Meta Ads Library. This takes up to a minute.');
    try {
      await api('POST', `/api/swipe-files/${this.folderId}/ads`, { url: link });
      toast('Saved');
      this.saving(''); await this.loadFiles(true);
    } catch (e) { toast(e.message); this.saving(''); }
  }

  async saveFiles(files) {
    if (!files.length || this.$('sf-save')?.classList.contains('busy')) return;
    const folder = this.folderId;
    let saved = 0;
    for (const file of files) {
      const ext = file.name.split('.').pop().toLowerCase();
      const type = REFERENCE_IMAGE_TYPES[ext] || REFERENCE_TYPES[ext] || '';
      if (!type) { toast('Save the ad as an MP4 or MOV video, or a PNG, JPG or WEBP image'); continue; }
      if (type.startsWith('image/') && file.size > SWIPE_FILE_LIMITS.imageBytes) { toast('Images can be up to 30 MB'); continue; }
      if (file.size > SWIPE_FILE_LIMITS.videoBytes) { toast('Videos can be up to 1 GB'); continue; }
      const line = (p) => this.saving(`Saving ${file.name}${files.length > 1 ? ` (${saved + 1} of ${files.length})` : ''} · ${Math.round(p * 100)}%`);
      line(0);
      try {
        if (!type.startsWith('image/') && file.size > LIMITS.singleUploadBytes) await this.sendParts(`/api/swipe-files/${folder}/uploads`, { name: file.name, type, size: file.size }, file, line);
        else await this.xhr('POST', `/api/swipe-files/${folder}/ads`, file, { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, line);
        saved += 1;
      } catch (e) { toast(e.message); break; }
    }
    this.saving('');
    if (saved) { toast(saved === 1 ? 'Saved' : `Saved ${saved} ads`); await this.loadFiles(true); }
  }

  adGrid(v) {
    const ads = v.ads.filter((a) => !this.hiddenAds.has(a.id));
    if (!ads.length) {
      const n = el('div', 'empty-note sf-empty', 'Nothing saved in this file yet. Paste a winning ad\'s link above, or drop its video or image.'); n.id = 'sf-empty';
      return n;
    }
    const grid = el('div', 'sf-grid'); grid.id = 'sf-grid';
    grid.append(...ads.map((a) => this.adCard(a)));
    return grid;
  }

  // One saved ad as it ran: who ran it, the video or image, the headline, the words, the link and its button.
  adCard(a) {
    const c = el('article', 'sf-card'); c.dataset.id = a.id;
    const copy = a.copy || {};
    const head = el('div', 'sf-card-head');
    head.append(el('div', 'pg', adTitle(a)), el('div', 'sub', `Saved ${when(a.created_at)}`));
    const m = el('div', 'sf-media');
    m.append(a.kind === 'image' ? Object.assign(document.createElement('img'), { src: a.media_url, alt: copy.title || a.name, loading: 'lazy' })
      : Object.assign(document.createElement('video'), { src: a.media_url, controls: true, playsInline: true, preload: 'metadata' }));
    c.append(head, m);
    if (copy.body) {
      const body = el('p', 'sf-body', copy.body);
      body.title = 'Show all'; body.addEventListener('click', () => body.classList.toggle('open'));
      c.append(body);
    }
    let domain = '';
    try { domain = copy.link_url ? new URL(copy.link_url).hostname.replace(/^www\./, '') : ''; } catch {}
    if (domain || copy.title || copy.cta) {
      const ln = el('div', 'sf-link');
      const words = el('div', 'w');
      if (domain) words.append(el('div', 'dom', domain.toUpperCase()));
      if (copy.title) words.append(el('div', 'ttl', copy.title));
      ln.append(words);
      if (copy.cta) ln.append(el('span', 'cta', copy.cta));
      c.append(ln);
    }
    const foot = el('div', 'sf-card-go');
    const go = btn('pill-btn primary', 'Remake for your brand', () => this.swipeSaved(a, go)); go.dataset.act = 'swipe';
    foot.append(go);
    if (a.source_url) { const l = Object.assign(el('a', 'link-btn', 'Ads Library'), { href: a.source_url, target: '_blank', rel: 'noopener' }); foot.append(l); }
    foot.append(el('span', 'spacer'));
    const rm = btn('link-btn', 'Remove', () => this.removeSaved(a)); rm.dataset.act = 'remove';
    foot.append(rm);
    c.append(foot);
    return c;
  }

  // Swipe on a saved ad: a new swipe with this ad as its winning ad, opened on its page 1.
  async swipeSaved(a, b) {
    if (b.disabled) return;
    b.disabled = true; b.textContent = 'Starting';
    try {
      const r = await api('POST', `/api/swipe-ads/${a.id}/swipe`);
      this.openPlan(r.plan_id, 'script');
    } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'Remake for your brand'; }
  }

  // Remove and Delete wait out the toast, so Undo needs no route (as a deleted plan does).
  removeSaved(a) {
    this.hiddenAds.add(a.id);
    this.loadFiles(true);
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      try { await api('POST', `/api/swipe-ads/${a.id}/remove`); } catch (e) { toast(e.message); }
      this.hiddenAds.delete(a.id);
      if (this.filesOpen) this.loadFiles(true).catch(() => {});
    }, 6500);
    toast(`${adTitle(a)} removed`, 'Undo', () => { undone = true; clearTimeout(timer); this.hiddenAds.delete(a.id); this.loadFiles(true); });
  }

  deleteFolder(f) {
    this.hiddenFolders.add(f.id);
    if (this.folderId === f.id) this.folderId = null;
    this.loadFiles(true);
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      try { await api('POST', `/api/swipe-files/${f.id}/delete`); } catch (e) { toast(e.message); }
      this.hiddenFolders.delete(f.id);
      if (this.filesOpen) this.loadFiles(true).catch(() => {});
    }, 6500);
    toast(`${f.name} deleted`, 'Undo', () => { undone = true; clearTimeout(timer); this.hiddenFolders.delete(f.id); this.folderId = f.id; this.loadFiles(true); });
  }

  // A small dialog of our own: the form, closed by Cancel, Escape or a click outside it.
  dialog(cls = '') {
    const back = el('div', 'modal-backdrop sf-modal');
    const form = el('form', `modal ${cls}`.trim());
    back.append(form);
    const close = () => { back.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    this.root.append(back);
    return { back, form, close };
  }

  // New file, or Rename on an open one.
  folderModal(f = null) {
    const { form, close } = this.dialog(); form.id = 'sf-name-form';
    const name = el('input', 'field'); name.id = 'sf-name-input'; name.maxLength = SWIPE_FILE_LIMITS.nameChars; name.placeholder = 'For example: Skincare winners'; name.value = f?.name || '';
    const msg = el('div', 'msg');
    const actions = el('div', 'modal-actions');
    const ok = el('button', 'pill-btn primary', f ? 'Save' : 'Create'); ok.type = 'submit';
    actions.append(btn('pill-btn ghost', 'Cancel', close), ok);
    form.append(el('strong', '', f ? 'Rename file' : 'New file'), name, actions, msg);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!name.value.trim()) { msg.textContent = 'Name your file first'; name.focus(); return; }
      ok.disabled = true;
      try {
        const r = f ? await api('PATCH', `/api/swipe-files/${f.id}`, { name: name.value }) : await api('POST', '/api/swipe-files', { name: name.value });
        close(); this.folderId = r.id; await this.loadFiles(true);
      } catch (err) { msg.textContent = err.message; ok.disabled = false; }
    });
    name.focus(); name.select();
  }

  // Share: a link to the file with the person's affiliate link or without. A customer earns on anyone who joins from a
  // link with it; the owner and editors have no affiliate link (Whop gives them to customers), so they share without.
  shareModal(f) {
    const { form, close } = this.dialog('sf-share'); form.id = 'sf-share-form';
    const canEarn = this.account.role === 'customer';
    let folder = f;
    let pick = f.shared ? (f.with_affiliate ? 'with' : 'without') : (canEarn ? 'with' : 'without');
    const msg = el('div', 'msg');
    const choices = el('div', 'sf-choices');
    const linkRow = el('div', 'copy-row sf-link-row'); linkRow.id = 'sf-share-link';
    const go = el('button', 'pill-btn primary', 'Get link'); go.type = 'submit'; go.id = 'sf-share-go';
    const stop = btn('link-btn sf-stop', 'Stop sharing', async () => {
      try { folder = await api('POST', `/api/swipe-files/${folder.id}/unshare`); toast('The link no longer works'); close(); await this.loadFiles(true); } catch (err) { msg.textContent = err.message; }
    });
    stop.id = 'sf-share-stop';
    const choice = (v, title, line, off = false) => {
      const b = btn(`sf-choice${pick === v ? ' on' : ''}`, '', async () => {
        if (off || pick === v) return;
        pick = v; draw();
        if (folder.shared) await share();
      });
      b.dataset.v = v; b.disabled = off; b.setAttribute('aria-pressed', String(pick === v));
      b.append(el('i'), el('strong', '', title), el('span', '', line));
      return b;
    };
    const share = async () => {
      msg.textContent = ''; go.disabled = true;
      try { folder = await api('POST', `/api/swipe-files/${folder.id}/share`, { affiliate: pick === 'with' }); draw(); this.loadFiles(true); } catch (err) { msg.textContent = err.message; }
      go.disabled = false;
    };
    const draw = () => {
      choices.replaceChildren(
        choice('with', 'With your affiliate link', canEarn ? 'You earn on every payment from anyone who joins through it.' : 'Affiliate links come with a Create Studio membership.', !canEarn),
        choice('without', 'Without your affiliate link', 'A plain link to the file.'),
      );
      linkRow.hidden = !folder.shared; stop.hidden = !folder.shared; go.hidden = folder.shared;
      if (folder.shared) {
        const copy = btn('pill-btn ghost', 'Copy', async () => { try { await navigator.clipboard.writeText(folder.share_url); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1600); } catch { toast('Select the link and copy it'); } });
        linkRow.replaceChildren(el('span', '', folder.share_url), copy);
      }
    };
    draw();
    const actions = el('div', 'modal-actions');
    actions.append(stop, el('span', 'spacer'), btn('pill-btn ghost', 'Close', close), go);
    form.append(el('strong', '', `Share ${f.name}`),
      el('p', '', 'Anyone with the link can watch the ads in this file. When they press Swipe on one, they start their free trial and that ad is waiting for them as a swipe.'),
      choices, linkRow, actions, msg);
    form.addEventListener('submit', (e) => { e.preventDefault(); share(); });
  }

  // Save to Swipe Files on a swipe's page 1: the winning ad copied into a file the person picks or makes here.
  async saveToFilesModal() {
    const planId = this.planId;
    let folders = [];
    try { ({ items: folders } = await api('GET', '/api/swipe-files')); } catch (e) { toast(e.message); return; }
    const { form, close } = this.dialog(); form.id = 'sf-save-to-form';
    const sel = document.createElement('select'); sel.className = 'field'; sel.id = 'sf-save-to'; sel.setAttribute('aria-label', 'Swipe File');
    const option = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; return o; };
    sel.append(...folders.map((f) => option(f.id, `${f.name} (${f.count})`)), option('', 'A new file'));
    const name = el('input', 'field'); name.id = 'sf-save-to-name'; name.maxLength = SWIPE_FILE_LIMITS.nameChars; name.placeholder = 'Name the new file';
    const sync = () => { name.hidden = Boolean(sel.value); };
    sel.addEventListener('change', sync); sync();
    const msg = el('div', 'msg');
    const ok = el('button', 'pill-btn primary', 'Save'); ok.type = 'submit';
    const actions = el('div', 'modal-actions'); actions.append(btn('pill-btn ghost', 'Cancel', close), ok);
    form.append(el('strong', '', 'Save to Swipe Files'), el('p', '', 'Keep this winning ad in one of your files, so you can swipe it again or share it.'), sel, name, actions, msg);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      let id = sel.value; let label = folders.find((f) => f.id === id)?.name;
      if (!id && !name.value.trim()) { msg.textContent = 'Name the new file first'; name.focus(); return; }
      ok.disabled = true; ok.textContent = 'Saving';
      try {
        if (!id) { const f = await api('POST', '/api/swipe-files', { name: name.value }); id = f.id; label = f.name; folders.push(f); sel.prepend(option(f.id, f.name)); sel.value = f.id; sync(); }
        await api('POST', `/api/swipe-files/${id}/ads`, { from_plan: planId });
        close();
        toast(`Saved to ${label}`, 'Open', () => this.openFiles(id));
      } catch (err) { msg.textContent = err.message; ok.disabled = false; ok.textContent = 'Save'; }
    });
  }
}

