import { receiptNumber } from './logs/receipt-number.js';
// A grid of tiles: newest top-left to oldest bottom-right, infinite scroll, live status for pending tiles.
import { api } from './api.js';
import { MODELS } from './shared/models.js';
import { icon } from './icons.js';
import { marks, mark, onMarks } from './marks.js';
import { compareOrder, clipName, pickRange } from './shared/dashboard.js';
import { shortQuote, quoteAt, pickShort } from './shared/quotes.js';
import { revealQuote, emptyState, loadFailed } from './reveal.js';
import { uploadMeta, deletesBadge } from './shared/uploads.js';
import { waitLine } from './shared/waiting.js';
import { pickable } from './image-picker.js';
import { isLocked, lockTile, chargedText } from './usage-tab.js';
import { billingMode } from './billing-mode.js';
import { startDownload } from './download.js';
import { modelLabel, inHouseCost, rendrMessage } from './shared/rendr-words.js';
import { typicalSeconds, clock, barShare } from './shared/typical-seconds.js';

const DONE = ['success', 'failed'];
// What a toast says when its own action (Undo) or the trash's call did not go through (F92).
const DID_NOT_WORK = "That didn't work. Check your connection and try again.";

// Each tile is drawn at its result's real shape, so the whole image shows (justified rows, like Higgsfield).
const AR_KEY = 'cs_aspect';
let arCache = {};
try { arCache = JSON.parse(localStorage.getItem(AR_KEY) || '{}'); } catch {}
function rememberAspect(id, ar) {
  arCache[id] = Math.round(ar * 1000) / 1000;
  const keys = Object.keys(arCache);
  if (keys.length > 800) for (const k of keys.slice(0, keys.length - 800)) delete arCache[k];
  try { localStorage.setItem(AR_KEY, JSON.stringify(arCache)); } catch {}
}
// An audio tile: the song's cover (or a plain panel), its name, and a player for the MP3 itself.
function audioCard(t, model) {
  const card = document.createElement('div');
  card.className = 'audio-card';
  if (t.thumb_url) card.append(Object.assign(document.createElement('img'), { src: t.thumb_url, alt: '', loading: 'lazy', decoding: 'async' }));
  const name = document.createElement('span');
  name.className = 'audio-name';
  name.setAttribute('translate', 'no'); // the clip's name, which a user gave it
  name.textContent = t.label ? clipName(t) : `${model}${t.result_index === 1 ? ' v2' : ''}`;
  const player = Object.assign(document.createElement('audio'), { src: t.preview_url, controls: true, preload: 'none' });
  card.append(name, player);
  return card;
}

function aspectOf(t) {
  if (arCache[t.id]) return arCache[t.id];
  const m = /^(\d+):(\d+)$/.exec(t.aspect_ratio || '');
  return m ? Number(m[1]) / Number(m[2]) : 1;
}
function setAspect(el, ar) { el.style.setProperty('--ar', String(Math.min(4, Math.max(0.25, ar)))); }
// Typical seconds to finish, and the clock and bar drawn from them, shared with the Home chat's tiles (web/shared/typical-seconds.js).
const isUpscale = (t) => MODELS[t.model_key]?.family === 'upscale';
export { typicalSeconds };
const LABEL = { queued: 'Waiting to start', submitted: 'Sent to the model', generating: 'Making', copying: 'Saving' };

// A failure can carry a kie.ai address (the model's status page, worker/kie.js modelDown): it becomes a link that opens
// in a new tab, and the rest stays plain text.
export function fillWhy(node, msg) {
  const parts = String(msg || '').split(/(https:\/\/kie\.ai\/[\w./-]*[\w/])/);
  node.replaceChildren(...parts.map((p, i) => (i % 2
    ? Object.assign(document.createElement('a'), { href: p, target: '_blank', rel: 'noopener', textContent: p.replace('https://', '') })
    : p)));
  node.title = msg || '';
}

