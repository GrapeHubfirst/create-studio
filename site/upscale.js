// The Upscale tab (PRD _admin/prds/create-studio-upscale §9.9): pick one of your own finished images or clips from the
// Library, or upload one, pick an upscaler and its option, see the price, and Upscale. The browser measures the file it
// shows (an image's pixels, a clip's length) and sends that with the pick; the server checks the same limits again
// (worker/upscale.js). Results are listed below in the same grid as the Image and Video tabs (GET /api/tasks?upscale=1).
import { api } from './api.js';
import { Feed, toast } from './grid.js';
import { Composer } from './composer.js';
import { MODELS, UPSCALE_MODEL_KEYS, upscaleFits, creditsPerTask, creditsToUsd, pickProvider } from './shared/models.js';
import { keep } from './shared/i18n-core.js';
import { taskQuote, rdText } from './shared/pricing.js';
import { billingMode } from './billing-mode.js';
import { modelLabel } from './shared/rendr-words.js';

const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const CLIP_TYPES = ['video/mp4', 'video/quicktime'];
// Both video upscalers take clips up to 50 MB, so a bigger upload is stopped before it is sent.
const CLIP_MAX = Math.min(...UPSCALE_MODEL_KEYS.filter((k) => MODELS[k].kind === 'video').map((k) => MODELS[k].maxBytes));
// KIE Video keeps the clip's shape inside one of these boxes.
const BOX = { '1080p': [1920, 1080], '2k': [2560, 1440], '4k': [3840, 2160] };
const OPTION_LABEL = { '1080p': '1080p', '2k': '2K', '4k': '4K' };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (cls, text, onClick) => { const b = el('button', cls, text); b.type = 'button'; if (onClick) b.addEventListener('click', onClick); return b; };
const num = (n) => String(Math.round(n * 100) / 100);
const fileType = (f) => f.type || (/\.mov$/i.test(f.name) ? 'video/quicktime' : /\.mp4$/i.test(f.name) ? 'video/mp4' : '');

export const mountUpscale = (root, opts) => new UpscaleTab(root, opts);

