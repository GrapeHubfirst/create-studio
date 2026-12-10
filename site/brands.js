// The Brands tab (PRD swipe-engine-brands §9.8; approved mockup 2026-11-14): a person's brands, each holding everything
// they have about it as text and files, plus its product photos. The tab only collects and shows: the person's own AI
// agent reads a brand with get_brand when a plan names it. #brands is the list, #brands/<id> a brand, and
// #brands/new/for/<plan id> and #brands/<id>/for/<plan id> the same pages opened from a plan's Add brand, with Back to
// your plan on top.
import { api } from './api.js';
import { getToken } from './auth.js';
import { toast } from './grid.js';
import { emptyState } from './reveal.js';
import { quoteAt } from './shared/quotes.js';
import { BRAND_LIMITS, PHOTO_NOTE, BROLL_TYPES, BROLL_NOTE } from './shared/brand-spec.js';
import { LIMITS } from './shared/edit-spec.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (cls, text, onClick) => { const b = el('button', cls, text); b.type = 'button'; if (onClick) b.addEventListener('click', onClick); return b; };
const img = (src, alt = '') => Object.assign(document.createElement('img'), { src, alt, loading: 'lazy' });
const n0 = (x) => Math.round(Number(x) || 0).toLocaleString('en-US');
const plural = (n, one, many = `${one}s`) => `${n0(n)} ${n === 1 ? one : many}`;
const FILE_TYPES = { pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown' };
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const UUID_RE = /^[0-9a-f-]{36}$/;
const UNDO_MS = 6500;
// The signed links change on every read, so the change signature leaves them out.
const sigOf = (v) => JSON.stringify(v, (k, x) => (k === 'preview_url' || k === 'photo_previews' ? undefined : x));

// One upload with a progress callback (plan.js xhr): the brand routes take a raw body with its type and file name.
async function send(url, file, type, onProgress) {
  const token = await getToken();
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    x.setRequestHeader('Authorization', `Bearer ${token}`);
    x.setRequestHeader('Content-Type', type);
    x.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => {
      let data = {}; try { data = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300) resolve(data); else reject(new Error(data.message || `Upload failed (${x.status})`));
    };
    x.onerror = () => reject(new Error('The upload stopped. Check your connection and try again'));
    x.send(file);
  });
}

// A B-roll clip over 95 MB goes up in 50 MB parts (plan.js sendParts): start, each part, then complete.
async function putPart(url, piece, token, onProgress) {
  const auth = await getToken();
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Authorization', `Bearer ${auth}`);
    x.setRequestHeader('X-Upload-Token', token);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => {
      let data = {}; try { data = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300) resolve(data); else reject(new Error(data.message || `Upload failed (${x.status})`));
    };
    x.onerror = () => reject(new Error('The upload stopped. Check your connection and try again'));
    x.send(piece);
  });
}
async function sendParts(base, file, type, onProgress) {
  const start = await api('POST', `${base}/uploads`, { name: file.name, type, size: file.size });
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
          const r = await putPart(`${base}/uploads/${n}`, piece, start.token, (p) => { sent[n - 1] = p * piece.size; onProgress(sent.reduce((a, b) => a + b, 0) / file.size); });
          parts[n - 1] = { part: r.part, etag: r.etag };
          break;
        } catch (e) { if (attempt >= 3) throw e; }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, start.parts) }, worker));
  return api('POST', `${base}/uploads/complete`, { token: start.token, parts });
}
const brollType = (f) => (BROLL_TYPES[f.type] ? f.type : /\.mp4$/i.test(f.name) ? 'video/mp4' : /\.mov$/i.test(f.name) ? 'video/quicktime' : null);

export class BrandsTab {
  constructor(root) {
    this.root = root;
    this.brandId = null;     // the open brand, or null on the list and the new page
    this.view = null;        // its last brand view
    this.sig = null;
    this.forPlan = null;     // {id, name, made} when opened from a plan's Add brand
    this.pasting = false;
    this.uploading = null;   // {text, part} while files or photos go up one after another
    this.hiddenBrands = new Set(); // deleted a moment ago, while Undo is still on screen
    this.hiddenFiles = new Set();
    this.hiddenPhotos = new Set();
    this.hiddenBroll = new Set();
    this.listSig = null;
    this.emptyDrawn = false;
    this.root.innerHTML = '<section class="plan-wrap" id="brands-page"></section>';
    this.box = this.root.querySelector('#brands-page');
    setInterval(() => this.tick(), 5000);
  }

