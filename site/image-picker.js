// "Pick from your Library" wherever a reference image or photo goes in (the composer's references and frames, a Use as
// reference on a tile, the Plan tab's product and character photos, UGC's face and product, a brand's product photos):
// the person's own finished images and uploaded photos, newest first, 30 a page (GET /api/tasks?kind=image, the
// Library's own list, so only their own). A made image becomes a reference with POST /api/references/from-task (the
// connector's add_reference_from_clip path, refFromClip); an uploaded photo already is one.
import { api } from './api.js';

const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const baseType = (t) => String(t || '').split(';')[0].trim().toLowerCase();

// A tile the picker offers: a finished image still there, in a type a reference can be.
export const pickable = (t) => t.state === 'success' && !t.expired && t.kind === 'image' && Boolean(t.preview_url || t.full_url)
  && (!t.content_type || TYPES.includes(baseType(t.content_type)));
// A clip the picker offers when a frame is wanted (round 9, R5, brief M18: an uploaded video in the Library can be picked
// everywhere a clip can, and the Video composer's start frame takes its first frame): any finished clip still there.
export const clipPickable = (t) => t.state === 'success' && !t.expired && t.kind === 'video' && Boolean(t.preview_url || t.full_url);

// The first frame of a clip as a PNG file, drawn off the video in the browser, for the places that take a frame's bytes.
export function frameFileFromClip(t) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'auto';
    const fail = () => reject(new Error('That clip could not be read. Try again'));
    v.addEventListener('error', fail, { once: true });
    v.addEventListener('loadeddata', () => {
      try {
        const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext('2d').drawImage(v, 0, 0);
        c.toBlob((blob) => (blob ? resolve(new File([blob], `${(t.filename || `clip-${String(t.id).slice(0, 8)}`).replace(/\.[a-z0-9]+$/i, '')}-frame.png`, { type: 'image/png' })) : fail()), 'image/png');
      } catch { fail(); }
    }, { once: true });
    v.src = t.full_url || t.preview_url;
    v.currentTime = 0;
  });
}

// The reference a picked tile stands for: an uploaded photo is used as it is, a made image is copied into a new one.
export async function refFromTile(t) {
  if (t.type === 'upload') return { id: t.id, preview_url: t.preview_url };
  const { ref } = await api('POST', '/api/references/from-task', { task_id: t.id });
  return ref;
}

// The picked image as a file, for the places that take a photo's bytes (a plan's product photo and characters, a
// brand's photos), so each keeps its own checks.
export async function fileFromTile(t) {
  const res = await fetch(t.full_url || t.preview_url);
  if (!res.ok) throw new Error('That image could not be read. Try again');
  const blob = await res.blob();
  const type = TYPES.includes(baseType(t.content_type)) ? baseType(t.content_type) : baseType(blob.type);
  return new File([blob], t.filename || `image-${String(t.id).slice(0, 8)}.${EXT[type] || 'png'}`, { type });
}

let modal = null;
let open = null; // { resolve, max, picked: Map, cursor, gen }

function build() {
  modal = document.createElement('div');
  modal.className = 'modal-backdrop';
  modal.id = 'img-pick-modal';
  modal.hidden = true;
  modal.innerHTML = `<div class="modal edit-picker">
      <strong>Pick from your Library</strong>
      <p class="muted" id="img-pick-hint" hidden>Tap the images you want, then press Add.</p>
      <div class="pick-grid" id="img-pick-grid"></div>
      <button class="pill-btn ghost" id="img-pick-more" type="button" hidden>Load more</button>
      <div class="modal-actions"><button class="pill-btn ghost" id="img-pick-cancel" type="button">Cancel</button><button class="pill-btn primary" id="img-pick-add" type="button" hidden disabled>Add</button></div>
      <div class="msg" id="img-pick-msg"></div>
    </div>`;
  document.body.append(modal);
  const q = (id) => modal.querySelector(`#${id}`);
  q('img-pick-cancel').addEventListener('click', () => finish([]));
  q('img-pick-more').addEventListener('click', () => load(false));
  q('img-pick-add').addEventListener('click', () => { if (open?.picked.size) finish([...open.picked.values()]); });
  // A click on the dark area outside the box closes it, like the app's other pop-ups.
  modal.addEventListener('click', (e) => { if (e.target === modal) finish([]); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open && !modal.hidden) finish([]); });
}

function finish(tiles) {
  if (!open) return;
  const { resolve } = open;
  open = null;
  modal.hidden = true;
  resolve(tiles);
}

async function load(reset) {
  const st = open;
  if (!st) return;
  const q = (id) => modal.querySelector(`#${id}`);
  const grid = q('img-pick-grid');
  if (reset) { grid.replaceChildren(); st.cursor = null; q('img-pick-msg').textContent = ''; }
  const gen = (st.gen += 1);
  let items = []; let next = null;
  try {
    const params = new URLSearchParams({ kind: st.clips ? 'all' : 'image', order: 'new' });
    if (st.cursor) params.set('cursor', st.cursor);
    ({ items, next_cursor: next } = await api('GET', `/api/tasks?${params}`));
  } catch (e) { if (open === st && gen === st.gen) q('img-pick-msg').textContent = e.message; return; }
  if (open !== st || gen !== st.gen) return;
  st.cursor = next;
  q('img-pick-more').hidden = !next;
  for (const t of items.filter((x) => pickable(x) || (st.clips && clipPickable(x)))) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pick';
    b.dataset.id = t.id;
    b.append(t.kind === 'video' ? Object.assign(document.createElement('video'), { src: t.preview_url || t.full_url, muted: true, playsInline: true, preload: 'metadata' })
      : Object.assign(document.createElement('img'), { src: t.thumb_url || t.preview_url || t.full_url, alt: '', loading: 'lazy', decoding: 'async' }));
    if (t.type === 'upload' || t.kind === 'video') { const l = document.createElement('span'); l.className = 'pick-label'; l.textContent = t.kind === 'video' ? (t.type === 'upload' ? 'Uploaded video, first frame' : 'Clip, first frame') : 'Uploaded image'; b.append(l); }
    b.addEventListener('click', () => {
      if (st.max === 1) { finish([t]); return; }
      if (st.picked.has(t.id)) st.picked.delete(t.id); else st.picked.set(t.id, t);
      b.classList.toggle('on', st.picked.has(t.id));
      setAdd();
    });
    grid.append(b);
  }
  // Said only while nothing is shown, so it is gone once a later page brings images.
  q('img-pick-msg').textContent = grid.children.length ? '' : 'Nothing finished here yet.';
}

// The Add button says how many are picked, and waits until one is.
function setAdd() {
  const add = modal.querySelector('#img-pick-add');
  const n = open?.picked.size || 0;
  add.textContent = n === 0 ? 'Add' : n === 1 ? 'Add 1 image' : `Add ${n} images`;
  add.disabled = n === 0;
}

// Opens the picker. max 1: a click picks and closes. More: clicks pick several, and Add hands them back. Resolves with
// the picked tiles, or [] on Cancel.
// `clips` true offers the person's clips too (a frame is taken off one).
export function pickImages({ max = 1, clips = false } = {}) {
  if (!modal) build();
  if (open) finish([]);
  return new Promise((resolve) => {
    open = { resolve, max, clips, picked: new Map(), cursor: null, gen: 0 };
    modal.querySelector('#img-pick-add').hidden = max === 1;
    modal.querySelector('#img-pick-hint').hidden = max === 1;
    setAdd();
    modal.hidden = false;
    load(true);
  });
}