export class UpscaleTab {
  // makers(): whether the person has a KIE key ({kie, inhouse}), as the composer knows it. onOpen opens the viewer.
  constructor(root, { makers = () => ({ kie: true }), onOpen, onCreated } = {}) {
    Object.assign(this, { root, makers, onCreated });
    this.src = null;      // the picked file: {type, id, kind, mime, bytes, name, url, w, h, seconds, failed}
    this.key = null;      // the upscaler picked
    this.option = {};     // its one option, as picked
    this.refused = null;  // the server's last refusal, shown until something changes
    this.busy = false;
    this.needsKey = false;
    const $ = (id) => root.querySelector(`#${id}`);
    this.$ = $;
    this.feed = new Feed($('ups-grid'), $('ups-sentinel'), { onOpen });
    $('ups-library').addEventListener('click', () => this.openPicker());
    $('ups-upload').addEventListener('click', () => $('ups-file').click());
    $('ups-file').addEventListener('change', (e) => { const [f] = e.target.files; e.target.value = ''; if (f) this.upload(f); });
    const drop = $('ups-drop');
    drop.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const [f] = e.dataTransfer.files; if (f) this.upload(f); });
    $('ups-pick-cancel').addEventListener('click', () => { $('ups-pick-modal').hidden = true; });
    $('ups-pick-more').addEventListener('click', () => this.loadPicker(false));
    $('ups-pick-filter').addEventListener('click', (e) => { const b = e.target.closest('button[data-f]'); if (b) this.setPickFilter(b.dataset.f); });
    document.addEventListener('click', (e) => { if (!e.target.closest?.('.control')) this.closeMenus(); });
  }

  show() {
    this.feed.load({ kind: 'all', order: 'new', source: 'app', upscale: true });
    this.render();
  }

  // ---- Picking a file ----

  async openPicker() {
    this.$('ups-pick-msg').textContent = '';
    this.$('ups-pick-modal').hidden = false;
    await this.loadPicker(true);
  }

  // The picker's filter: All, Videos, Images (the Library) or Finished ads (Video Editing's ads, GET /api/upscale/ads).
  setPickFilter(f) {
    this.pickFilter = f;
    for (const b of this.$('ups-pick-filter').querySelectorAll('button')) b.classList.toggle('on', b.dataset.f === f);
    this.loadPicker(true);
  }

  // What each tile is, on the tile, so a clip, a photo, an upload and a finished ad can be told apart at a glance.
  static tileLabel(t) {
    if (t.type === 'ad') return 'Finished ad';
    if (t.type === 'upload') return t.kind === 'video' ? 'Uploaded video' : 'Uploaded image';
    return t.kind === 'video' ? 'Video' : 'Image';
  }

  // The Library, 30 a page with its cursor, or the finished ads: only finished images and clips that are still there.
  async loadPicker(reset) {
    const grid = this.$('ups-pick-grid');
    const f = this.pickFilter || 'all';
    if (reset) { grid.replaceChildren(); this.pickCursor = null; this.$('ups-pick-msg').textContent = ''; }
    const gen = (this.pickGen = (this.pickGen || 0) + 1);
    let items = []; let next = null;
    try {
      if (f === 'ads') ({ items } = await api('GET', '/api/upscale/ads'));
      else {
        const q = new URLSearchParams({ kind: f, order: 'new' });
        if (this.pickCursor) q.set('cursor', this.pickCursor);
        ({ items, next_cursor: next } = await api('GET', `/api/tasks?${q}`));
      }
    } catch (e) { if (gen === this.pickGen) this.$('ups-pick-msg').textContent = e.message; return; }
    if (gen !== this.pickGen) return;
    this.pickCursor = next;
    this.$('ups-pick-more').hidden = !next;
    for (const t of items.filter((x) => x.state === 'success' && !x.expired && x.full_url && ['image', 'video'].includes(x.kind))) {
      const b = el('button', 'pick');
      b.type = 'button';
      b.dataset.id = t.id;
      b.append(t.kind === 'video' && !t.thumb_url
        ? Object.assign(document.createElement('video'), { src: t.full_url, muted: true, playsInline: true, preload: 'metadata' })
        : Object.assign(document.createElement('img'), { src: t.thumb_url || t.preview_url, alt: '', loading: 'lazy', decoding: 'async' }));
      b.append(el('span', 'pick-label', UpscaleTab.tileLabel(t)));
      b.addEventListener('click', () => {
        this.$('ups-pick-modal').hidden = true;
        const upload = t.type === 'upload';
        this.pick({
          type: t.type === 'ad' ? 'ad' : upload ? (t.kind === 'video' ? 'inbox' : 'ref') : 'task', id: t.id, kind: t.kind, mime: t.content_type,
          bytes: t.bytes ?? null, name: t.type === 'ad' ? t.name : upload ? t.filename : (t.model_key && MODELS[t.model_key] ? modelLabel(t.model_key, billingMode()) : null), url: t.full_url,
        });
      });
      grid.append(b);
    }
    if (!grid.children.length) this.$('ups-pick-msg').textContent = f === 'ads' ? 'No finished ads yet.' : 'Nothing finished here yet.';
  }

  // A file from this computer: a photo goes in as a Library upload (POST /api/references), a clip into the person's
  // uploads (PUT /api/inbox). Either then shows in the Library too.
  async upload(file) {
    const type = fileType(file);
    const photo = PHOTO_TYPES.includes(type);
    if (!photo && !CLIP_TYPES.includes(type)) { toast('Use PNG, JPG or WEBP images, or MP4 or MOV clips'); return; }
    if (!photo && file.size > CLIP_MAX) {
      toast(upscaleFits(UPSCALE_MODEL_KEYS.find((k) => MODELS[k].kind === 'video'), { kind: 'video', bytes: file.size }));
      return;
    }
    const local = URL.createObjectURL(file);
    this.pick({ type: null, id: null, kind: photo ? 'image' : 'video', mime: type, bytes: file.size, name: file.name, url: local, uploading: true });
    const src = this.src;
    try {
      const opts = { contentType: type, headers: { 'X-File-Name': encodeURIComponent(file.name) } };
      const tile = photo ? (await api('POST', '/api/references?source=library', file, opts)).tile : await api('PUT', '/api/inbox', file, opts);
      if (this.src !== src) return;
      Object.assign(src, { type: photo ? 'ref' : 'inbox', id: tile.id, uploading: false });
    } catch (e) {
      if (this.src !== src) return;
      this.src = null; toast(e.message, null, null, { error: true });
    }
    this.render();
  }

  pick(src) {
    if (this.src?.url?.startsWith('blob:') && this.src.url !== src.url) URL.revokeObjectURL(this.src.url);
    this.src = src;
    this.refused = null;
    if (!this.key || MODELS[this.key].kind !== src.kind) { const first = this.upscalers(src.kind)[0]; if (first) this.setModel(first); else this.key = null; }
    this.render();
  }

  // The upscalers offered for a kind of file: every one of that kind.
  upscalers(kind) {
    return UPSCALE_MODEL_KEYS.filter((k) => MODELS[k].kind === kind);
  }

  setModel(key) {
    const m = MODELS[key];
    this.key = key;
    this.option = m.option ? { [m.option]: m.defaults[m.option] } : {};
    this.refused = null;
  }

  // ---- The page ----

  render() {
    this.renderPreview();
    this.renderMake();
  }

  renderPreview() {
    const box = this.$('ups-picked');
    const s = this.src;
    this.$('ups-pick-line').hidden = Boolean(s);
    box.hidden = !s;
    if (!s) { box.replaceChildren(); this.shown = null; return; }
    if (this.shown === s) { this.renderInfo(); return; }
    this.shown = s;
    const media = s.kind === 'video'
      ? Object.assign(document.createElement('video'), { src: s.url, muted: true, playsInline: true, controls: true, preload: 'metadata' })
      : Object.assign(document.createElement('img'), { src: s.url, alt: '' });
    media.className = 'ups-preview';
    // What the browser measures sets the quote; the server checks it again.
    media.addEventListener(s.kind === 'video' ? 'loadedmetadata' : 'load', () => {
      if (this.src !== s) return;
      if (s.kind === 'video') Object.assign(s, { w: media.videoWidth, h: media.videoHeight, seconds: Number.isFinite(media.duration) ? media.duration : null });
      else Object.assign(s, { w: media.naturalWidth, h: media.naturalHeight });
      // A file the browser opened but could not measure says so, instead of a grey button with no reason (F90).
      if (s.kind === 'video' ? !(s.seconds > 0) : !(s.w > 0 && s.h > 0)) s.failed = true;
      this.render();
    }, { once: true });
    media.addEventListener('error', () => { if (this.src === s) { s.failed = true; this.render(); } }, { once: true });
    const info = el('div', 'clean-note ups-info');
    box.replaceChildren(media, info);
    this.renderInfo();
  }

  renderInfo() {
    const s = this.src;
    const info = this.$('ups-picked').querySelector('.ups-info');
    if (!info) return;
    const name = keep(el('span', '', s.name || ''));
    const size = s.w && s.h ? ` ${s.w}x${s.h}` : '';
    info.replaceChildren(name, size, s.uploading ? el('span', '', ' Uploading…') : '');
  }

  // The upscaler, its option, the size it makes, the price and the Upscale button (the Plan page's yes panel look).
  renderMake() {
    const make = this.$('ups-make');
    const s = this.src;
    make.hidden = !s;
    if (!s) { make.replaceChildren(); return; }
    if (!this.key) { make.replaceChildren(el('div', 'ups-why', s.kind === 'video' ? "Rendr can't upscale videos yet" : "Rendr can't upscale images yet")); return; }
    const m = MODELS[this.key];
    const left = el('div');
    left.append(el('div', 'count', s.kind === 'video' ? 'Upscale this clip' : 'Upscale this image'));
    const settings = el('div', 'settings');
    const keys = this.upscalers(s.kind);
    settings.append(this.menuControl('Model', modelLabel(this.key, billingMode()), keys.map((k) => ({ value: k, label: modelLabel(k, billingMode()), hint: this.hint(k) })), this.key, (v) => { this.setModel(v); this.render(); }));
    if (m.option) {
      const seg = el('div', 'segmented ups-options');
      for (const v of m.values) {
        const b = btn(this.option[m.option] === v ? 'on' : '', m.option === 'factor' ? `${v}x` : OPTION_LABEL[v], () => { this.option = { [m.option]: v }; this.refused = null; this.render(); });
        b.dataset.value = v;
        seg.append(b);
      }
      // The buttons say what they choose: the size of a clip, or how many times bigger an image gets (F227).
      const grp = el('div', 'ups-size-group');
      grp.append(el('span', 'label', m.option === 'factor' ? 'Scale' : 'Size'), seg);
      settings.append(grp);
    }
    left.append(settings);
    const size = this.sizeLine();
    if (size) left.append(el('div', 'tip ups-size', size));

    const go = el('div', 'go');
    const why = this.refused || this.why();
    if (why) {
      go.append(el('div', 'ups-why', why));
    } else if (!this.ready() && !s.uploading) {
      // The file is being read, and the price waits for it (F90).
      go.append(el('div', 'tip', s.kind === 'video' ? 'Reading the clip…' : 'Reading the image…'));
    } else if (this.ready()) {
      const e = el('div', 'est'); e.id = 'ups-price';
      const st = this.settings();
      if (billingMode() === 'in_house') {
        // In house: one figure in Rendr Dollars, on no bill of the person's own.
        e.textContent = rdText(this.rd(this.key, st));
        e.append(el('small', '', 'Rendr Dollars'));
      } else {
        const credits = creditsPerTask(this.key, st);
        e.textContent = `About ${num(credits)} credits ($${creditsToUsd(credits).toFixed(2)})`;
        e.append(el('small', '', 'from your KIE balance'));
      }
      go.append(e);
    }
    const b = btn('pill-btn primary', this.busy ? 'Sending…' : 'Upscale', () => this.upscale());
    b.id = 'ups-go';
    b.disabled = Boolean(why) || !this.ready() || this.busy;
    go.append(b);
    make.replaceChildren(left, go);
  }

  // Ready to price and send: uploaded, and measured.
  ready() { const s = this.src; return Boolean(s && s.id && !s.uploading && (s.kind === 'video' ? s.seconds > 0 : s.w > 0 && s.h > 0)); }

  settings(key = this.key, option = this.option) {
    const s = this.src;
    return MODELS[key].kind === 'video' ? { ...option, duration: String(Math.ceil(s.seconds)) } : { ...option, source_w: s.w, source_h: s.h };
  }

  provider(key = this.key, option = this.option) { return pickProvider(key, this.settings(key, option), this.makers()); }

  // In house: what this file costs on an upscaler in Rendr Dollars, quoted as the server will store it.
  rd(key, st, option = this.option) { return taskQuote({ modelKey: key, settings: st, provider: this.provider(key, option), basis: 'priced' }).list_rd; }

  // Why this upscaler can't take the picked file, in the same words the server uses; null when it can.
  why() {
    const s = this.src; const m = MODELS[this.key];
    if (s.failed) return s.kind === 'video' ? "We could not play this clip. Pick a different clip. If it came from your Library, reload the page." : "We could not open this image. Pick a different image. If it came from your Library, reload the page.";
    const fit = upscaleFits(this.key, { kind: s.kind, mime: s.mime, bytes: s.bytes, seconds: s.seconds, w: s.w, h: s.h, settings: this.option });
    if (fit) return fit;
    // Every upscaler runs on KIE: with no KIE key the server refuses it in these words.
    const k = this.makers();
    if (!k.kie && this.ready()) return billingMode() === 'in_house' ? `${modelLabel(this.key, 'in_house')} isn't on Rendr yet. Pick another model` : `${m.label} runs on KIE. Add a KIE key under API keys`;
    return null;
  }

  // The Model menu's hint: what this file costs on that upscaler at its default option.
  hint(key) {
    if (!this.ready()) return '';
    const m = MODELS[key];
    const option = m.option ? { [m.option]: m.defaults[m.option] } : {};
    const st = this.settings(key, option);
    if (billingMode() === 'in_house') { const rd = this.rd(key, st, option); return Number.isFinite(rd) ? rdText(rd) : ''; }
    const c = creditsPerTask(key, st);
    return Number.isFinite(c) ? `${num(c)} credits` : '';
  }

  // "1080x1920 → 2160x3840" for an image or a Topaz clip, "→ fits 1080x1920" for KIE Video.
  sizeLine() {
    const s = this.src; const m = MODELS[this.key];
    if (!(s.w > 0 && s.h > 0)) return '';
    if (m.option === 'resolution') {
      const [a, b] = BOX[this.option.resolution];
      const [bw, bh] = s.h > s.w ? [b, a] : [a, b];
      return `${s.w}x${s.h} → fits ${bw}x${bh}`;
    }
    const f = Number(this.option.factor || 2);
    return `${s.w}x${s.h} → ${s.w * f}x${s.h * f}`;
  }

  async upscale() {
    const s = this.src;
    if (!this.ready() || this.busy) return;
    this.busy = true; this.render();
    try {
      const measured = s.kind === 'video' ? { seconds: s.seconds } : { w: s.w, h: s.h };
      const out = await api('POST', '/api/upscale', { model_key: this.key, settings: this.option, source: { type: s.type, id: s.id }, measured });
      this.feed.prepend(out.tasks);
      this.onCreated?.(out.tasks);
      // Sent: the file is cleared, so the same upscale can't be paid twice, and the new tile is brought into view (F85).
      this.src = null;
      toast('Sent. Your upscale is in the list below.');
      this.$('ups-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { this.refused = e.message; }
    this.busy = false; this.render();
  }

  // ---- The composer's menu, reused (as the Plan tab does) ----

  menuControl(...args) { return Composer.prototype.menuControl.apply(this, args); }
  closeMenus() {
    this.root.querySelectorAll('.control .menu').forEach((m) => { m.hidden = true; });
    this.root.querySelectorAll('.control > button[aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }
}