  // ---- Where the tab opens ----

  async show(hash) {
    const parts = (hash || '').split('/');
    const forAt = parts.indexOf('for');
    const planId = forAt > 0 && UUID_RE.test(parts[forAt + 1] || '') ? parts[forAt + 1] : null;
    const id = parts[1];
    this.pasting = false;
    this.forPlan = null;
    if (planId) {
      try { const v = await api('GET', `/api/plans/${planId}`); this.forPlan = { id: planId, name: v.plan.name, made: Boolean(v.plan.plan_at) }; }
      catch { /* the plan is gone: the page opens on its own, with no way back to it */ }
    }
    if (id === 'new' && this.forPlan) return this.openNew();
    if (id && UUID_RE.test(id)) return this.openBrand(id);
    return this.openList();
  }

  hashFor(id) { return `#brands${id ? `/${id}` : ''}${this.forPlan ? `${id ? '' : '/new'}/for/${this.forPlan.id}` : ''}`; }

  // ---- The list ----

  async openList() {
    this.brandId = null; this.view = null; this.sig = null; this.forPlan = null;
    history.replaceState(null, '', '#brands');
    this.listSig = null; this.emptyDrawn = false;
    const bar = el('div', 'plan-bar');
    const form = el('form', 'edit-new');
    form.id = 'brands-new';
    const name = el('input', 'field');
    name.id = 'brands-new-name'; name.maxLength = BRAND_LIMITS.nameChars; name.placeholder = 'Name your new brand';
    const go = el('button', 'pill-btn primary', 'New brand'); go.type = 'submit';
    form.append(name, go);
    form.addEventListener('submit', (e) => { e.preventDefault(); this.create(name); });
    bar.append(el('p', 'plan-label', 'Your brands'), form);
    const empty = el('div', 'empty-note'); empty.id = 'brands-empty'; empty.hidden = true;
    const rows = el('div', 'brand-rows'); rows.id = 'brands-rows';
    this.box.replaceChildren(bar, empty, rows);
    await this.loadList(true);
  }

  async loadList(force = false) {
    let items;
    try { ({ items } = await api('GET', '/api/brands')); } catch (e) { toast(e.message); return; }
    if (this.brandId || !this.box.querySelector('#brands-rows')) return;
    items = items.filter((b) => !this.hiddenBrands.has(b.id));
    const sig = sigOf([items, [...this.hiddenBrands]]);
    if (!force && sig === this.listSig) return;
    this.listSig = sig;
    const empty = this.box.querySelector('#brands-empty');
    empty.hidden = items.length > 0;
    if (!items.length && !this.emptyDrawn) {
      this.emptyDrawn = true;
      emptyState(empty, 'No brands yet. Name one, then add everything you have about it and a product photo.', quoteAt(Math.floor(Math.random() * 1000)));
    }
    this.box.querySelector('#brands-rows').replaceChildren(...items.map((b) => this.row(b)));
  }

  // A brand row: its name, what it holds, up to 5 photo thumbs and Open. No photo is said in red, never blocked.
  row(b) {
    const r = el('div', 'brand-row');
    r.dataset.id = b.id;
    const info = el('div');
    const sub = el('div', 'sub', `${plural(b.files, 'file')} · ${n0(b.chars)} characters · `);
    if (b.photos) sub.append(plural(b.photos, 'product photo')); else sub.append(el('span', 'brand-bad', 'No product photo yet'));
    if (b.broll) sub.append(` · ${plural(b.broll, 'B-roll clip')}`);
    info.append(el('div', 'name', b.name), sub);
    const shots = el('div', 'brand-shots');
    for (const url of (b.photo_previews || []).slice(0, 5)) shots.append(img(url));
    const open = btn('pill-btn ghost', 'Open', (e) => { e.stopPropagation(); this.go(b.id); });
    r.append(info, shots, open);
    r.addEventListener('click', () => this.go(b.id));
    return r;
  }

  go(id) { this.openBrand(id); window.scrollTo({ top: 0 }); }

  async create(input) {
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    try {
      const b = await api('POST', '/api/brands', { name });
      input.value = '';
      this.openBrand(b.id);
    } catch (e) { toast(e.message); }
  }

  // ---- From a plan: the bar that leads back, and the new page that holds only the name ----

