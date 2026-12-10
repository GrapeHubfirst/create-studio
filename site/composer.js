// The composer: references or frames, the prompt with @Image mentions, settings, styles, and Generate. In Audio it
// makes songs (Suno through KIE) and voiceovers (ElevenLabs), with a voice menu that plays each voice's sample.
import { api } from './api.js';
import { getToken } from './auth.js';
import { icon } from './icons.js';
import { MODELS, IMAGE_MODEL_KEYS, VIDEO_MODEL_KEYS, DEFAULT_IMAGE_MODEL, DEFAULT_VIDEO_MODEL, BACKGROUNDS, FIDELITY, routeModel, allowedRatios, backgroundAllowed, estimateCredits, creditsPerTask, creditsToUsd, openaiUsdEstimate, SONG_MODEL_KEYS, VOICE_MODEL_KEYS, DEFAULT_SONG_MODEL, DEFAULT_VOICE_MODEL, SONG_DURATIONS, VOICE_SPEEDS, elevenCreditsFor, FIDELITY_NOTE, needsFidelityNote } from './shared/models.js';
import { STYLES } from './shared/styles.js';
import { validateGenerate } from './shared/validate.js';
import { PromptEditor } from './prompt-editor.js';
import { openPromptSkills } from './skills-panel.js';

const MAX_BYTES = 30 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const UPLOADING = 'Your image is still uploading. Try again in a moment';
const BG_LABEL = { auto: 'Auto', opaque: 'Opaque', transparent: 'Transparent' };
const RES_LABEL = { '4k': '4K' };
// The cheapest clip a video model makes, for its line in the Model menu.
// Song lyrics modes, lengths and singers in the words the Audio tab shows (PRD create-studio-audio §9.6).
const LYRICS = [{ value: 'describe', label: 'Write them for me', hint: 'Suno writes the words from your description' }, { value: 'lyrics', label: 'My lyrics', hint: 'Paste your own words' }, { value: 'instrumental', label: 'No vocals', hint: 'Music only' }];
const LENGTH_LABEL = { auto: 'Auto', 30: '30s', 60: '1 min', 90: '1.5 min', 120: '2 min', 180: '3 min' };
const SINGER = [{ value: 'any', label: 'Any' }, { value: 'm', label: 'Male' }, { value: 'f', label: 'Female' }];
const AUDIO_PLACEHOLDER = { describe: 'Describe the song you want', lyrics: 'Paste your lyrics', instrumental: 'Describe the music', voice: 'Paste the script to read' };
const videoFrom = (k) => Math.min(...MODELS[k].resolutions.flatMap((r) => MODELS[k].durations.map((d) => creditsPerTask(k, { resolution: r, duration: d }))));