export class Feed {
  // mode 'view' is Admin's look at someone else's grid: open and download only.
  // onUseRef: Use as reference on a finished image in the Image tab and Library (web/image-picker.js).
  constructor(grid, sentinel, { onRecreate, onEmptyChange, onOpen, mode = 'feed', onRegenerate, onProject, onPickChange, sort = 'newest', tasksUrl = '/api/tasks', onUseRef } = {}) {
    Object.assign(this, { grid, sentinel, onRecreate, onEmptyChange, onOpen, mode, onRegenerate, onProject, onPickChange, sort, tasksUrl, onUseRef });
    this.selecting = false;    // Dashboard "Select": a click picks a clip instead of opening it
    this.picked = new Set();   // picked clip ids, kept across First versions and Regenerated
    this.anchor = null;        // the last clip clicked, where a shift or cmd click's range starts
    this.tiles = new Map();
    this.query = null;
    this.cursor = null;
    this.loading = false;
    this.gen = 0;
    this.submitting = new Set();
    this.quoted = new Set();   // tiles whose quote has already built in, so a redraw doesn't replay it
    this.quotes = new Map();   // tile id -> its line while being made: random, kept across redraws until it finishes
    this.batches = [];         // batches made here, for the batch-ready toast
    onMarks(() => this.paintMarks());
    new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) this.more(); }, { rootMargin: '600px' }).observe(sentinel);
    setInterval(() => this.poll(), 3000);
    setInterval(() => this.tick(), 1000);
  }

  async load(query) {
    this.query = query; this.cursor = null; this.gen += 1;
    this.tiles.clear(); this.grid.replaceChildren();
    await this.more(true);
  }

  async more(first = false) {
    // A load for an older filter never blocks a load for the current one.
    if ((this.loading && this.loadingGen === this.gen) || (!first && !this.cursor)) return;
    this.loading = true;
    const gen = this.gen;
    this.loadingGen = gen;
    try {
      const q = new URLSearchParams({ kind: this.query.kind, order: this.query.order });
      if (this.query.source) q.set('source', this.query.source);
      if (this.query.upscale) q.set('upscale', '1'); // the Upscale tab's own results
      if (this.cursor) q.set('cursor', this.cursor);
      const page = await api('GET', `${this.tasksUrl}?${q}`);
      if (gen !== this.gen) return;
      for (const t of page.items) this.upsert(t, 'append');
      this.cursor = page.next_cursor;
      if (first) this.onEmptyChange?.(this.tiles.size === 0);
      if (first && !this.tiles.size && this.onEmptyChange == null) {
        const box = document.createElement('div');
        box.className = 'empty-note';
        this.grid.replaceChildren(box);
        emptyState(box, 'Nothing here yet.', quoteAt(Math.floor(Math.random() * 1000)));
      }
    } finally { if (gen === this.loadingGen) this.loading = false; }
  }

  // Dashboard mode: one project's first versions or redos, all at once, newest or in script order. Picks stay when
  // switching between the two pages of the same project, and are dropped for another project.
  async loadProject(projectId, page) {
    if (this.project?.id !== projectId) this.setSelecting(false);
    this.anchor = null;
    this.project = { id: projectId, page }; this.gen += 1; this.sig = null;
    this.tiles.clear(); this.grid.replaceChildren();
    await this.refreshProject();
  }

  async refreshProject() {
    if (!this.project) return;
    const gen = this.gen;
    const data = await api('GET', `/api/projects/${this.project.id}/tiles?page=${this.project.page}`);
    if (gen !== this.gen) return;
    this.onProject?.(data.project);
    const items = this.sort === 'order' ? [...data.items].sort(compareOrder) : data.items;
    const sig = items.map((t) => `${t.id}:${t.regen ? t.regen.note : '-'}`).join('|');
    if (sig === this.sig) return;
    this.sig = sig;
    this.tiles.clear(); this.grid.replaceChildren();
    for (const t of items) this.upsert(t, 'append');
    this.onEmptyChange?.(items.length === 0);
  }

  setSort(sort) { this.sort = sort; this.sig = null; return this.refreshProject(); }

  // Fresh random lines for the tiles being made, each different from the others and from tiles already being made.
  assignQuotes(tiles) {
    const todo = tiles.filter((t) => !DONE.includes(t.state) && !this.quotes.has(t.id));
    if (!todo.length) return;
    const inUse = new Set([...this.quotes].filter(([id]) => this.tiles.has(id)).map(([, q]) => q));
    pickShort(todo.length, inUse).forEach((q, i) => this.quotes.set(todo[i].id, q));
  }

  prepend(tiles) {
    this.assignQuotes(tiles);
    this.grid.querySelector('.empty-note')?.remove(); // a first tile takes the place of "Nothing here yet."
    if (tiles.length && !tiles.every((t) => t.type === 'upload')) this.batches.push({ ids: new Set(tiles.map((t) => t.id)), n: tiles.length, failed: 0, kind: tiles[0].kind, audio: tiles[0].model_key?.startsWith('eleven') ? 'voice' : 'song' });
    for (const t of [...tiles].reverse()) this.upsert(t, 'prepend');
    this.onEmptyChange?.(false);
    this.submitQueued(tiles);
  }

  upsert(t, where) {
    const known = this.tiles.get(t.id);
    if (known && known.data.state === t.state && known.data.attempt === t.attempt && !!known.data.preview_url === !!t.preview_url) { known.data = t; return; }
    const el = this.render(t);
    // A tile that finishes while on screen develops in; tiles loaded already finished just appear.
    if (known && t.state === 'success' && known.data.state !== 'success') el.classList.add('reveal');
    if (known) known.el.replaceWith(el);
    else if (where === 'prepend') this.grid.prepend(el);
    else this.grid.append(el);
    this.tiles.set(t.id, { data: t, el });
    if (DONE.includes(t.state)) { this.quotes.delete(t.id); this.settleBatch(t); }
  }

  // A song's second version, which the status poll brings with its first: placed right after it.
  insertTwin(t) {
    const el = this.render(t);
    el.classList.add('reveal');
    this.tiles.get(t.twin_of).el.after(el);
    this.tiles.set(t.id, { data: t, el });
  }

  // When every tile of a batch made here has finished: "4 images ready." with a short line from the quote bank.
  settleBatch(t) {
    for (const b of this.batches) {
      if (!b.ids.delete(t.id)) continue;
      if (t.state === 'failed') b.failed += 1;
      if (b.ids.size) continue;
      this.batches = this.batches.filter((x) => x !== b);
      const ok = b.n - b.failed;
      const noun = b.kind === 'audio' ? (b.audio === 'voice' ? (b.n === 1 ? 'voiceover' : 'voiceovers') : (b.n === 1 ? 'song' : 'songs'))
        : b.kind === 'video' ? (b.n === 1 ? 'video' : 'videos') : (b.n === 1 ? 'image' : 'images');
      if (ok) toast(b.failed ? `${ok} of ${b.n} ${noun} ready.` : `${b.n} ${noun} ready.`, null, null, { quote: shortQuote(Math.floor(Math.random() * 1000)) });
    }
  }

  // "Last downloaded" pill at the top and "Last viewed" in the middle, on at most one tile each.
  paintMarks() { for (const { el, data } of this.tiles.values()) this.paintMark(el, data.id); }

  paintMark(el, id) {
    for (const [kind, label, cls] of [['downloaded', 'Last downloaded', 'badge-downloaded'], ['viewed', 'Last viewed', 'badge-viewed']]) {
      const on = marks[kind] === id && el.dataset.state === 'success';
      el.classList.toggle(`is-last-${kind}`, on);
      let b = el.querySelector(`.${cls}`);
      if (on && !b) { b = document.createElement('span'); b.className = `tile-badge ${cls}`; b.innerHTML = `<i></i>${label}`; el.append(b); }
      if (!on && b) b.remove();
    }
  }

  // "Waiting for your AI agent" on a dashboard tile with an open regenerate request; on hover, the note, then the one
  // line every waiting box has: their AI is listening and this starts by itself, or what to type in the AI chat
  // (web/shared/waiting.js, D-86).
  paintRegen(el, t) {
    if (!t.regen) return;
    const b = document.createElement('span');
    b.className = 'tile-badge badge-regen';
    b.innerHTML = '<i></i>Waiting for your AI agent';
    b.title = t.regen.note ? `${t.regen.note}\n\n${waitLine()}` : waitLine();
    el.append(b);
  }

  // What the bin says. On the Image, Video, Audio and Upscale tabs (they load with source app) it only takes the clip off
  // the tab, as Clear all does, so it stays in Library, its project and its plan. In Library it deletes it (F9).
  offTab(t) { return this.query?.source === 'app' && t.type !== 'upload'; }
  binLabel(t) { return this.offTab(t) ? 'Remove from here' : 'Delete'; }

  // Trash icon: the tile goes now, undo for a few seconds. A failed call puts it back and says so (F92).
  async hide(t) {
    const entry = this.tiles.get(t.id);
    if (!entry) return;
    const { el } = entry;
    const next = el.nextSibling;
    el.remove(); this.tiles.delete(t.id);
    const offTab = this.offTab(t);
    const base = t.type === 'upload' ? `/api/references/${t.id}` : `/api/tasks/${t.id}`;
    const putBack = () => {
      if (next && next.parentNode === this.grid) this.grid.insertBefore(el, next); else this.grid.append(el);
      this.tiles.set(t.id, entry);
    };
    let ok = true;
    try {
      if (!offTab) await api('POST', `${base}/hide`);
      else ok = Boolean((await api('POST', '/api/tasks/clear', { kind: t.kind, ids: [t.id] })).ids?.length);
    } catch { putBack(); toast(DID_NOT_WORK, null, null, { error: true }); return; }
    if (!ok) { putBack(); return; }
    toast(offTab ? "Removed from here. It's still in your Library." : 'Deleted', 'Undo', async () => {
      await (offTab ? api('POST', '/api/tasks/unhide-many', { ids: [t.id] }) : api('POST', `${base}/unhide`));
      putBack();
    });
  }

  // The bin on a Dashboard clip (the owner, 2026-12-07): the clip leaves this project at once and Undo puts it back. Its
  // file is never deleted: it stays in Library. A failed call puts the tile back and says so, like hide().
  async leaveProject(t) {
    const entry = this.tiles.get(t.id);
    const pid = t.project_id;
    if (!entry || !pid) return;
    const { el } = entry;
    const next = el.nextSibling;
    el.remove(); this.tiles.delete(t.id);
    const putBack = () => {
      if (next && next.parentNode === this.grid) this.grid.insertBefore(el, next); else this.grid.append(el);
      this.tiles.set(t.id, entry);
    };
    let gone;
    try { gone = await api('POST', `/api/projects/${pid}/clips/${t.id}/remove`); } catch { putBack(); toast(DID_NOT_WORK, null, null, { error: true }); return; }
    toast("Removed from this project. It's still in your Library.", 'Undo', async () => {
      await api('POST', `/api/projects/${pid}/clips/${t.id}/restore`, { label: gone.label, source: gone.source, plan_ids: gone.plan_ids });
      putBack();
    });
  }

  // ---- Picking clips on a Dashboard project (the owner, 2026-11-10) ----
  // Select turns picking on; Cancel (or Esc) turns it off and drops the picks.
  setSelecting(on) {
    this.selecting = on;
    if (!on) { this.picked.clear(); this.anchor = null; }
    this.grid.classList.toggle('selecting', on);
    this.paintPicks();
    this.onPickChange?.();
  }

  // A plain click flips one clip. Shift, Cmd or Ctrl picks every clip from the last one clicked to this one (the owner
  // asked for Cmd to range too), and starts picking without pressing Select first.
  pick(id, range) {
    if (!this.selecting) { this.selecting = true; this.grid.classList.add('selecting'); }
    if (range) for (const x of pickRange(this.finished().map((t) => t.id), this.anchor, id)) this.picked.add(x);
    else if (this.picked.has(id)) this.picked.delete(id);
    else this.picked.add(id);
    this.anchor = id;
    this.paintPicks();
    this.onPickChange?.();
  }

  // Cmd/Ctrl+A: every finished clip on this page.
  pickAll() {
    if (!this.selecting) { this.selecting = true; this.grid.classList.add('selecting'); }
    for (const t of this.finished()) this.picked.add(t.id);
    this.paintPicks();
    this.onPickChange?.();
  }

  paintPicks() { for (const { el, data } of this.tiles.values()) el.classList.toggle('picked', this.picked.has(data.id)); }

  // Finished, unexpired tiles in the order they appear on screen (for the viewer's arrows).
  finished() {
    return [...this.grid.querySelectorAll('.tile[data-state="success"]')].map((el) => this.tiles.get(el.dataset.id)?.data).filter((t) => t && !t.expired);
  }

  async submitQueued(tiles) {
    for (const t of tiles.filter((x) => x.state === 'queued' && !this.submitting.has(x.id))) {
      this.submitting.add(t.id);
      try { this.upsert(await api('POST', `/api/tasks/${t.id}/submit`)); } catch (e) { console.warn(e.message); }
      finally { this.submitting.delete(t.id); }
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  async poll() {
    if (document.hidden || this.mode === 'view') return;
    const pending = [...this.tiles.values()].filter((x) => !DONE.includes(x.data.state)).map((x) => x.data.id).slice(0, 30);
    if (!pending.length) return;
    try {
      const { items } = await api('GET', `/api/tasks/status?ids=${pending.join(',')}`);
      for (const t of items) {
        if (this.tiles.has(t.id)) this.upsert(t);
        else if (t.twin_of && this.tiles.has(t.twin_of)) this.insertTwin(t);
      }
      this.submitQueued(items);
    } catch (e) { console.warn(e.message); }
  }

  tick() {
    for (const { data, el } of this.tiles.values()) {
      if (DONE.includes(data.state)) continue;
      const secs = Math.max(0, Math.round((Date.now() - Date.parse(data.created_at)) / 1000));
      const typical = typicalSeconds(data);
      const s = el.querySelector('.elapsed'); if (s) s.textContent = clock(secs);
      const bar = el.querySelector('.progress i'); if (bar) bar.style.transform = `scaleX(${barShare(secs, typical)})`;
    }
  }

  render(t) {
    const node = this.renderMedia(t);
    if (t.generation_number) node.append(receiptNumber(t.generation_number));
    return node;
  }

  renderMedia(t) {
    const el = document.createElement('div');
    el.className = t.kind === 'audio' ? 'tile audio' : 'tile';
    el.dataset.id = t.id;
    setAspect(el, aspectOf(t));
    el.dataset.state = t.state;
    const model = modelLabel(t.model_key, billingMode());
    const bin = this.binLabel(t);
    if (t.state === 'success' && t.expired) {
      el.classList.add('expired');
      // In a feed an expired tile can be taken off the tab like any other: a quiet Remove under the text (F230).
      const removeBtn = () => { const b = document.createElement('button'); b.className = 'pill-btn ghost remove-expired'; b.style.marginTop = '10px'; b.textContent = bin; b.addEventListener('click', () => this.hide(t)); return b; };
      if (this.mode === 'view' || (isUpscale(t) && this.mode !== 'dashboard')) {
        el.innerHTML = '<div>Deleted after 30 days</div>';
        if (this.mode === 'feed') el.firstChild.append(document.createElement('br'), removeBtn());
        return el;
      }
      const word = this.mode === 'dashboard' ? 'Regenerate' : 'Recreate';
      el.innerHTML = `<div>Deleted after 30 days<br><button class="pill-btn ghost" style="margin-top:10px">${icon('recreate')} ${word}</button></div>`;
      el.querySelector('button').addEventListener('click', () => (this.mode === 'dashboard' ? this.onRegenerate?.(t) : this.onRecreate?.(t)));
      if (this.mode === 'feed') el.firstChild.append(' ', removeBtn());
      this.paintRegen(el, t);
      return el;
    }
    if (t.state === 'success') {
      const media = t.kind === 'audio' ? audioCard(t, model) : t.kind === 'video'
        ? Object.assign(document.createElement('video'), { src: t.preview_url, muted: true, loop: true, playsInline: true, preload: 'metadata' })
        : Object.assign(document.createElement('img'), { src: t.preview_url, alt: t.type === 'upload' ? t.filename || 'Your photo' : `${model} result`, loading: 'lazy', decoding: 'async' });
      el.append(media);
      const measure = () => {
        const w = media.naturalWidth || media.videoWidth; const h = media.naturalHeight || media.videoHeight;
        if (w && h && Math.abs(w / h - aspectOf(t)) > 0.01) { rememberAspect(t.id, w / h); setAspect(el, w / h); }
      };
      if (t.kind !== 'audio') media.addEventListener(t.kind === 'video' ? 'loadedmetadata' : 'load', measure, { once: true });
      if (t.kind === 'video') {
        el.addEventListener('mouseenter', () => media.play().catch(() => {}));
        el.addEventListener('mouseleave', () => { media.pause(); media.currentTime = 0; });
      }
      const overlay = document.createElement('div');
      overlay.className = 'overlay';
      if (t.type === 'upload') {
        // The customer's own photo: Download, and in their own Library the trash; nothing to recreate.
        overlay.innerHTML = `<a class="icon-btn download" href="${t.download_url}" download title="Download" aria-label="Download">${icon('download')}</a>
          ${this.mode === 'feed' && t.kind !== 'video' ? `<button class="icon-btn trash" title="${bin}" aria-label="${bin}">${icon('trash')}</button>` : ''}
          <span class="meta"></span>`;
        // An uploaded video has no trash yet: it has no row to hide, and it is deleted with every upload after 30 days.
        overlay.querySelector('.meta').textContent = uploadMeta(t);
        overlay.querySelector('.trash')?.addEventListener('click', () => this.hide(t));
        const days = deletesBadge(t.deletes_in_days);
        if (days) { const b = document.createElement('span'); b.className = 'tile-badge badge-deletes'; b.innerHTML = '<i></i>'; b.append(days); el.append(b); }
      } else if (this.mode === 'dashboard') {
        overlay.innerHTML = `<a class="icon-btn download" href="${t.download_url}" download title="Download" aria-label="Download">${icon('download')}</a>
          <button class="icon-btn trash" title="Remove from this project" aria-label="Remove from this project">${icon('trash')}</button>
          <button class="pill-btn recreate" title="Ask your AI agent to make this clip again">${icon('recreate')} Regenerate</button>
          <span class="meta"></span>`;
        overlay.querySelector('.trash').addEventListener('click', () => this.leaveProject(t));
        overlay.querySelector('.meta').setAttribute('translate', 'no'); // the clip's name and model
        overlay.querySelector('.meta').textContent = `${clipName(t)} · ${model}`;
        overlay.querySelector('.recreate').addEventListener('click', () => this.onRegenerate?.(t));
      } else if (this.mode === 'view') {
        overlay.innerHTML = `<a class="icon-btn download" href="${t.download_url}" download title="Download" aria-label="Download">${icon('download')}</a>
          <span class="meta"></span>`;
        overlay.querySelector('.meta').setAttribute('translate', 'no');
        overlay.querySelector('.meta').textContent = t.label ? `${clipName(t)} · ${model}` : model;
      } else {
        overlay.innerHTML = `<a class="icon-btn download" href="${t.download_url}" download title="Download" aria-label="Download">${icon('download')}</a>
          <button class="icon-btn trash" title="${bin}" aria-label="${bin}">${icon('trash')}</button>
          <button class="pill-btn recreate" title="Bring back this prompt and its settings">${icon('recreate')} Recreate</button>
          <span class="meta">${model}</span>`;
        overlay.querySelector('.recreate').addEventListener('click', () => this.onRecreate?.(t));
        overlay.querySelector('.trash').addEventListener('click', () => this.hide(t));
      }
      // A clip brought in from another tool has nothing to recreate or regenerate here, and an upscale has no prompt to
      // bring back (it is made again from the Upscale tab).
      if (t.imported || isUpscale(t)) overlay.querySelector('.recreate')?.remove();
      // Use as reference: the image goes into the Image tab's reference images, without a download and an upload.
      if (this.onUseRef && this.mode === 'feed' && pickable(t)) {
        const use = document.createElement('button');
        use.className = 'icon-btn use-ref'; use.title = 'Use as reference'; use.setAttribute('aria-label', 'Use as reference'); use.innerHTML = icon('image');
        use.addEventListener('click', () => this.onUseRef(t));
        overlay.append(use);
      }
      if (t.type !== 'upload') overlay.querySelector('.download').addEventListener('click', (e) => { e.preventDefault(); runDownload(e.currentTarget.href, () => { if (this.mode !== 'view') mark('downloaded', t.id); }); });
      el.append(overlay);
      // Made after an in-house tab that didn't go through: locked until it is paid (web/usage-tab.js, D-213).
      if (t.type !== 'upload' && isLocked(t)) lockTile(el, overlay.querySelector('.download'));
      if (this.mode === 'dashboard') {
        const pickMark = document.createElement('span');
        pickMark.className = 'pick-mark'; pickMark.setAttribute('aria-hidden', 'true');
        el.append(pickMark);
        el.classList.toggle('picked', this.picked.has(t.id));
        // A shift click would otherwise highlight the page's text.
        el.addEventListener('mousedown', (e) => { if (e.shiftKey) e.preventDefault(); });
      }
      el.addEventListener('click', (e) => {
        const range = e.shiftKey || e.metaKey || e.ctrlKey;
        if (this.mode === 'dashboard' && (this.selecting || range)) { e.preventDefault(); this.pick(t.id, range); return; }
        if (e.target.closest('a, button, audio')) return;
        this.onOpen?.(this.tiles.get(t.id)?.data || t, () => this.finished());
      });
      if (this.mode !== 'view') this.paintMark(el, t.id);
      this.paintRegen(el, t);
      return el;
    }
    if (t.state === 'failed') {
      el.classList.add('failed');
      if (this.mode === 'view') {
        el.innerHTML = '<strong>Did not finish</strong><div class="why"></div>';
        fillWhy(el.querySelector('.why'), t.fail_msg);
        return el;
      }
      // In-house work shows the R$ charged, R$0.00 for a failure (contract C9); own keys show what the provider took. An
      // in-house member never reads credits, even on a clip made on their own key before Rendr paid for their work.
      const charged = chargedText(t) ? `Charged ${chargedText(t)}` : billingMode() === 'in_house' ? inHouseCost(t) : t.provider === 'openai' ? (t.cost_usd ? `Charged $${t.cost_usd.toFixed(3)}` : 'Not charged') : (t.credits_consumed ? `Charged ${t.credits_consumed} credits` : 'Not charged');
      el.innerHTML = `<strong>Did not finish</strong><div class="why"></div><div>${charged}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="pill-btn ghost retry">Retry</button><button class="pill-btn ghost recreate-f">${icon('recreate')} ${this.mode === 'dashboard' ? 'Regenerate' : 'Recreate'}</button></div>`;
      fillWhy(el.querySelector('.why'), t.fail_msg);
      // On the Dashboard the two buttons read alike, so one line says how they differ (F103).
      if (this.mode === 'dashboard' && !isUpscale(t)) el.append(Object.assign(document.createElement('p'), { className: 'muted fail-hint', textContent: 'Retry runs the same prompt again now. Regenerate asks your AI agent, and you can add changes.' }));
      if (isUpscale(t)) el.querySelector('.recreate-f').remove();
      el.querySelector('.retry').addEventListener('click', async (e) => {
        e.target.disabled = true;
        try { const nt = await api('POST', `/api/tasks/${t.id}/retry`); this.upsert(nt); this.submitQueued([nt]); }
        catch (err) {
          e.target.disabled = false;
          // The clip's own reason stays; the refusal gets its own line under it (F204).
          let m = el.querySelector('.retry-msg');
          if (!m) { m = document.createElement('div'); m.className = 'msg retry-msg'; el.querySelector('.why').after(m); }
          m.textContent = err.message;
        }
      });
      el.querySelector('.recreate-f')?.addEventListener('click', () => (this.mode === 'dashboard' ? this.onRegenerate?.(t) : this.onRecreate?.(t)));
      if (this.mode === 'dashboard') {
        if (t.label) el.querySelector('strong').textContent = `${clipName(t)} did not finish`;
        this.paintRegen(el, t);
        return el;
      }
      const trash = document.createElement('button');
      trash.className = 'icon-btn trash'; trash.title = bin; trash.setAttribute('aria-label', bin); trash.innerHTML = icon('trash');
      trash.addEventListener('click', () => this.hide(t));
      el.append(trash);
      return el;
    }
    // Being made: what it is, a short line from the quote bank (built in once per tile), a timer and a platinum bar.
    el.classList.add('pending');
    el.innerHTML = `<div class="mk-top"></div><div class="qq"></div><div class="st"><span>${LABEL[t.state] || 'Working'} · <span class="elapsed">0:00</span></span><span>${t.attempt > 1 ? 'Retry' : ''}</span></div><div class="progress"><i></i></div>`;
    el.querySelector('.mk-top').setAttribute('translate', 'no'); // the clip's name and model
    el.querySelector('.mk-top').textContent = t.label ? `${clipName(t)} · ${model}` : model;
    if (!this.quotes.has(t.id)) this.assignQuotes([t]);
    // The line builds in once, then a light band keeps crossing it until the tile is done (reveal.js).
    revealQuote(el.querySelector('.qq'), this.quotes.get(t.id), { animate: !this.quoted.has(t.id), loop: true });
    this.quoted.add(t.id);
    const secs = Math.max(0, Math.round((Date.now() - Date.parse(t.created_at)) / 1000));
    el.querySelector('.elapsed').textContent = clock(secs);
    el.querySelector('.progress i').style.transform = `scaleX(${barShare(secs, typicalSeconds(t))})`;
    return el;
  }
}

let toastTimer = null;
// One #toast: while an Undo is showing, any later message waits its turn instead of erasing it (F98).
let undoShowing = false;
const toastQueue = [];
// A short message at the bottom, with an optional action (Undo). With `quote`, it is the batch-ready toast: a platinum
// dot, the message, and a short line from the quote bank.
// Every Download is served cleaned (worker/files.js serveClean), so the click can say so, once the file is really coming.
export const DOWNLOADED = 'Download started. AI tags removed.';
// A file over the cleaner's size cap still downloads, with its AI tags, and says so.
export const DOWNLOADED_KEPT_TAGS = 'Download started. This file is too big to remove the AI tags on download. Use the Clean tab.';
export const DOWNLOAD_FAILED = 'The download did not start. Try again.';
// A Download click: the success toast only after the route says the file is coming, an error toast when it is not.
// onStarted runs once it started; successToast replaces the plain toast (the earn one) when the tags were removed.
export function runDownload(href, onStarted, successToast = () => toast(DOWNLOADED)) {
  return startDownload(href, {
    onStarted: (keptTags) => { onStarted?.(); if (keptTags) toast(DOWNLOADED_KEPT_TAGS); else successToast(); },
    onFailed: (message) => toast(message || DOWNLOAD_FAILED, null, null, { error: true }),
  });
}
// The same, for a customer downloading a finished ad: the affiliate offer rides on it (web/earn.js downloadToast).
export const EARN_TOAST = 'Downloaded. AI tags removed. Know someone who needs ads like this? Send your link and get 35% for life.';

export function toast(message, actionLabel, onAction, { quote, onShow, error = false } = {}) {
  // Waits only while that Undo toast is really on screen (a page that dropped it starts fresh).
  if (undoShowing && document.getElementById('toast')?.hidden === false) { toastQueue.push([message, actionLabel, onAction, { quote, onShow, error }]); return; }
  // An in-house member never reads a provider's name, in any toast (F205).
  if (billingMode() === 'in_house') message = rendrMessage(message);
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); el.hidden = true; document.body.append(el); }
  el.innerHTML = '<span class="dot plat" hidden></span><span class="t-main"></span><span class="t-q" hidden></span><button class="pill-btn ghost"></button>';
  const [dot, main, q, btn] = el.children;
  main.textContent = message;
  // A failure wears the error dot and stays up longer, so it is not mistaken for a success or missed (F201).
  el.classList.toggle('err', error);
  if (error) dot.hidden = false;
  if (quote) { dot.hidden = false; q.hidden = false; revealQuote(q, quote); }
  btn.textContent = actionLabel || '';
  btn.hidden = !actionLabel;
  const mine = Boolean(actionLabel);
  undoShowing = mine;
  let gone = false;
  const hide = () => {
    if (gone) return;
    gone = true;
    el.classList.remove('in');
    setTimeout(() => { if (!el.classList.contains('in')) el.hidden = true; }, 260);
    if (mine) { undoShowing = false; if (toastQueue.length) toast(...toastQueue.shift()); }
  };
  btn.addEventListener('click', async () => { hide(); clearTimeout(toastTimer); try { await onAction(); } catch { toast(DID_NOT_WORK, actionLabel, onAction, { error: true }); } }, { once: true });
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('in'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, quote ? 4000 : error ? 10000 : 6000);
  try { onShow?.(); } catch { /* a start hook never breaks the message */ }
}