  backBar() {
    const bar = el('div', 'brand-back');
    bar.id = 'brand-back';
    const back = btn('pill-btn primary', 'Back to your plan', () => this.backToPlan());
    back.id = 'brand-back-go';
    bar.append(el('span', '', `Setting up this brand for your plan "${this.forPlan.name}".`), back);
    return bar;
  }

  // The plan gets the brand while its answers are still open; a plan made meanwhile keeps its own (409 plan_made).
  async backToPlan() {
    const plan = this.forPlan;
    if (this.brandId && !plan.made) {
      try { await api('PATCH', `/api/plans/${plan.id}`, { brand_id: this.brandId }); }
      catch (e) { if (e.status !== 409) { toast(e.message); return; } }
    }
    document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: `#plan/${plan.id}` } }));
  }

  openNew() {
    this.brandId = null; this.view = null; this.sig = null;
    history.replaceState(null, '', this.hashFor(null));
    const card = el('div', 'plan-card brand-new');
    const form = el('form', 'edit-new');
    form.id = 'brand-make';
    const name = el('input', 'field');
    name.id = 'brand-make-name'; name.maxLength = BRAND_LIMITS.nameChars; name.placeholder = 'Name your new brand';
    const go = el('button', 'pill-btn primary', 'Make brand'); go.type = 'submit';
    form.append(name, go);
    form.addEventListener('submit', (e) => { e.preventDefault(); this.create(name); });
    card.append(form);
    this.box.replaceChildren(this.backBar(), card);
    name.focus();
  }

  // ---- One brand ----

  async openBrand(id) {
    if (this.brandId !== id) { this.pasting = false; this.hiddenFiles.clear(); this.hiddenPhotos.clear(); this.hiddenBroll.clear(); }
    this.brandId = id; this.view = null; this.sig = null;
    history.replaceState(null, '', this.hashFor(id));
    this.box.replaceChildren();
    try { this.apply(await api('GET', `/api/brands/${id}`), true); } catch (e) { toast(e.message); this.openList(); }
  }

  apply(v, force = false) {
    if (!v?.brand || v.brand.id !== this.brandId) return;
    const sig = sigOf(v);
    const changed = force || sig !== this.sig;
    this.view = v; this.sig = sig;
    if (changed) { if (!force && this.busy()) this.pending = true; else this.render(); }
  }

  // A box being typed in: the poll waits so nothing is pulled out from under the person.
  busy() {
    const a = document.activeElement;
    return Boolean(a && this.root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName));
  }

  render() {
    if (!this.view) return;
    this.pending = false;
    const { brand } = this.view;
    const top = [];
    if (this.forPlan) top.push(this.backBar());
    else {
      const bar = el('div', 'plan-bar');
      const all = btn('link-btn', '‹ All brands', () => this.openList());
      all.id = 'brands-all';
      bar.append(all);
      top.push(bar);
    }
    const nameRow = el('div', 'brand-name');
    const name = el('input', 'field');
    name.id = 'brand-name'; name.value = brand.name; name.maxLength = BRAND_LIMITS.nameChars; name.setAttribute('aria-label', 'Brand name');
    name.addEventListener('change', () => this.rename(name));
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
    nameRow.append(name);
    const two = el('div', 'plan-two');
    two.append(this.filesCard(), this.photosCard());
    const foot = el('div', 'brand-foot');
    const del = btn('pill-btn ghost danger', 'Delete brand', () => this.deleteBrand());
    del.id = 'brand-delete';
    foot.append(del);
    this.box.replaceChildren(...top, nameRow, two, this.brollCard(), foot);
  }

  async rename(input) {
    const name = input.value.trim();
    if (name === this.view.brand.name) return;
    try { this.apply(await api('PATCH', `/api/brands/${this.brandId}`, { name }), true); }
    catch (e) { toast(e.message); input.value = this.view.brand.name; }
  }

  filesCard() {
    const card = el('div', 'plan-card');
    card.id = 'brand-files-card';
    const h = el('div', 'edit-head'); h.append(el('strong', '', 'Everything about this brand'), el('span', 'muted', 'PDF, TXT or MD, or paste text'));
    card.append(h, el('p', 'brand-note', 'Your products, your customers, avatars, angles, offers. However you have it sorted, drop it in.'));
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.pdf,.txt,.md,application/pdf,text/plain,text/markdown', hidden: true });
    input.id = 'brand-file-input';
    input.addEventListener('change', () => { const fs = [...input.files]; input.value = ''; this.uploadFiles(fs); });
    card.append(input);
    if (this.pasting) {
      const paste = el('div', 'brand-paste');
      const pname = el('input', 'field');
      pname.id = 'brand-paste-name'; pname.maxLength = BRAND_LIMITS.fileNameChars; pname.placeholder = 'Name, for example Offer notes';
      const area = el('textarea', 'field area');
      area.id = 'brand-paste'; area.rows = 8;
      const actions = el('div', 'edit-actions');
      actions.append(btn('pill-btn primary', 'Save text', () => this.pasteText(pname.value, area.value)), btn('pill-btn ghost', 'Cancel', () => { this.pasting = false; this.render(); }));
      paste.append(pname, area, actions);
      card.append(paste);
    } else {
      const drop = el('div', 'clean-drop plan-drop');
      drop.id = 'brand-drop';
      drop.append(el('p', '', 'Drop your files here'), btn('pill-btn primary', 'Upload files', () => input.click()),
        btn('link-btn', 'Paste text instead', () => { this.pasting = true; this.render(); this.root.querySelector('#brand-paste-name')?.focus(); }));
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); this.uploadFiles([...e.dataTransfer.files]); });
      card.append(drop);
    }
    if (this.uploading?.part === 'files') card.append(this.progressLine());
    const files = this.view.files.filter((f) => !this.hiddenFiles.has(f.id));
    if (files.length) {
      const list = el('div', 'brand-files');
      list.id = 'brand-files';
      list.append(...files.map((f) => this.fileRow(f)));
      card.append(list);
    }
    return card;
  }

  fileRow(f) {
    const row = el('div', 'plan-file');
    row.dataset.id = f.id;
    const info = el('div');
    const state = el('span', '', f.state === 'reading' ? 'Reading your PDF…' : f.state === 'failed' ? "Couldn't read this PDF. Paste its text instead."
      : f.kind === 'pasted' ? `${n0(f.chars)} characters · pasted` : `${n0(f.chars)} characters`);
    if (f.state === 'failed') state.className = 'bad';
    info.append(el('strong', '', f.name), state);
    const x = btn('link-btn brand-x', '×', () => this.deleteFile(f));
    x.setAttribute('aria-label', `Delete ${f.name}`);
    row.append(el('div', 'ic', f.kind === 'pasted' ? '¶' : f.kind.toUpperCase()), info, el('span', 'spacer'), x);
    return row;
  }

  photosCard() {
    const photos = this.view.photos.filter((p) => !this.hiddenPhotos.has(p.ref_id));
    const card = el('div', 'plan-card');
    card.id = 'brand-photos-card';
    const h = el('div', 'edit-head'); h.append(el('strong', '', 'Product photos'), el('span', 'muted', 'Required · PNG, JPG or WEBP'));
    card.append(h, el('p', 'brand-note', `Add at least one. Your AI agent uses it to show your real product. ${PHOTO_NOTE}`));
    if (!photos.length) {
      const bad = el('p', 'brand-note brand-bad', 'This brand has no product photo yet. Add one so your AI agent can show your real product.');
      bad.id = 'brand-no-photo';
      card.append(bad);
    }
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: PHOTO_TYPES.join(','), hidden: true });
    input.id = 'brand-photo-input';
    input.addEventListener('change', () => { const fs = [...input.files]; input.value = ''; this.uploadPhotos(fs); });
    // The same big drop as the files card (Christian, 2026-11-15: the small one read as unclear on where photos go).
    const drop = el('div', 'clean-drop plan-drop');
    drop.id = 'brand-photo-drop';
    drop.append(el('p', '', 'Drop your photos here'), btn('pill-btn primary', 'Upload photos', () => input.click()));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); this.uploadPhotos([...e.dataTransfer.files]); });
    card.append(input, drop);
    if (this.uploading?.part === 'photos') card.append(this.progressLine());
    if (photos.length) {
      const grid = el('div', 'brand-photos');
      grid.id = 'brand-photos';
      for (const p of photos) {
        const ph = el('div', 'brand-photo');
        ph.dataset.id = p.ref_id;
        ph.title = p.name;
        const x = btn('link-btn brand-x', '×', () => this.deletePhoto(p));
        x.setAttribute('aria-label', `Delete ${p.name}`);
        ph.append(img(p.preview_url, p.name), el('span', '', p.name), x);
        grid.append(ph);
      }
      card.append(grid);
    }
    return card;
  }

  // The brand's own B-roll (2026-11-17): video clips a swipe's AI agent can use in place of made clips.
  brollCard() {
    const clips = (this.view.broll || []).filter((r) => !this.hiddenBroll.has(r.broll_id));
    const card = el('div', 'plan-card brand-broll-card');
    card.id = 'brand-broll-card';
    const h = el('div', 'edit-head'); h.append(el('strong', '', 'B-roll'), el('span', 'muted', '(optional) · MP4 or MOV, up to 1 GB'));
    card.append(h, el('p', 'brand-note', BROLL_NOTE));
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: 'video/mp4,video/quicktime,.mp4,.mov', hidden: true });
    input.id = 'brand-broll-input';
    input.addEventListener('change', () => { const fs = [...input.files]; input.value = ''; this.uploadBroll(fs); });
    const drop = el('div', 'clean-drop plan-drop');
    drop.id = 'brand-broll-drop';
    drop.append(el('p', '', 'Drop your B-roll clips here'), btn('pill-btn primary', 'Upload B-roll', () => input.click()));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); this.uploadBroll([...e.dataTransfer.files]); });
    card.append(input, drop);
    if (this.uploading?.part === 'broll') card.append(this.progressLine());
    if (clips.length) {
      const grid = el('div', 'brand-broll');
      grid.id = 'brand-broll';
      for (const r of clips) {
        const tile = el('div', 'brand-clip');
        tile.dataset.id = r.broll_id;
        tile.title = r.name;
        const v = Object.assign(document.createElement('video'), { src: `${r.preview_url}#t=0.5`, muted: true, preload: 'metadata', playsInline: true, loop: true });
        tile.addEventListener('mouseenter', () => { v.play().catch(() => {}); });
        tile.addEventListener('mouseleave', () => { v.pause(); });
        const x = btn('link-btn brand-x', '×', () => this.deleteBroll(r));
        x.setAttribute('aria-label', `Delete ${r.name}`);
        tile.append(v, el('span', '', r.name), x);
        grid.append(tile);
      }
      card.append(grid);
    }
    return card;
  }

  async uploadBroll(files) {
    if (this.uploading) { toast('Wait for the upload to finish'); return; }
    const id = this.brandId;
    const base = `/api/brands/${id}/broll`;
    for (let i = 0; i < files.length; i += 1) {
      const f = files[i];
      const type = brollType(f);
      if (!type) { toast(`${f.name}: upload B-roll as an MP4 or MOV video`); continue; }
      if (f.size > BRAND_LIMITS.brollBytes) { toast(`${f.name}: B-roll clips can be up to 1 GB`); continue; }
      this.uploading = { part: 'broll', text: files.length > 1 ? `Uploading ${i + 1} of ${files.length}: ${f.name}` : `Uploading ${f.name}`, done: 0 };
      if (this.brandId === id) this.render();
      const progress = (p) => {
        this.uploading.done = p;
        const bar = this.root.querySelector('#brand-upload i');
        if (bar) bar.style.width = `${Math.round(p * 100)}%`;
      };
      try {
        const v = f.size > LIMITS.singleUploadBytes ? await sendParts(base, f, type, progress) : await send(base, f, type, progress);
        this.uploading = null;
        if (this.brandId === id) this.apply(v, true);
      } catch (e) { this.uploading = null; toast(e.message); if (this.brandId === id) this.render(); }
    }
    this.uploading = null;
  }

  deleteBroll(r) {
    const id = this.brandId;
    this.later(this.hiddenBroll, r.broll_id, r.name, async () => {
      const v = await api('POST', `/api/brands/${id}/broll/${r.broll_id}/delete`);
      if (this.brandId === id) this.apply(v);
    }, () => { if (this.brandId === id && this.view) this.render(); });
  }

  progressLine() {
    const wrap = el('div', 'brand-upload');
    wrap.id = 'brand-upload';
    const bar = el('i');
    bar.style.width = `${Math.round((this.uploading.done || 0) * 100)}%`;
    const line = el('span', 'progress-line'); line.append(bar);
    wrap.append(el('span', '', this.uploading.text), line);
    return wrap;
  }

  // ---- Uploads, one after another, each with its progress ----

  async uploadAll(part, files, route, typeOf) {
    if (this.uploading) { toast('Wait for the upload to finish'); return; }
    const id = this.brandId;
    for (let i = 0; i < files.length; i += 1) {
      const f = files[i];
      const type = typeOf(f);
      if (!type) continue;
      this.uploading = { part, text: files.length > 1 ? `Uploading ${i + 1} of ${files.length}: ${f.name}` : `Uploading ${f.name}`, done: 0 };
      if (this.brandId === id) this.render();
      try {
        const v = await send(`/api/brands/${id}/${route}`, f, type, (p) => {
          this.uploading.done = p;
          const bar = this.root.querySelector('#brand-upload i');
          if (bar) bar.style.width = `${Math.round(p * 100)}%`;
        });
        this.uploading = null;
        if (this.brandId === id) this.apply(v, true);
      } catch (e) { this.uploading = null; toast(e.message); if (this.brandId === id) this.render(); }
    }
    this.uploading = null;
  }

  uploadFiles(files) {
    return this.uploadAll('files', files, 'files', (f) => {
      const ext = f.name.split('.').pop().toLowerCase();
      const type = FILE_TYPES[ext];
      if (!type) { toast(`${f.name}: upload a PDF, TXT or MD file, or paste the text`); return null; }
      if (ext === 'pdf' && f.size > BRAND_LIMITS.pdfBytes) { toast(`${f.name}: PDFs can be up to 50 MB`); return null; }
      if (ext !== 'pdf' && f.size > BRAND_LIMITS.textBytes) { toast(`${f.name}: text files can be up to 25 MB`); return null; }
      return type;
    });
  }

  uploadPhotos(files) {
    return this.uploadAll('photos', files, 'photos', (f) => {
      if (!PHOTO_TYPES.includes(f.type)) { toast(`${f.name}: use PNG, JPG or WEBP images`); return null; }
      if (f.size > BRAND_LIMITS.photoBytes) { toast(`${f.name}: photos can be up to 20 MB`); return null; }
      return f.type;
    });
  }

  async pasteText(name, text) {
    if (!text.trim()) { toast('Paste your text first'); return; }
    try {
      const v = await api('POST', `/api/brands/${this.brandId}/files`, { name, text });
      this.pasting = false;
      this.apply(v, true);
    } catch (e) { toast(e.message); }
  }

  // ---- Deletes wait out the toast, so Undo needs no route (plan.js deleteCharacter) ----

  later(hidden, key, label, run, redraw) {
    hidden.add(key);
    redraw();
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      try { await run(); } catch (e) { toast(e.message); }
      hidden.delete(key);
    }, UNDO_MS);
    toast(`${label} deleted`, 'Undo', () => {
      undone = true; clearTimeout(timer);
      hidden.delete(key);
      redraw();
    });
  }

  deleteFile(f) {
    const id = this.brandId;
    this.later(this.hiddenFiles, f.id, f.name, async () => {
      const v = await api('POST', `/api/brands/${id}/files/${f.id}/delete`);
      if (this.brandId === id) this.apply(v);
    }, () => { if (this.brandId === id && this.view) this.render(); });
  }

  deletePhoto(p) {
    const id = this.brandId;
    this.later(this.hiddenPhotos, p.ref_id, p.name, async () => {
      const v = await api('POST', `/api/brands/${id}/photos/${p.ref_id}/delete`);
      if (this.brandId === id) this.apply(v);
    }, () => { if (this.brandId === id && this.view) this.render(); });
  }

  // The brand leaves the page at once: back to the list, or to the new page when it was opened from a plan.
  deleteBrand() {
    const { id, name } = this.view.brand;
    const plan = this.forPlan;
    this.later(this.hiddenBrands, id, name, async () => {
      await api('POST', `/api/brands/${id}/delete`);
      if (!this.brandId && !plan) this.loadList(true).catch(() => {});
    }, () => {
      if (this.brandId === id) { if (plan) this.openNew(); else this.openList(); }
      else if (!this.brandId && this.box.querySelector('#brands-rows')) this.loadList(true).catch(() => {});
    });
  }

  // ---- The poll: only while a PDF is being read ----

  tick() {
    if (document.hidden || this.root.hidden || !this.brandId || !this.view) return;
    if (this.pending && !this.busy()) this.render();
    if (this.uploading || !this.view.files.some((f) => f.state === 'reading')) return;
    const id = this.brandId;
    api('GET', `/api/brands/${id}`).then((v) => { if (this.brandId === id) this.apply(v); }).catch(() => {});
  }
}