export class Composer {
  constructor(root, fileInput, { onCreated }) {
    Object.assign(this, { root, fileInput, onCreated });
    const im = MODELS[DEFAULT_IMAGE_MODEL];
    const vm = MODELS[DEFAULT_VIDEO_MODEL];
    this.kind = 'image';
    this.image = { model: DEFAULT_IMAGE_MODEL, ...im.defaults, background: 'auto', quality: 'high', batch: 1, style: null, refs: [], prompt: '' };
    this.video = { model: DEFAULT_VIDEO_MODEL, ...vm.defaults, batch: 1, start: null, end: null, prompt: '' };
    this.audio = { type: 'song', model: DEFAULT_SONG_MODEL, songModel: DEFAULT_SONG_MODEL, voiceModel: DEFAULT_VOICE_MODEL, mode: 'describe', style: '', vocal: 'any', duration: 'auto', voice_id: null, voice_name: '', speed: '1', batch: 1, prompt: '' };
    this.voices = null; // null until loaded, then {list} or {list, error}
    this.hasOpenAI = true; // false for a customer with no OpenAI key: GPT images then go through KIE, with no Fidelity
    this.player = new Audio();
    this.samples = new Map();
    this.busy = false;
    this.error = '';
    this.fileTarget = null;
    fileInput.addEventListener('change', () => { this.addFiles([...fileInput.files], this.fileTarget); fileInput.value = ''; });
    root.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); root.classList.add('dragging'); } });
    root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('dragging'); });
    root.addEventListener('drop', (e) => {
      e.preventDefault(); root.classList.remove('dragging');
      const slot = e.target.closest?.('[data-slot]')?.dataset.slot || null;
      this.addFiles([...e.dataTransfer.files], slot);
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.control')) this.closeMenus(); });
    this.editor = new PromptEditor({
      getRefs: () => (this.kind === 'image' ? this.image.refs : []),
      onChange: () => { this.state.prompt = this.editor.value(); this.error = ''; this.renderFooter(); },
      onSubmit: () => this.generate(),
      onPasteFiles: (files) => this.addFiles(files),
      onHoverMention: (n) => {
        this.root.querySelectorAll('.refs .thumb').forEach((t, i) => t.classList.toggle('hl', n === i + 1));
      },
    });
  }

  get state() { return this.kind === 'image' ? this.image : this.kind === 'audio' ? this.audio : this.video; }
  // The model a job really runs on: the picked GPT model goes through KIE when there's no OpenAI key (routeModel).
  get key() { return routeModel(this.state.model, this.hasOpenAI); }
  get model() { return MODELS[this.key]; }

  setHasOpenAI(has) {
    if (this.hasOpenAI === has) return;
    this.hasOpenAI = has;
    const s = this.image;
    if (!allowedRatios(routeModel(s.model, has), s.resolution).includes(s.aspect_ratio)) s.aspect_ratio = MODELS[s.model].defaults.aspect_ratio;
    if (!backgroundAllowed(routeModel(s.model, has), s.resolution)) s.background = 'auto';
    if (this.kind === 'image' && this.controls?.isConnected) { this.renderControls(); this.renderFooter(); }
  }

  setKind(kind) {
    if (this.kind !== kind && this.editor.el.isConnected) this.state.prompt = this.editor.value();
    this.kind = kind;
    this.error = '';
    this.render();
    this.editor.setValue(this.state.prompt);
  }

  showError(msg) { this.error = msg; this.renderFooter(); }

  // A different starting image model (a customer with no OpenAI key starts on a KIE model), unless they picked one.
  preferImageModel(key) {
    if (this.userPicked || !key || !MODELS[key] || this.image.model === key) return;
    if (this.kind === 'image' && this.editor.el.isConnected) this.setModel(key);
    else this.image.model = key;
  }

  // ----- rendering -----
  render() {
    this.root.replaceChildren();
    const top = document.createElement('div');
    top.className = 'composer-top';
    if (this.kind === 'audio') top.append(this.editor.mount(AUDIO_PLACEHOLDER[this.audio.type === 'voice' ? 'voice' : this.audio.mode]));
    else top.append(this.kind === 'image' ? this.renderRefs() : this.renderFrames(), this.editor.mount(this.kind === 'image'
      ? 'Describe the image. Type @ to point at a reference image'
      : 'Describe the shot, the action and what is said'));
    this.controls = document.createElement('div');
    this.controls.className = 'controls';
    this.footer = document.createElement('div');
    this.root.append(top, this.controls, this.footer);
    this.renderControls();
    this.renderFooter();
  }

  renderRefs() {
    const wrap = document.createElement('div');
    wrap.className = 'refs';
    this.image.refs.forEach((r, i) => {
      const t = document.createElement('div');
      t.className = `thumb${r.status === 'uploading' ? ' loading' : ''}${r.status === 'missing' ? ' missing' : ''}`;
      t.title = r.status === 'missing' ? 'This image was deleted after 30 days. Remove it or upload it again' : `Image ${i + 1} · drag to change the order`;
      t.dataset.index = String(i);
      if (r.id) t.dataset.refId = r.id;
      // Drag a thumbnail onto another to reorder. The numbers follow the order, and @Image N means the Nth thumbnail.
      t.draggable = r.status === 'ready' || r.status === 'missing';
      t.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-cs-ref', String(i)); e.dataTransfer.effectAllowed = 'move'; t.classList.add('dragging'); });
      t.addEventListener('dragend', () => t.classList.remove('dragging'));
      t.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/x-cs-ref')) { e.preventDefault(); e.stopPropagation(); t.classList.add('drop-target'); } });
      t.addEventListener('dragleave', () => t.classList.remove('drop-target'));
      t.addEventListener('drop', (e) => {
        if (![...e.dataTransfer.types].includes('text/x-cs-ref')) return;
        e.preventDefault(); e.stopPropagation();
        this.moveRef(Number(e.dataTransfer.getData('text/x-cs-ref')), i);
      });
      t.innerHTML = r.status === 'missing' ? 'Upload again' : `<img alt="Image ${i + 1}"><span class="n">${i + 1}</span>`;
      if (r.status !== 'missing') t.querySelector('img').src = r.local || r.preview_url;
      const x = document.createElement('button');
      x.className = 'x'; x.setAttribute('aria-label', `Remove image ${i + 1}`); x.textContent = '×';
      x.addEventListener('click', () => this.removeRef(i));
      t.append(x);
      wrap.append(t);
    });
    if (this.image.refs.length < this.model.maxRefs) {
      const add = document.createElement('button');
      add.className = 'add-thumb'; add.title = 'Add reference images (or drop them here)'; add.innerHTML = icon('plus', 20);
      add.addEventListener('click', () => { this.fileTarget = null; this.fileInput.multiple = true; this.fileInput.click(); });
      wrap.append(add);
    }
    return wrap;
  }

  renderFrames() {
    const wrap = document.createElement('div');
    wrap.className = 'refs';
    for (const slot of ['start', 'end']) {
      const ref = this.video[slot];
      const b = document.createElement('button');
      b.className = 'frame-slot'; b.dataset.slot = slot;
      const noEnd = slot === 'end' && this.model.frames !== 'both';
      b.disabled = noEnd || (slot === 'end' && !this.video.start);
      b.title = noEnd ? `${this.model.label} takes a start frame only` : slot === 'end' && !this.video.start ? 'Add a start frame first'
        : `Add a ${slot} frame (${slot === 'start' && this.model.needsStart ? 'required' : 'optional'})`;
      if (ref && ref.status !== 'missing') {
        b.innerHTML = `<img alt="${slot} frame"><span class="x" role="button" aria-label="Remove ${slot} frame">×</span>`;
        b.querySelector('img').src = ref.local || ref.preview_url;
        if (ref.status === 'uploading') b.classList.add('thumb', 'loading');
        b.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); this.clearFrame(slot); });
      } else {
        b.innerHTML = ref?.status === 'missing' ? 'Upload again' : `${icon('image', 18)}<br>${slot === 'start' ? 'Start' : 'End'} frame`;
        b.addEventListener('click', () => { this.fileTarget = slot; this.fileInput.multiple = false; this.fileInput.click(); });
      }
      wrap.append(b);
    }
    return wrap;
  }

  renderControls() {
    const s = this.state; const m = this.model;
    this.controls.replaceChildren();
    const c = document.createElement('div');
    c.className = 'control-group';
    if (this.kind === 'audio') return this.renderAudioControls(c);
    if (this.kind === 'image') {
      c.append(this.menuControl('Model', m.label, IMAGE_MODEL_KEYS.map((k) => { const r = MODELS[routeModel(k, this.hasOpenAI)]; return { value: k, label: r.label, hint: r.provider === 'openai' ? 'OpenAI · fidelity' : `from ${Math.min(...Object.values(r.price))} credits` }; }), s.model, (v) => { this.userPicked = true; this.setModel(v); }));
    } else {
      c.append(this.menuControl('Model', m.label, VIDEO_MODEL_KEYS.map((k) => ({ value: k, label: MODELS[k].label, hint: `from ${Math.round(videoFrom(k))} credits${MODELS[k].needsStart ? ' · needs a start frame' : ''}` })), s.model, (v) => this.setModel(v)));
      c.append(this.menuControl('Length', `${s.duration}s`, m.durations.map((d) => ({ value: d, label: `${d} seconds` })), s.duration, (v) => { s.duration = v; this.renderControls(); this.renderFooter(); }));
    }
    c.append(this.menuControl('Ratio', s.aspect_ratio === 'auto' ? 'Auto' : s.aspect_ratio, allowedRatios(this.key, s.resolution).map((r) => ({ value: r, label: r === 'auto' ? 'Auto' : r })), s.aspect_ratio, (v) => { s.aspect_ratio = v; this.renderControls(); this.renderFooter(); }));
    const px = m.px || { '1K': '1024px', '1.5K': '1536px', '2K': '2048px', '3K': '3072px', '4K': m.family === 'gpt' ? '3840px' : '4096px' };
    const resHint = (r) => (this.kind !== 'image' ? `${Math.round(creditsPerTask(this.key, { resolution: r, duration: s.duration }))} credits`
      : m.provider === 'openai' ? `${px[r]} · about $${openaiUsdEstimate({ quality: s.quality, resolution: r }, s.refs.length, this.key).toFixed(2)}` : `${px[r]} · ${m.price[r]} credits`);
    c.append(this.menuControl('Resolution', RES_LABEL[s.resolution] || s.resolution, m.resolutions.map((r) => ({ value: r, label: RES_LABEL[r] || r, hint: resHint(r) })), s.resolution, (v) => this.setResolution(v)));
    if (this.kind === 'image' && m.twinOf) c.append(this.fidelityLocked());
    if (this.kind === 'image' && m.fidelity) {
      const fid = FIDELITY.find((f) => f.id === s.quality) || FIDELITY[2];
      c.append(this.menuControl('Fidelity', fid.label, FIDELITY.map((f) => ({ value: f.id, label: f.label, hint: `${f.hint} · about $${openaiUsdEstimate({ quality: f.id, resolution: s.resolution }, s.refs.length, this.key).toFixed(2)}` })), s.quality, (v) => { s.quality = v; this.renderControls(); this.renderFooter(); }));
    }
    if (this.kind === 'image' && m.family === 'gpt' && backgroundAllowed(this.key, s.resolution)) {
      c.append(this.menuControl('Background', BG_LABEL[s.background], BACKGROUNDS.map((b) => ({ value: b, label: BG_LABEL[b] })), s.background, (v) => { s.background = v; this.renderControls(); this.renderFooter(); }));
    }
    c.append(this.stepper());
    if (this.kind === 'image') {
      const current = STYLES.find((st) => st.id === s.style);
      const options = [{ value: null, label: 'None', hint: 'your prompt as typed' }, ...STYLES.map((st) => ({ value: st.id, label: st.label, hint: st.description }))];
      const style = this.menuControl('Style', current ? current.label : 'None', options, s.style, (v) => { s.style = v; this.renderControls(); this.renderFooter(); });
      style.classList.add('style-control');
      if (current) style.firstChild.classList.add('on');
      c.append(style);
    }
    const skills = document.createElement('div');
    skills.className = 'control style-control';
    skills.dataset.control = 'skills';
    const skillsBtn = document.createElement('button');
    skillsBtn.type = 'button';
    skillsBtn.textContent = 'Prompt skills';
    skillsBtn.addEventListener('click', () => openPromptSkills(this.kind));
    skills.append(skillsBtn);
    c.append(skills);
    this.costEl = document.createElement('span');
    this.costEl.className = 'cost';
    this.genBtn = document.createElement('button');
    this.genBtn.className = 'generate';
    this.genBtn.addEventListener('click', () => this.generate());
    this.controls.append(c, this.costEl, this.genBtn);
  }

  renderFooter() {
    if (!this.genBtn) return;
    const s = this.state;
    const credits = estimateCredits(this.key, this.settings(), s.batch, this.kind === 'image' ? s.refs.length : 0, this.kind === 'audio' ? this.editor.value() : '');
    if (this.kind === 'audio' && this.audio.type === 'song') {
      this.costEl.innerHTML = `${credits} KIE credits<small>${s.batch * 2} versions · $${creditsToUsd(credits).toFixed(2)}</small>`;
    } else if (this.kind === 'audio') {
      this.costEl.innerHTML = `About ${(elevenCreditsFor(this.key, this.editor.value()) * s.batch).toLocaleString('en-US')}<small>ElevenLabs credits</small>`;
    } else if (this.model.provider === 'openai') {
      const usd = openaiUsdEstimate(this.settings(), s.refs.length, this.key) * s.batch;
      this.costEl.innerHTML = `≈ $${usd.toFixed(2)}<small>OpenAI</small>`;
    } else {
      this.costEl.innerHTML = `${credits} credits<small>$${creditsToUsd(credits).toFixed(2)}</small>`;
    }
    this.genBtn.textContent = this.busy ? 'Sending…' : `Make ${s.batch}`;
    const uploading = this.allRefs().some((r) => r.status === 'uploading');
    const missing = this.allRefs().some((r) => r.status === 'missing');
    this.genBtn.disabled = this.busy || uploading;
    this.footer.replaceChildren();
    const note = document.createElement('div');
    if (this.error) { note.className = 'error'; note.textContent = this.error; }
    else if (missing) { note.className = 'error'; note.textContent = 'An image from this job was deleted after 30 days. Remove it or upload it again.'; }
    else if (this.kind === 'image' && s.style) { note.className = 'note'; const st = STYLES.find((x) => x.id === s.style); note.textContent = `${st.label}: ${st.description}. Adds a short style line to your prompt.`; }
    else if (this.kind === 'image' && s.refs.length > this.model.maxRefs) { note.className = 'error'; note.textContent = `${this.model.label} takes up to ${this.model.maxRefs} reference images. Remove ${s.refs.length - this.model.maxRefs}.`; }
    if (note.textContent) this.footer.append(note);
    if (this.kind === 'image' && needsFidelityNote(this.key)) this.footer.append(this.fidelityNote('note fidelity-note'));
  }

  // The lower quality note for GPT images without an OpenAI key, with a button straight to the key.
  fidelityNote(cls) {
    const n = document.createElement('div'); n.className = cls;
    const add = document.createElement('button'); add.type = 'button'; add.className = 'link-btn'; add.textContent = 'Add OpenAI key';
    add.addEventListener('click', () => document.dispatchEvent(new CustomEvent('cs:open-keys', { detail: { focus: 'openai' } })));
    n.append(`${FIDELITY_NOTE} `, add);
    return n;
  }

  menuControl(label, valueLabel, options, current, onPick) {
    const wrap = document.createElement('div'); wrap.className = 'control'; wrap.dataset.control = label.toLowerCase();
    const btn = document.createElement('button');
    // Labels go in as text, never HTML: a voice name comes from ElevenLabs or from a clip's settings an agent wrote, so
    // markup in it would run on this site (security review, 2026-11-18).
    const lab = document.createElement('span'); lab.className = 'label'; lab.textContent = label;
    btn.append(lab, ` ${valueLabel} `);
    btn.insertAdjacentHTML('beforeend', icon('chevron', 14));
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div'); menu.className = 'menu'; menu.hidden = true; menu.setAttribute('role', 'listbox');
    for (const o of options) {
      const b = document.createElement('button');
      b.className = `option${o.value === current ? ' on' : ''}`; b.setAttribute('role', 'option');
      const name = document.createElement('span'); name.textContent = o.label; b.append(name);
      if (o.hint) { const h = document.createElement('span'); h.className = 'hint'; h.textContent = o.hint; b.append(h); }
      b.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); onPick(o.value); });
      menu.append(b);
    }
    btn.addEventListener('click', (e) => { e.stopPropagation(); const open = menu.hidden; this.closeMenus(); menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); });
    wrap.append(btn, menu);
    return wrap;
  }

  // Fidelity with no OpenAI key: greyed out, and a click explains why with a button straight to the key.
  fidelityLocked() {
    const wrap = document.createElement('div'); wrap.className = 'control locked'; wrap.dataset.control = 'fidelity';
    const btn = document.createElement('button');
    btn.innerHTML = `<span class="label">Fidelity</span> Standard ${icon('chevron', 14)}`;
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div'); menu.className = 'menu locked-note'; menu.hidden = true;
    menu.innerHTML = '<strong>Fidelity needs your OpenAI key</strong><p>GPT images already work on your KIE key. Add your OpenAI key to pick Low, Medium or High. It takes about 5 minutes.</p><button type="button" class="pill-btn primary">Add OpenAI key</button>';
    menu.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); this.closeMenus(); document.dispatchEvent(new CustomEvent('cs:open-keys', { detail: { focus: 'openai' } })); });
    menu.addEventListener('click', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => { e.stopPropagation(); const open = menu.hidden; this.closeMenus(); menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); });
    wrap.append(btn, menu);
    return wrap;
  }

  staticControl(label, value) {
    const wrap = document.createElement('div'); wrap.className = 'control';
    wrap.innerHTML = `<button disabled style="cursor:default;opacity:1"><span class="label">${label}</span> ${value}</button>`;
    return wrap;
  }

  stepper() {
    const s = this.state;
    const wrap = document.createElement('div'); wrap.className = 'stepper'; wrap.title = 'How many to make (1 to 5)';
    wrap.innerHTML = `<button aria-label="Fewer">−</button><span>${s.batch}</span><button aria-label="More">+</button>`;
    const [minus, , plus] = wrap.children;
    minus.addEventListener('click', () => { s.batch = Math.max(1, s.batch - 1); this.renderControls(); this.renderFooter(); });
    plus.addEventListener('click', () => { s.batch = Math.min(5, s.batch + 1); this.renderControls(); this.renderFooter(); });
    return wrap;
  }

  closeMenus() {
    this.root.querySelectorAll('.control .menu').forEach((m) => { m.hidden = true; });
    this.root.querySelectorAll('.control > button[aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }

  // ----- state changes -----
  setModel(key) {
    const s = this.state; const m = MODELS[key];
    s.model = key;
    if (m.kind === 'audio') {
      if (m.family === 'suno') s.songModel = key; else s.voiceModel = key;
      this.renderControls(); this.renderFooter(); return;
    }
    if (!m.resolutions.includes(s.resolution)) s.resolution = m.defaults.resolution;
    if (m.kind === 'video') {
      if (!m.durations.includes(String(s.duration))) s.duration = m.defaults.duration;
      if (m.frames !== 'both') s.end = null;
    }
    if (!allowedRatios(this.key, s.resolution).includes(s.aspect_ratio)) s.aspect_ratio = m.defaults.aspect_ratio;
    this.render(); this.editor.setValue(s.prompt);
  }

  setResolution(res) {
    const s = this.state;
    s.resolution = res;
    if (!allowedRatios(this.key, res).includes(s.aspect_ratio)) s.aspect_ratio = this.model.defaults.aspect_ratio;
    if (!backgroundAllowed(this.key, res)) s.background = 'auto';
    this.renderControls(); this.renderFooter();
  }

  settings() {
    const s = this.state;
    if (this.kind === 'audio' && s.type === 'voice') return { voice_id: s.voice_id, ...(s.voice_name ? { voice_name: s.voice_name } : {}), speed: s.speed };
    if (this.kind === 'audio') return { mode: s.mode, ...(s.mode === 'lyrics' ? { style: s.style, vocal: s.vocal } : {}), duration: s.mode === 'describe' ? 'auto' : s.duration };
    if (this.kind === 'video') return { aspect_ratio: s.aspect_ratio, resolution: s.resolution, duration: s.duration };
    return { aspect_ratio: s.aspect_ratio, resolution: s.resolution, ...(backgroundAllowed(this.key, s.resolution) && s.background !== 'auto' ? { background: s.background } : {}), ...(this.model.fidelity ? { quality: s.quality || 'high' } : {}) };
  }

  allRefs() { return this.kind === 'image' ? this.image.refs : this.kind === 'audio' ? [] : [this.video.start, this.video.end].filter(Boolean); }

  rerenderMedia() {
    if (this.error === UPLOADING && !this.allRefs().some((r) => r.status === 'uploading')) this.error = '';
    const old = this.root.querySelector('.refs');
    if (old) old.replaceWith(this.kind === 'image' ? this.renderRefs() : this.renderFrames());
    this.renderFooter();
  }

  moveRef(from, to) {
    const refs = this.image.refs;
    if (from === to || from < 0 || from >= refs.length || to < 0 || to >= refs.length) return;
    const [moved] = refs.splice(from, 1);
    refs.splice(to, 0, moved);
    this.rerenderMedia();
  }

  removeRef(i) {
    this.image.refs.splice(i, 1);
    this.editor.renumberAfterRemoval(i + 1);
    this.image.prompt = this.editor.value();
    this.rerenderMedia();
  }

  clearFrame(slot) {
    this.video[slot] = null;
    if (slot === 'start') this.video.end = null;
    this.rerenderMedia();
  }

  async addFiles(files, slot = null) {
    this.error = '';
    const ok = [];
    for (const f of files) {
      if (!TYPES.includes(f.type)) { this.showError('Use PNG, JPG or WEBP images'); continue; }
      if (f.size > MAX_BYTES) { this.showError('Images can be up to 30 MB'); continue; }
      ok.push(f);
    }
    if (!ok.length) return;
    if (this.kind === 'video') {
      const target = slot === 'end' && this.video.start ? 'end' : (slot === 'start' || !this.video.start ? 'start' : 'end');
      return this.upload(ok[0], (ref) => { this.video[target] = ref; });
    }
    const room = this.model.maxRefs - this.image.refs.length;
    if (ok.length > room) this.showError(`${this.model.label} takes up to ${this.model.maxRefs} reference images`);
    await Promise.all(ok.slice(0, Math.max(0, room)).map((f) => this.upload(f, (ref) => {
      const at = this.image.refs.indexOf(ref);
      if (at === -1) this.image.refs.push(ref);
    })));
  }

  async upload(file, place) {
    const ref = { id: null, status: 'uploading', local: URL.createObjectURL(file) };
    place(ref);
    this.rerenderMedia();
    try {
      const { ref: saved } = await api('POST', '/api/references', file, { contentType: file.type });
      Object.assign(ref, { id: saved.id, preview_url: saved.preview_url, status: 'ready' });
    } catch (e) {
      this.dropRef(ref);
      this.showError(e.message);
    }
    this.rerenderMedia();
  }

  dropRef(ref) {
    const i = this.image.refs.indexOf(ref);
    if (i !== -1) this.image.refs.splice(i, 1);
    for (const slot of ['start', 'end']) if (this.video[slot] === ref) this.video[slot] = null;
  }

  // ----- actions -----
  request() {
    const s = this.state;
    const base = { kind: this.kind, model_key: this.key, settings: this.settings(), prompt_raw: this.editor.value(), batch_size: s.batch };
    if (this.kind === 'image') return { ...base, style_id: s.style, reference_ids: s.refs.map((r) => r.id) };
    if (this.kind === 'audio') return { ...base, style_id: null, reference_ids: [] };
    return { ...base, style_id: null, reference_ids: [], start_ref_id: s.start?.id || null, end_ref_id: s.end?.id || null };
  }

  async generate() {
    if (this.busy) return;
    // Enter in the prompt reaches here while Make is disabled: a clip made now would go out without the image.
    if (this.allRefs().some((r) => r.status === 'uploading')) return this.showError(UPLOADING);
    if (this.allRefs().some((r) => r.status === 'missing')) return this.renderFooter();
    const req = this.request();
    const check = validateGenerate(req);
    if (!check.ok) return this.showError(check.errors[0].msg);
    this.busy = true; this.error = ''; this.renderFooter();
    try {
      const res = await api('POST', '/api/generate', req);
      this.onCreated(res.tasks);
    } catch (e) {
      this.error = e.message;
    } finally {
      this.busy = false; this.renderFooter();
    }
  }

  recreate({ job, refs, start_ref, end_ref }) {
    const asRef = (r) => r && ({ id: r.id, preview_url: r.preview_url, status: r.expired ? 'missing' : 'ready' });
    if (job.kind === 'image') this.userPicked = true;
    if (job.kind === 'audio') {
      const m = MODELS[job.model_key] || MODELS[DEFAULT_SONG_MODEL];
      const voice = m.family === 'eleven';
      Object.assign(this.audio, { type: voice ? 'voice' : 'song', model: m.key, batch: job.batch_size, prompt: job.prompt_raw, ...(voice ? { voiceModel: m.key } : { songModel: m.key }), ...job.settings });
      if (!voice) this.audio.style = job.settings.style || '';
    } else if (job.kind === 'image') {
      const m = MODELS[job.model_key];
      Object.assign(this.image, {
        model: m?.twinOf || job.model_key, aspect_ratio: job.settings.aspect_ratio, resolution: job.settings.resolution,
        background: job.settings.background || 'auto', quality: job.settings.quality || 'high', batch: job.batch_size, style: job.style_id, refs: refs.map(asRef), prompt: job.prompt_raw,
      });
      if (!m) this.image.model = DEFAULT_IMAGE_MODEL;
    } else {
      Object.assign(this.video, {
        model: MODELS[job.model_key] ? job.model_key : DEFAULT_VIDEO_MODEL,
        aspect_ratio: job.settings.aspect_ratio, resolution: job.settings.resolution, duration: String(job.settings.duration),
        batch: job.batch_size, start: asRef(start_ref), end: asRef(end_ref), prompt: job.prompt_raw,
      });
    }
    this.kind = job.kind;
    this.error = '';
    this.render();
    this.editor.setValue(this.state.prompt);
    this.editor.focus();
  }

  // ----- audio -----
  renderAudioControls(c) {
    const a = this.audio; const m = this.model;
    c.append(this.menuControl('Type', a.type === 'voice' ? 'Voiceover' : 'Song', [{ value: 'song', label: 'Song', hint: 'Music by Suno' }, { value: 'voice', label: 'Voiceover', hint: 'Your script in an ElevenLabs voice' }], a.type, (v) => this.setAudioType(v)));
    if (a.type === 'song') {
      c.append(this.menuControl('Model', m.label, SONG_MODEL_KEYS.map((k) => ({ value: k, label: MODELS[k].label, hint: `${MODELS[k].price} credits · 2 versions` })), a.model, (v) => this.setModel(v)));
      c.append(this.menuControl('Lyrics', LYRICS.find((l) => l.value === a.mode).label, LYRICS, a.mode, (v) => { a.prompt = this.editor.value(); a.mode = v; this.render(); this.editor.setValue(a.prompt); }));
      if (a.mode === 'lyrics') {
        const wrap = document.createElement('div'); wrap.className = 'control song-style'; wrap.dataset.control = 'song-style';
        const input = document.createElement('input');
        input.type = 'text'; input.maxLength = 1000; input.placeholder = 'Style, for example slow gospel, piano'; input.value = a.style; input.setAttribute('aria-label', 'Song style');
        input.addEventListener('input', () => { a.style = input.value; this.error = ''; this.renderFooter(); });
        wrap.append(input);
        c.append(wrap);
        c.append(this.menuControl('Voice', SINGER.find((x) => x.value === a.vocal).label, SINGER, a.vocal, (v) => { a.vocal = v; this.renderControls(); this.renderFooter(); }));
      }
      if (a.mode !== 'describe') c.append(this.menuControl('Length', LENGTH_LABEL[a.duration], SONG_DURATIONS.map((d) => ({ value: d, label: LENGTH_LABEL[d] })), a.duration, (v) => { a.duration = v; this.renderControls(); this.renderFooter(); }));
    } else {
      c.append(this.menuControl('Model', m.label, VOICE_MODEL_KEYS.map((k) => ({ value: k, label: MODELS[k].label, hint: `up to ${MODELS[k].maxPrompt.toLocaleString('en-US')} characters${MODELS[k].rate < 1 ? ' · half price' : ''}` })), a.model, (v) => this.setModel(v)));
      c.append(this.voiceControl());
      c.append(this.menuControl('Speed', `${a.speed}x`, VOICE_SPEEDS.map((v) => ({ value: v, label: `${v}x` })), a.speed, (v) => { a.speed = v; this.renderControls(); this.renderFooter(); }));
    }
    c.append(this.stepper());
    this.costEl = document.createElement('span');
    this.costEl.className = 'cost';
    this.genBtn = document.createElement('button');
    this.genBtn.className = 'generate';
    this.genBtn.addEventListener('click', () => this.generate());
    this.controls.append(c, this.costEl, this.genBtn);
  }

  setAudioType(type) {
    const a = this.audio;
    a.prompt = this.editor.value();
    a.type = type;
    a.model = type === 'voice' ? a.voiceModel : a.songModel;
    this.error = '';
    this.render(); this.editor.setValue(a.prompt);
  }

  // The Voice menu: the person's ElevenLabs voices, each with a play button for its sample.
  voiceControl() {
    const a = this.audio;
    if (!this.voices) this.loadVoices();
    const list = this.voices?.list || [];
    const short = (v) => v.name.split(' - ')[0];
    const options = list.map((v) => ({ value: v.id, label: short(v), hint: [v.category === 'premade' ? null : 'Your voice', v.gender, v.accent].filter(Boolean).join(' · ') }));
    const picked = list.find((v) => v.id === a.voice_id);
    const ctl = this.menuControl('Voice', picked ? short(picked) : a.voice_name ? a.voice_name.split(' - ')[0] : this.voices?.loading ? 'Loading…' : 'Pick one', options, a.voice_id, (id) => {
      const v = list.find((x) => x.id === id);
      a.voice_id = id; a.voice_name = v?.name || '';
      this.error = ''; this.renderControls(); this.renderFooter();
    });
    ctl.classList.add('voice-control');
    const menu = ctl.querySelector('.menu');
    menu.querySelectorAll('.option').forEach((row, i) => {
      row.classList.add('voice-row');
      if (!list[i].has_preview) return;
      const play = document.createElement('span');
      play.className = 'play'; play.setAttribute('role', 'button'); play.setAttribute('aria-label', `Play ${options[i].label}`); play.textContent = '▶';
      play.addEventListener('click', (e) => { e.stopPropagation(); this.playSample(list[i].id, play); });
      row.append(play);
    });
    if (this.voices?.error) {
      const note = document.createElement('div');
      note.className = 'voice-error';
      note.innerHTML = '<p></p><button type="button" class="link">Open API keys</button>';
      note.querySelector('p').textContent = this.voices.error;
      note.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); this.closeMenus(); this.voices = null; document.dispatchEvent(new CustomEvent('cs:open-keys')); });
      menu.append(note);
    }
    return ctl;
  }

  async loadVoices() {
    this.voices = { loading: true, list: [] };
    try {
      const { voices } = await api('GET', '/api/voices');
      this.voices = { list: voices };
    } catch (e) {
      this.voices = { list: [], error: e.message };
    }
    if (this.kind === 'audio' && this.audio.type === 'voice') { this.renderControls(); this.renderFooter(); }
  }

  // A sample is fetched with the session token (an <audio> tag can't send it) and played from memory.
  async playSample(id, btn) {
    if (this.playing === id && !this.player.paused) { this.player.pause(); btn.classList.remove('on'); return; }
    this.root.querySelectorAll('.voice-row .play.on').forEach((x) => x.classList.remove('on'));
    btn.classList.add('on');
    this.playing = id;
    try {
      if (!this.samples.has(id)) {
        const res = await fetch(`/api/voices/${id}/preview`, { headers: { Authorization: `Bearer ${await getToken()}` } });
        if (!res.ok) throw new Error('No sample');
        this.samples.set(id, URL.createObjectURL(await res.blob()));
      }
      this.player.src = this.samples.get(id);
      this.player.onended = () => btn.classList.remove('on');
      await this.player.play();
    } catch {
      btn.classList.remove('on');
    }
  }
}