// The Dashboard's project cards: newest activity first, refreshed while visible.
export class ProjectList {
  constructor(el, emptyEl, { onOpen }) {
    Object.assign(this, { el, emptyEl, onOpen });
    this.sig = null;
    this.examplesOnly = false; // Hide brands is on: the Worker sends only what is shown, and the empty state says so.
  }

  // Opening the Dashboard: a failed read says why and offers Try again; the next good read draws the cards or the empty note.
  open(retry) {
    // The first read shows 6 placeholder cards, so the page is never a bare title over nothing (F202). A later open does not.
    if (this.sig === null) {
      this.emptyEl.hidden = true;
      this.el.setAttribute('aria-busy', 'true');
      this.el.replaceChildren(...Array.from({ length: 6 }, () => { const s = document.createElement('div'); s.className = 'project-card plan-skel'; s.innerHTML = '<i class="cover"></i><i class="row"></i>'; return s; }));
    }
    return this.load(true)
      .catch((e) => { this.sig = null; this.emptyKey = undefined; this.el.replaceChildren(); loadFailed(this.emptyEl, e.message, retry); })
      .finally(() => this.el.removeAttribute('aria-busy'));
  }

  async load(force = false) {
    const { items } = await api('GET', '/api/projects');
    const sig = JSON.stringify(items.map((p) => [p.id, p.name, p.first_count, p.redo_count, p.pending_count, p.waiting_count, p.cover?.id]));
    if (!force && sig === this.sig) return;
    this.sig = sig;
    this.emptyEl.hidden = items.length > 0;
    if (!items.length && this.emptyKey !== this.examplesOnly) {
      this.emptyKey = this.examplesOnly;
      emptyState(this.emptyEl, this.examplesOnly ? 'Brands are hidden. Projects with "example" in the name, and anything made since you turned it on, show here.' : 'No projects yet. Make your first ad to start one.', quoteAt(Math.floor(Math.random() * 1000)));
      // The one main button on an empty Dashboard (F203); the Brands are hidden note keeps none.
      if (!this.examplesOnly) {
        const go = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-btn primary', textContent: 'Make your first ad' });
        go.addEventListener('click', () => document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: '#plan' } })));
        this.emptyEl.append(go);
      }
    }
    this.el.replaceChildren(...items.map((p) => this.card(p)));
  }

  card(p) {
    const el = document.createElement('button');
    el.className = 'project-card';
    el.dataset.id = p.id;
    const cover = document.createElement('div');
    cover.className = 'cover';
    if (p.cover?.preview_url) {
      const media = p.cover.kind === 'video'
        ? Object.assign(document.createElement('video'), { src: p.cover.preview_url, muted: true, playsInline: true, preload: 'metadata' })
        : Object.assign(document.createElement('img'), { src: p.cover.preview_url, alt: '', loading: 'lazy', decoding: 'async' });
      cover.append(media);
    }
    if (p.waiting_count) {
      const b = document.createElement('span');
      b.className = 'tile-badge badge-regen';
      b.innerHTML = '<i></i>';
      b.append(`${p.waiting_count} waiting for your AI agent`);
      cover.append(b);
    }
    const info = document.createElement('div');
    info.className = 'info';
    const parts = [`${p.first_count} ${p.first_count === 1 ? 'clip' : 'clips'}`];
    if (p.redo_count) parts.push(`${p.redo_count} regenerated`);
    if (p.pending_count) parts.push(`${p.pending_count} generating`);
    const date = new Date(p.last_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    info.innerHTML = '<span class="name"></span><span class="sub"></span><span class="sub"></span>';
    info.children[0].setAttribute('translate', 'no'); // the project's name, which a user gave it
    info.children[0].textContent = p.name;
    info.children[1].textContent = parts.join(' · ');
    info.children[2].textContent = date;
    el.append(cover, info);
    el.addEventListener('click', () => this.onOpen(p));
    return el;
  }
}
