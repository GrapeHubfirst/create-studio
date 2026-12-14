// The Realistic UGC tab (state _admin/prds/ultra-realistic-ugc/state.md, slice 4). Page by page
// like the Plan tab, each page saying what to upload and what to do (Christian, 2026-11-28): the video (then the
// consent pop-up, before anything else happens), the face, the product, the script, the quote and the yes, and the
// finished ad. The run itself is worker/ugc.js; it goes on its own after the yes, so the person can leave the page.
import { api, guardGuest } from './api.js';
import { getToken } from './auth.js';
import { toast } from './grid.js';
import { keep } from './shared/i18n-core.js';
import { pickImages, refFromTile } from './image-picker.js';
import { UGC_STARTER_MONTH, UGC_MAX_CLIPS, UGC_RUNNING, UGC_CLIP_RESOLUTIONS, clipSeconds, lineSeconds } from './shared/ugc-spec.js';
import { LIMITS } from './shared/edit-spec.js';
import { costText, usdText } from './shared/models.js';
import { rdText } from './shared/pricing.js';
import { billingMode } from './billing-mode.js';
import { rendrMessage } from './shared/rendr-words.js';
import { pronounceBar } from './pronounce.js';

// The steps that spend credits: an ad in one of them can't be deleted until it finishes.
const PAID_STEPS = UGC_RUNNING.filter((s) => s !== 'prepping');

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (cls, text, onClick) => { const b = el('button', cls, text); b.type = 'button'; if (onClick) b.addEventListener('click', onClick); return b; };

// Where to find a face photo or a UGC video when the person has none (Christian, 2026-12-02): a search on a site where
// people post them, opened in a new tab. The face search is for real-looking photos of anyone, taken straight on in
// natural light, as the Face page asks.
export const FACE_SEARCH_URL = 'https://www.pinterest.com/search/pins/?q=natural%20light%20selfie%20portrait';
export const UGC_SEARCH_URL = 'https://www.tiktok.com/search?q=ugc';
// `big`: the filled main button (Get UGC and Get a face picture, Christian 2026-12-03); otherwise the quiet one.
const findOn = (label, href, line, big = false) => {
  const box = el('div', 'ugc-find');
  box.append(Object.assign(el('a', big ? 'pill-btn primary ugc-find-go' : 'pill-btn ghost', label), { href, target: '_blank', rel: 'noopener' }), el('span', 'clean-note', line));
  return box;
};
const VIDEO_TYPES = ['video/mp4', 'video/quicktime'];
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

// The photo as a real PNG, JPG or WEBP. A file can be named .jpg and hold another format (an AVIF saved from a web
// page, 2026-12-01), and KIE refuses those when the clip is made, after the swap is paid for. Its first bytes say what
// it really is; anything else is redrawn as a JPG here, where the browser can read it.
const UNREADABLE_PHOTO = 'This photo\'s format can\'t be used. Save it as a PNG or JPG and try again.';
async function realPhoto(f) {
  const b = new Uint8Array(await f.slice(0, 12).arrayBuffer());
  const is = (bytes, at = 0) => bytes.every((x, i) => b[at + i] === x);
  if (is([0x89, 0x50, 0x4e, 0x47]) || is([0xff, 0xd8, 0xff]) || (is([0x52, 0x49, 0x46, 0x46]) && is([0x57, 0x45, 0x42, 0x50], 8))) return f;
  let bmp;
  try { bmp = await createImageBitmap(f); } catch { throw new Error(UNREADABLE_PHOTO); }
  const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0);
  const jpg = await new Promise((done) => c.toBlob(done, 'image/jpeg', 0.92));
  if (!jpg) throw new Error(UNREADABLE_PHOTO);
  return new File([jpg], f.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' });
}

const videoType = (f) => f.type || (/\.mov$/i.test(f.name) ? 'video/quicktime' : /\.mp4$/i.test(f.name) ? 'video/mp4' : '');

const WRITE_ONE = 'Write at least one line to go on.';
const PAGES = ['video', 'face', 'product', 'script', 'make', 'ad'];
const LABELS = { video: 'Video', face: 'Face', product: 'Product', script: 'Script', make: 'Make it', ad: 'Your ad' };
const STATUS = {
  uploaded: 'Waiting for the video', prepping: 'Getting the video ready', ready: 'Ready to make', swapping: 'Swapping the face',
  cutting: 'Cutting the real clip', generating: 'Making the clips', joining: 'Putting the ad together', done: 'Done', stopped: 'Stopped', failed: 'Failed',
};
const RUN_STEPS = [['swapping', 'Putting their face on the video'], ['cutting', 'Adding their real voice'], ['generating', 'Making the new clips'], ['joining', 'Finishing your ad']];
// What each resolution gives and costs (F72), so the price change on a click has a reason.
const RES_ABOUT = { '480p': 'Softer picture. Costs the least.', '720p': 'Clear picture. Costs more than 480p.', '1080p': 'Sharpest picture. Costs the most.' };

export const mountUgc = (root, opts) => new UgcTab(root, opts);

export class UgcTab {
  // offer(): the Pro offer, for a Starter who has made this month's 3.
  constructor(root, { offer = () => {} } = {}) {
    this.root = root;
    this.offer = offer;
    this.run = null;      // the open run, as the server answers it
    this.page = 'video';
    this.busy = false;
    this.timer = null;
  }

  async show() {
    const id = (location.hash.match(/^#ugc\/([0-9a-f-]{36})/) || [])[1];
    if (id) await this.open(id); else await this.list();
  }

  stopPolling() { clearTimeout(this.timer); this.timer = null; }

  poll() {
    this.stopPolling();
    const r = this.run;
    if (!r || !(r.status === 'prepping' || UGC_RUNNING.includes(r.status))) return;
    this.timer = setTimeout(async () => {
      if (this.root.hidden || !this.run || this.run.id !== r.id) return;
      try { this.run = await api('GET', `/api/ugc/${r.id}`); } catch { /* try again next time */ }
      if (this.run.status !== 'prepping') this.waitSince = null;
      // The page moves on by itself once the video is ready: say so, once, so it is not a surprise (F76).
      if (this.page === 'video' && this.run.status === 'ready') { this.page = 'face'; toast('Your video is ready. Next, add the new face.'); }
      this.render();
    }, r.status === 'prepping' ? 2500 : 5000);
  }

  // ---- The list of runs ----

  async list() {
    this.stopPolling();
    this.run = null;
    // The list's own address, so a reload comes back here (it kept #plan when opened from Plan, 2026-11-28).
    if (location.hash !== '#ugc') history.replaceState(null, '', '#ugc');
    let data = { runs: [], left: null };
    try { data = await api('GET', '/api/ugc'); } catch (e) { toast(e.message, null, null, { error: true }); }
    const intro = el('div', 'ugc-intro'); // plain words under the page header, not a card inside the panel (round 7, W11)
    intro.append(
      el('p', 'plan-text', 'Turn a real UGC video into your own ad. You upload a video of someone talking to their phone, a new face and your product. Rendr swaps the face, keeps the real person\'s look, room and voice, and makes new clips of them saying your script with your product in their hand.'),
      el('p', 'muted', data.left == null ? 'Unlimited on your plan.' : `${data.left} of ${UGC_STARTER_MONTH} left this month on Starter.`),
    );
    const make = el('div', 'ugc-new');
    const name = Object.assign(el('input', 'field'), { placeholder: 'Name this ad (for example: Smooche foundation)', maxLength: 120 });
    name.id = 'ugc-new-name';
    make.append(name, btn('pill-btn primary', 'Start a new ad', () => this.create(name.value)));
    const rows = el('div', 'ugc-runs');
    for (const r of data.runs) {
      const card = el('div', 'plan-card ugc-run');
      const open = btn('ugc-run-open', '', () => this.open(r.id));
      const st = el('span', 'muted ugc-status', STATUS[r.status] || r.status);
      st.dataset.status = r.status;
      open.append(keep(el('strong', '', r.name || 'Untitled ad')), st);
      card.append(open);
      if (!PAID_STEPS.includes(r.status)) card.append(btn('pill-btn ghost ugc-run-del', 'Delete', () => this.remove(r)));
      rows.append(card);
    }
    if (!data.runs.length) rows.append(el('p', 'muted', 'Your ads will show here.'));
    this.root.replaceChildren(intro, make, rows);
  }

  // Deletes one ad after a yes. An ad in its paid steps can't be deleted until it finishes.
  async remove(r) {
    if (!confirm(`Delete "${r.name || 'Untitled ad'}"? This can't be undone.`)) return;
    try {
      await api('DELETE', `/api/ugc/${r.id}`);
      toast('Ad deleted');
      this.list();
    } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  async create(name) {
    try {
      this.run = await api('POST', '/api/ugc', { name: String(name || '').trim(), mode: 'new' });
      this.go('video');
    } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  async open(id) {
    this.brands = null;   // read again, so a brand added or changed in the Brands tab meanwhile shows here
    this.brandPhotos = {};
    try {
      this.run = await api('GET', `/api/ugc/${id}`);
    } catch (e) { toast(e.message, null, null, { error: true }); return this.list(); }
    const r = this.run;
    this.page = r.final ? 'ad' : r.approved_at ? 'ad' : r.status === 'ready' ? (r.script?.clips?.some((c) => c.says) ? 'make' : r.product_ref_id || r.script?.no_product ? 'script' : r.face_ref_id ? 'product' : 'face') : 'video';
    this.render();
  }

  go(page) { this.page = page; this.render(); }

  reached(page) {
    const r = this.run;
    if (!r) return false;
    if (page === 'video') return true;
    if (page === 'ad') return Boolean(r.approved_at);
    if (r.approved_at) return false;
    return r.status === 'ready';
  }

  // ---- One run ----

  render() {
    const r = this.run;
    if (!r) return this.list();
    if (location.hash !== `#ugc/${r.id}`) history.replaceState(null, '', `#ugc/${r.id}`);
    const head = el('div', 'plan-head');
    head.append(btn('pill-btn ghost back', '‹ All ads', () => this.list()), keep(el('h2', 'plan-title', r.name || 'Untitled ad')), el('span', 'spacer'));
    if (r.unlock_url) head.append(Object.assign(el('a', 'pill-btn primary', 'Unlock edit'), { href: r.unlock_url, target: '_blank', rel: 'noopener' }));
    if (!PAID_STEPS.includes(r.status)) head.append(btn('pill-btn ghost', 'Delete', () => this.remove(r)));
    const bar = el('div', 'plan-progress big');
    const at = PAGES.indexOf(this.page);
    PAGES.forEach((p, i) => {
      const s = btn(`s${i < at ? ' done' : ''}${p === this.page ? ' now' : ''}`, '', () => this.go(p));
      s.append(el('i'), el('span', '', LABELS[p]));
      if (!this.reached(p)) s.disabled = true;
      if (p === this.page) s.setAttribute('aria-current', 'step');
      bar.append(s);
    });
    const body = { video: () => this.videoPage(), face: () => this.facePage(), product: () => this.productPage(), script: () => this.scriptPage(), make: () => this.makePage(), ad: () => this.adPage() }[this.page]();
    this.root.replaceChildren(head, bar, ...[].concat(body));
    this.poll();
    if (r.consent_needed && this.page === 'video' && !this.consentShown) { this.consentShown = true; this.askConsent(); }
  }

  // The directions at the top of every page: what this page is for and what to do, in plain sentences.
  directions(title, lines) {
    const card = el('div', 'plan-card ugc-directions');
    card.append(el('strong', 'ugc-dir-title', title));
    const list = el('ol', 'ugc-dir-list');
    for (const l of lines) list.append(el('li', '', l));
    card.append(list);
    return card;
  }

  // The Next button, and when it is grey a plain line saying what is missing (F68). row.update(ok, why) turns it on or
  // off in place, after a save, without drawing the page again.
  next(label, page, ok = true, why = '') {
    const row = el('div', 'ugc-next');
    const note = el('p', 'muted ugc-next-why', ok ? '' : why);
    note.hidden = ok;
    const b = btn('pill-btn primary', label, () => this.go(page));
    b.disabled = !ok;
    row.append(note, b);
    row.update = (now, because = '') => { b.disabled = !now; note.textContent = now ? '' : because; note.hidden = now; };
    return row;
  }

  // A failed run can't be run again (worker/ugc.js has no retry), so its main button starts a new ad with the same name
  // and opens its Video page (F5).
  startOver(label) {
    const name = this.run.name;
    const row = el('div', 'ugc-next');
    const b = btn('pill-btn primary', label, async () => { b.disabled = true; await this.create(name); b.disabled = false; });
    row.append(b);
    return row;
  }

  // ---- Page 1: the video, then the consent pop-up ----

  videoPage() {
    const r = this.run;
    const out = [this.directions('Upload a real UGC video', [
      'Use a video of one person talking to their phone, like a TikTok or a Reel.',
      `MP4 or MOV, up to ${LIMITS.uploadCapText}. You confirm you have consent to use it.`,
    ])];
    const card = el('div', 'plan-card ugc-upload');
    if (r.source_url) {
      const v = Object.assign(el('video', 'ugc-preview'), { src: r.source_url, controls: true, playsInline: true, preload: 'metadata' });
      card.append(v);
    }
    const locked = r.status !== 'uploaded' || r.approved_at;
    if (!locked) {
      const drop = el('div', 'clean-drop ugc-drop');
      const file = Object.assign(document.createElement('input'), { type: 'file', accept: 'video/mp4,video/quicktime,.mov,.mp4', hidden: true });
      file.addEventListener('change', () => { const [f] = file.files; file.value = ''; if (f) this.uploadVideo(f); });
      drop.append(el('p', '', r.source ? 'Replace the video' : 'Drop the video here'), btn(r.source ? 'pill-btn ghost' : 'pill-btn primary', r.source ? 'Pick another video' : 'Pick a video', () => file.click()), file);
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const [f] = e.dataTransfer.files; if (f) this.uploadVideo(f); });
      // The video from its link (home_chat_revamp 6.2): one TikTok, Instagram, YouTube or Ads Library video, fetched by the server.
      const link = el('input', 'field'); link.id = 'ugc-link'; link.type = 'url'; link.maxLength = 500; link.placeholder = 'Paste its link (TikTok, Instagram, YouTube or Meta Ads Library)';
      const get = btn('pill-btn primary', 'Get the video', () => this.videoFromLink(link.value)); get.id = 'ugc-link-get';
      link.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.videoFromLink(link.value); } });
      const row = el('div', 'swipe-start-link ugc-link'); row.append(link, get);
      card.append(row, drop, findOn('Get UGC', UGC_SEARCH_URL, 'Paste its link, or upload the video', true));
    }
    if (this.uploading != null) {
      card.append(this.waitSteps([['Uploading the video', 'now', 'ugc-upbar', this.uploading], ['Confirm you have consent', 'next'], ['Get the video ready', 'next']]));
    } else if (r.consent_needed) {
      const need = el('div', 'ugc-wait');
      need.append(el('p', '', 'Confirm that you have consent to use this video to go on.'), btn('pill-btn primary', 'Confirm consent', () => this.askConsent()));
      card.append(need);
    } else if (r.status === 'prepping') {
      // The box has the video once its job is recorded: before that it is starting up and copying the video in.
      const onBox = Boolean(r.prep?.jobs?.prep);
      card.append(this.waitSteps([
        ['Uploaded the video', 'done'], ['Confirmed consent', 'done'],
        ['Starting the video tools', onBox ? 'done' : 'now'],
        ['Reading their words and finding the clean stopping points', onBox ? 'now' : 'next'],
      ], 'Usually under a minute. This page moves on by itself when it is ready.'));
    } else if (r.status === 'failed' && !r.approved_at) {
      // Preparation runs on Rendr's own box and nothing paid starts before Make my ad, so nothing was charged.
      card.append(el('p', 'msg', `The video could not be prepared: ${r.fail_msg || 'try another video'}`),
        el('p', 'muted', 'Nothing was charged. Try again with this video or a different one.'));
    }
    out.push(card);
    if (r.status === 'ready') out.push(this.next('Next: the face', 'face'));
    else if (r.status === 'failed' && !r.approved_at) out.push(this.startOver('Try again'));
    return out;
  }

  // The video goes up with a bar: one request up to one request's size, over that in parts (home_chat_revamp 6.3). The
  // render box is woken first, before any byte leaves (5.8).
  async uploadVideo(f) {
    const type = videoType(f);
    if (!VIDEO_TYPES.includes(type)) { toast('Use an MP4 or MOV video'); return; }
    if (f.size > LIMITS.uploadBytes) { toast(`Videos can be up to ${LIMITS.uploadCapText}`); return; }
    if (this.busy) return;
    this.busy = true;
    this.warm();
    this.uploading = 0;
    this.render();
    try {
      const base = `/api/ugc/${this.run.id}`;
      this.run = f.size > LIMITS.singleUploadBytes ? await sendSourceParts(base, f, type, (p) => this.showUpload(p)) : await sendSource(`${base}/source`, f, type, (p) => this.showUpload(p));
      this.uploading = null;
      this.consentShown = true;
      this.render();
      this.askConsent();   // the pop-up comes up right after the upload (Christian, 2026-11-28)
    } catch (e) { this.uploading = null; this.render(); toast(e.message, null, null, { error: true }); } finally { this.busy = false; }
  }

  // The video from its link: the server fetches it and keeps it as an upload, then the consent pop-up comes up as after an
  // upload. The render box is woken first, as for a file. A link that fails shows its one line; nothing is retried.
  async videoFromLink(url) {
    const link = String(url || '').trim();
    if (!link) { toast('Paste the video\'s link first'); this.root.querySelector('#ugc-link')?.focus(); return; }
    if (this.busy) return;
    this.busy = true;
    this.warm();
    this.uploading = 0;
    this.render();
    try {
      this.run = await api('POST', `/api/ugc/${this.run.id}/link`, { url: link });
      this.uploading = null;
      this.consentShown = true;
      this.render();
      this.askConsent();
    } catch (e) { this.uploading = null; this.render(); toast(e.message, null, null, { error: true }); } finally { this.busy = false; }
  }

  // Wakes the render box while the video uploads and the consent pop-up is open, so the preparation starts at once.
  warm() { if (this.run) api('POST', `/api/ugc/${this.run.id}/warm`).catch(() => {}); }

  // The upload bar moves in place, without drawing the whole page again.
  showUpload(p) {
    this.uploading = p;
    const bar = this.root.querySelector('.ugc-upbar b');
    const pct = this.root.querySelector('.ugc-uppct');
    if (bar) bar.style.transform = `scaleX(${Math.max(0.02, p)})`;
    if (pct) pct.textContent = `${Math.round(p * 100)}%`;
  }

  askConsent() {
    const r = this.run;
    if (!r?.consent_needed) return;
    this.warm();
    const back = el('div', 'modal-backdrop');
    const box = el('div', 'modal ugc-consent');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.append(el('strong', '', 'Do you have consent to use this video?'),
      el('p', 'plan-text', 'Only use a video you own, or one whose creator and the person in it gave you permission. Their face is swapped, but their body, voice and room stay in your ad.'));
    const label = el('label', 'ugc-check');
    const check = Object.assign(document.createElement('input'), { type: 'checkbox' });
    label.append(check, el('span', '', r.consent_text));
    const actions = el('div', 'modal-actions');
    const ok = btn('pill-btn primary', 'Confirm', async () => {
      ok.disabled = true;
      try {
        this.run = await api('POST', `/api/ugc/${r.id}/consent`, { confirmed: true });
        back.remove();
        this.render();
      } catch (e) { toast(e.message, null, null, { error: true }); ok.disabled = false; }
    });
    ok.disabled = true;
    check.addEventListener('change', () => { ok.disabled = !check.checked; });
    actions.append(btn('pill-btn ghost', 'Not now', () => back.remove()), ok);
    box.append(label, actions);
    back.append(box);
    document.body.append(back);
    check.focus();
  }

  // ---- Page 2: the face ----

  facePage() {
    const r = this.run;
    const out = [this.directions('Add the new face', [
      'Upload a sharp photo of the face your ad will show, taken straight on.',
    ])];
    const card = this.photoCard('face_ref_id', r.face_url, 'Pick a face photo', true);
    card.append(findOn('Get a face picture', FACE_SEARCH_URL, 'No photo handy? Find one on Pinterest, save it, then upload it here.', true));
    out.push(card);
    out.push(this.next('Next: your product', 'product', Boolean(r.face_ref_id), 'Add a face photo to go on.'));
    return out;
  }

  // `fill`: the first pick button is the filled one while there is no photo yet (Christian, 2026-12-07: the search and
  // the upload buttons on the Video and Face pages are both filled).
  photoCard(field, url, label, fill = false) {
    const card = el('div', 'plan-card ugc-photo');
    if (this.run[field]) card.append(el('p', 'muted', 'Photo added.'));
    if (url) card.append(Object.assign(el('img', 'ugc-thumb'), { src: url, alt: '' }));
    const file = Object.assign(document.createElement('input'), { type: 'file', accept: PHOTO_TYPES.join(','), hidden: true });
    file.addEventListener('change', () => { const [f] = file.files; file.value = ''; if (f) this.uploadPhoto(field, f); });
    card.append(btn(fill && !this.run[field] ? 'pill-btn primary' : 'pill-btn ghost', this.run[field] ? 'Pick another photo' : label, () => file.click()), btn('pill-btn ghost', 'Pick from your Library', () => this.libraryPhoto(field)), file, el('span', 'clean-note', 'PNG, JPG or WEBP.'));
    return card;
  }

  // One of the person's own images as this photo (web/image-picker.js), with no download and upload.
  async libraryPhoto(field) {
    const [t] = await pickImages();
    if (!t) return;
    try {
      const ref = await refFromTile(t);
      this.run = { ...this.run, ...(await api('PATCH', `/api/ugc/${this.run.id}`, { [field]: ref.id })) };
      this.render();
    } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  async uploadPhoto(field, f) {
    if (!PHOTO_TYPES.includes(f.type)) { toast('Use a PNG, JPG or WEBP photo'); return; }
    try {
      f = await realPhoto(f);
      const { ref } = await api('POST', '/api/references', f, { contentType: f.type });
      this.run = { ...this.run, ...(await api('PATCH', `/api/ugc/${this.run.id}`, { [field]: ref.id })) };
      this.render();
    } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  // ---- Page 3: the product ----

  productPage() {
    const r = this.run;
    const none = Boolean(r.script?.no_product);
    // The directions follow the blocks below, top to bottom (F71).
    const out = [this.directions('Add your product', none ? [
      'Pick what you sell.',
      'Type the name of what you sell and one line on what it does. The name is needed.',
    ] : [
      'Pick what you sell. If you pick a brand, its photo, name and what it does fill in for you.',
      'Add a clear photo of the product on its own, with the label facing the camera. They hold it in the clip that shows it.',
      'Type the product\'s name and one line on what it does. The name is needed.',
    ])];
    out.push(this.sellChoice(none), this.brandCard(none));
    if (!none) {
      const brand = this.brandFor(r.brand_id);
      if (brand?.photos?.length > 1) out.push(this.brandShots(brand));
      out.push(this.photoCard('product_ref_id', r.product_url, 'Pick a product photo'));
    }
    const card = el('div', 'plan-card ugc-fields');
    const name = Object.assign(el('input', 'field'), { value: r.script?.product_name || '', placeholder: 'Product name (for example: Smooche Color Changing Foundation)', maxLength: 80 });
    const about = Object.assign(el('input', 'field'), { value: r.script?.product_about || '', placeholder: 'What it does in one line (for example: shifts to match your exact skin tone)', maxLength: 300 });
    // Next waits for the photo (a physical product) and for the name; it reads the saved run, so a brand's name counts.
    const missing = () => (!none && !this.run.product_ref_id ? 'Add a product photo to go on.' : !this.run.script?.product_name ? 'Type the product name to go on.' : '');
    const row = this.next('Next: the script', 'script', !missing(), missing());
    const save = () => this.saveScript({ product_name: name.value.trim(), product_about: about.value.trim() }).then(() => row.update(!missing(), missing()));
    name.addEventListener('change', save);
    about.addEventListener('change', save);
    const h1 = el('div', 'edit-head'); h1.append(el('strong', '', 'Product name'), el('span', 'muted', '(needed)'));
    const h2 = el('div', 'edit-head'); h2.append(el('strong', '', 'What it does'), el('span', 'muted', '(optional)'));
    card.append(h1, name, h2, about);
    out.push(card);
    out.push(row);
    return out;
  }

  // What they sell: a product people can hold, or no physical product (an app, a service, a course), which skips the
  // product photo and keeps their hands empty in every clip (2026-12-02).
  sellChoice(none) {
    const card = el('div', 'plan-card ugc-choice');
    card.append(el('strong', '', 'What do you sell?'));
    const list = el('div', 'ugc-options');
    for (const [value, name, about] of [
      [false, 'A physical product', 'They hold it in their hand in the clip that shows it.'],
      [true, 'No physical product', 'An app, a service, a course or anything else they can\'t hold. No product photo needed.'],
    ]) {
      const b = btn('ugc-option', '', () => { if (value !== none) this.saveScript({ no_product: value }).then(() => this.render()); });
      b.classList.toggle('on', value === none);
      b.setAttribute('aria-pressed', String(value === none));
      const head = el('span', 'ugc-option-head');
      head.append(el('span', 'ugc-option-name', name));
      b.append(head, el('span', 'muted', about));
      list.append(b);
    }
    card.append(list);
    return card;
  }

  // The brand this ad is for (optional, like the Plan tab's): picking one fills in the product from it, and the script
  // writer reads everything in it. The list loads once; Add brand opens the Brands tab.
  brandCard(none) {
    const r = this.run;
    const card = el('div', 'plan-card plan-q plan-q-wide ugc-brand');
    const h = el('div', 'edit-head'); h.append(el('strong', '', 'What brand is this for?'), el('span', 'muted', '(optional)'));
    const pick = el('div', 'plan-brand-pick');
    const add = () => document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash: '#brands' } }));
    const brands = this.brands || [];
    const mine = this.brandFor(r.brand_id) ? r.brand_id : '';
    if (brands.length) {
      const sel = document.createElement('select');
      sel.className = 'field'; sel.id = 'ugc-brand'; sel.setAttribute('aria-label', 'Brand');
      const option = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; o.selected = value === mine; return o; };
      sel.append(option('', 'No brand'), ...brands.map((b) => keep(option(b.id, b.name))));
      sel.addEventListener('change', () => this.pickBrand(sel.value || null, sel));
      pick.append(sel, btn('link-btn', 'Add brand', add));
    } else if (this.brands) {
      pick.append(btn('pill-btn ghost', 'Add brand', add));
    }
    card.append(h, pick, el('span', 'line', mine ? 'The script writer reads everything in this brand, so your script uses your real product facts.'
      : 'Set up a brand once, with your products, customers and angles, and pick it here to fill in your product.'));
    const brand = this.brandFor(mine);
    if (brand && !none && brand.photos && !brand.photos.length) card.append(el('span', 'line bad', `${brand.name} has no product photo yet. Upload one below, or add one in Brands.`));
    this.loadBrand(mine);
    if (!this.brands && !this.loadingBrands) {
      this.loadingBrands = true;
      api('GET', '/api/brands').then((x) => { this.brands = (x.items || []).map((b) => ({ id: b.id, name: b.name })); this.loadBrand(this.run?.brand_id); this.redrawProduct(); })
        .catch(() => { this.brands = []; }).finally(() => { this.loadingBrands = false; });
    }
    return card;
  }

  // The brand from the list, with its photos once they are loaded; null when it is not one of the person's brands.
  brandFor(id) {
    const b = id && (this.brands || []).find((x) => x.id === id);
    return b ? { ...b, photos: this.brandPhotos?.[id] } : null;
  }

  // A brand's product photos (each {ref_id, preview_url}), read once, so the person can choose which one is used.
  loadBrand(id) {
    if (!id || !this.brandFor(id) || (this.brandPhotos ||= {})[id]) return;
    api('GET', `/api/brands/${id}`).then((v) => { this.brandPhotos[id] = v.photos || []; this.redrawProduct(); }).catch(() => {});
  }

  // Draws the Product page again when the brands or a brand's photos arrive, unless the person is typing in a field there.
  redrawProduct() {
    const typing = this.root.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (this.page === 'product' && this.run && !this.root.hidden && !typing) this.render();
  }

  async pickBrand(id, sel) {
    sel.disabled = true;
    try {
      this.run = { ...this.run, ...(await api('PATCH', `/api/ugc/${this.run.id}`, { brand_id: id })) };
      this.loadBrand(id);
    } catch (e) { toast(e.message, null, null, { error: true }); }
    sel.disabled = false;
    this.render();
  }

  // Which of the brand's photos is the product photo, when it has more than one.
  brandShots(brand) {
    const r = this.run;
    const card = el('div', 'plan-card ugc-choice');
    card.append(el('strong', '', `Which photo from ${brand.name}?`));
    const shots = el('div', 'ugc-shots');
    for (const p of brand.photos) {
      const on = p.ref_id === r.product_ref_id;
      const b = btn(`ugc-shot${on ? ' on' : ''}`, '', async () => {
        if (on) return;
        try { this.run = { ...this.run, ...(await api('PATCH', `/api/ugc/${r.id}`, { product_ref_id: p.ref_id })) }; this.render(); } catch (e) { toast(e.message, null, null, { error: true }); }
      });
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', p.name || 'Product photo');
      b.append(Object.assign(document.createElement('img'), { src: p.preview_url, alt: '', loading: 'lazy' }));
      shots.append(b);
    }
    card.append(shots);
    return card;
  }

  // Saves part of the script. A quiet "Saved" says it worked; the page is not drawn again, which would drop the focus (F222).
  async saveScript(patch) {
    try { this.run = { ...this.run, ...(await api('PATCH', `/api/ugc/${this.run.id}`, { script: patch })) }; toast('Saved'); } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  // ---- Page 4: the script ----

  scriptPage() {
    const r = this.run;
    const none = Boolean(r.script?.no_product);
    const out = [this.directions('Write the script', [
      'Press Write it for me, or type the lines yourself. Each box is one clip.',
      ...(none ? [] : ['Tick Holding the product on the clip where they show it.']),
      'Does the AI say a word wrong? Add it to Pronunciations.',
    ])];
    const modes = el('div', 'plan-card ugc-modes');
    const mh = el('div', 'edit-head'); mh.append(el('strong', '', 'What is your ad made of?'));
    const seg = el('div', 'segmented');
    for (const [m, label] of [['new', 'Make a new video'], ['keep', 'Use part of the original']]) {
      const b = btn(r.mode === m ? 'on' : '', label, async () => {
        try { this.run = { ...this.run, ...(await api('PATCH', `/api/ugc/${r.id}`, { mode: m })) }; this.render(); } catch (e) { toast(e.message, null, null, { error: true }); }
      });
      seg.append(b);
    }
    modes.append(mh, seg);
    if (r.mode === 'new') modes.append(el('p', 'muted', 'Every second of your ad is new. The video you uploaded is only used for the person\'s look, room, voice and the way they talk.'));
    if (r.mode === 'keep') modes.append(this.keepPicker());
    out.push(modes);

    const card = el('div', 'plan-card ugc-script');
    const write = btn('pill-btn ghost', r.script?.clips?.length ? 'Write it again' : 'Write it for me', () => this.writeIt(write));
    card.append(write);
    const clips = r.script?.clips?.length ? r.script.clips : [{ says: '', holds: false, beats: [] }];
    const ref = Number(r.prep?.cut_s) || 0;
    const speed = r.script?.words_per_s || r.prep?.words_per_s;
    const boxes = [];
    // Next turns on right after a line is saved, so the person never sees a grey button beside a line they typed (F68).
    const nextRow = this.next('Next: make it', 'make', clips.some((c) => c.says), WRITE_ONE);
    clips.forEach((c, i) => {
      const row = el('div', 'ugc-clip');
      const h = el('div', 'edit-head');
      const secs = el('span', 'muted', '');
      h.append(el('strong', '', `Clip ${i + 1}`), secs);
      const box = Object.assign(el('textarea', 'field ugc-says'), { value: c.says || '', rows: 3, placeholder: 'What they say in this clip' });
      boxes.push(box);
      // A line longer than the clip holds would be cut off at its end: say so while they type.
      const warn = el('p', 'ugc-warn', '');
      const measure = () => {
        const says = box.value.trim();
        const held = clipSeconds(says, ref, speed || undefined, r.clip_model_used);
        secs.textContent = says ? `about ${held} seconds` : '';
        warn.textContent = says && lineSeconds(says, speed || undefined) > held ? `Too long for one clip. Only about ${held} seconds fit, so the end would be cut off. Move the rest into a new clip with + Add a clip.` : '';
        warn.hidden = !warn.textContent;
      };
      measure();
      box.addEventListener('input', measure);
      box.addEventListener('change', () => { clips[i] = { ...clips[i], says: box.value.trim() }; this.saveScript({ clips }).then(() => nextRow.update(clips.some((x) => x.says), WRITE_ONE)); });
      const hold = el('label', 'ugc-check');
      const cb = Object.assign(document.createElement('input'), { type: 'checkbox', checked: Boolean(c.holds) });
      cb.addEventListener('change', () => { clips[i] = { ...clips[i], holds: cb.checked }; this.saveScript({ clips }); });
      hold.append(cb, el('span', '', 'Holding the product'));
      const tools = el('div', 'ugc-clip-tools');
      tools.append(none ? el('span') : hold);
      if (clips.length > 1) tools.append(btn('pill-btn ghost', 'Remove', async () => { clips.splice(i, 1); await this.saveScript({ clips }); this.render(); }));
      row.append(h, box, warn, tools);
      card.append(row);
    });
    // Pronunciations (D-170): the link to the list, and the listed words these lines say, underlined.
    card.append(pronounceBar({ getText: () => boxes.map((b) => b.value).join('\n'), boxes }).el);
    if (clips.length < UGC_MAX_CLIPS) card.append(btn('pill-btn ghost', '+ Add a clip', async () => { clips.push({ says: '', holds: false, beats: [] }); await this.saveScript({ clips }); this.render(); }));
    out.push(card);
    out.push(nextRow);
    return out;
  }

  // A short checklist of what is happening: done steps ticked, the current one with a moving bar (a real one for the
  // upload, a sweeping one while the box works) and a clock, the rest greyed.
  waitSteps(steps, note) {
    const box = el('div', 'ugc-live');
    const started = (this.waitSince ||= Date.now());
    for (const [label, state, barClass, pct] of steps) {
      const row = el('div', 'ugc-live-row');
      row.classList.add(state);
      row.append(el('span', 'ugc-live-dot'), el('span', 'ugc-live-label', label));
      if (state === 'now') {
        if (barClass) {
          row.append(el('span', 'ugc-uppct', `${Math.round((pct || 0) * 100)}%`));
          const bar = el('div', 'ugc-live-bar');
          bar.classList.add(barClass);
          const fill = el('b');
          fill.style.transform = `scaleX(${Math.max(0.02, pct || 0)})`;
          bar.append(fill);
          row.append(bar);
        } else {
          const clock = el('span', 'ugc-clock', '');
          const tick = () => {
            if (!clock.isConnected) return;
            const s = Math.round((Date.now() - started) / 1000);
            clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
            setTimeout(tick, 1000);
          };
          row.append(clock);
          setTimeout(tick, 0);
          const bar = el('div', 'ugc-live-bar sweep');
          bar.append(el('b'));
          row.append(bar);
        }
      }
      box.append(row);
    }
    if (note) box.append(el('p', 'muted', note));
    return box;
  }

  // Use part of the original: which of the video's clean stopping points the real opening runs to (each one ends a
  // sentence, in the quiet after it), and a plain line that everything after it is replaced by the script.
  keepPicker() {
    const r = this.run;
    const box = el('div', 'ugc-keep');
    box.append(el('p', 'plan-text', 'How much of the video you uploaded do you keep?'));
    const opts = r.prep?.cut_options?.length ? r.prep.cut_options : [{ cut_s: r.prep?.cut_s, text: '' }];
    const name = `ugc-keep-${r.id}`;
    for (const o of opts) {
      const row = el('label', 'ugc-check ugc-keep-row');
      const radio = Object.assign(document.createElement('input'), { type: 'radio', name, checked: Math.abs(Number(o.cut_s) - Number(r.prep?.cut_s)) < 0.011 });
      radio.addEventListener('change', async () => {
        try { this.run = { ...this.run, ...(await api('PATCH', `/api/ugc/${r.id}`, { keep_until: o.cut_s })) }; this.render(); } catch (e) { toast(e.message, null, null, { error: true }); }
      });
      const words = String(o.text || '').split(/\s+/).filter(Boolean);
      const shown = words.length > 14 ? `…${words.slice(-14).join(' ')}` : words.join(' ');
      const line = el('span', '');
      line.append(el('strong', '', `The first ${Math.round(Number(o.cut_s) * 10) / 10} seconds`), document.createTextNode(' '), ...(shown ? [el('span', 'muted', 'ends with'), document.createTextNode(' '), keep(el('span', 'muted', `"${shown}"`))] : []));
      row.append(radio, line);
      box.append(row);
    }
    box.append(el('p', 'muted', 'After that, your script and your product take over.'));
    return box;
  }

  async writeIt(b) {
    const r = this.run;
    if (!r.script?.product_name) { toast('Add the product\'s name first'); this.go('product'); return; }
    // A rewrite replaces every line, edits included, and the old script is not kept (F69). The first write asks nothing.
    if (r.script?.clips?.length && !confirm('Write it again? The lines you see now will be replaced.')) return;
    b.disabled = true;
    b.textContent = 'Writing…';
    try {
      this.run = { ...this.run, ...(await api('POST', `/api/ugc/${r.id}/write`, {})) };
      this.render();
    } catch (e) { toast(e.message, null, null, { error: true }); b.disabled = false; b.textContent = 'Write it for me'; }
  }

  // ---- Page 5: the quote and the yes ----

  makePage() {
    const r = this.run;
    const out = [this.directions('Make your ad', [
      'Pick a model and a resolution. Wan is best for most ads.',
      'Check the price, then press Make my ad. It takes about 10 to 20 minutes and you can leave this page.',
    ])];
    const card = el('div', 'plan-card ugc-quote');
    out.push(this.clipChoices(card), card);
    card.append(el('p', 'muted', 'Working out the price…'));
    this.loadQuote(card);
    return out;
  }

  // The price card. It keeps its rows, greyed, while a new quote loads after a model or resolution pick, so the page does
  // not jump (F223); a quote that comes back late for an older pick is dropped.
  loadQuote(card) {
    const r = this.run;
    const mine = (card.quoteNo = (card.quoteNo || 0) + 1);
    api('GET', `/api/ugc/${r.id}/quote`).then((q) => {
      if (mine !== card.quoteNo) return;
      const rows = el('div', 'ugc-quote-rows');
      const line = (label, value) => { const row = el('div', 'ugc-quote-row'); row.append(el('span', '', label), el('strong', 'num', value)); return row; };
      // In house every line and the total are in Rendr Dollars (q.total_rd only comes for an in-house account).
      const inHouse = q.total_rd != null;
      const price = (c) => (inHouse ? rdText(c.rd) : costText(c.credits));
      rows.append(line('Face swap on the real clip', price(q.swap)));
      q.clips.forEach((c, i) => rows.append(line(`Clip ${i + 1} (${c.seconds} seconds, ${q.resolution}, ${q.model === 'seedance-2-5' ? 'Seedance 2.5' : 'Wan 3.0'})`, price(c))));
      rows.append(line('Total', inHouse ? rdText(q.total_rd) : costText(q.total)));
      card.replaceChildren(rows, el('p', 'muted', inHouse ? 'Charged in Rendr Dollars at these prices. Each clip also pays for the real clip it copies, which is why it costs more than its own seconds.' : 'Charged by your provider at these prices. Each clip also pays for the real clip it copies, which is why it costs more than its own seconds.'));
      card.classList.remove('busy');
      if (r.left === 0) {
        card.append(el('p', 'msg', `You've made your ${UGC_STARTER_MONTH} Realistic UGC ads this month. Upgrade to Pro for unlimited.`), btn('pill-btn primary', 'See Pro', () => this.offer()));
        return;
      }
      if (r.left != null) card.append(el('p', 'muted', `${r.left} of ${UGC_STARTER_MONTH} left this month on Starter.`));
      const go = btn('pill-btn primary', 'Make my ad', async () => {
        go.disabled = true;
        try { this.run = { ...this.run, ...(await api('POST', `/api/ugc/${r.id}/start`)) }; this.go('ad'); } catch (e) { toast(e.message, null, null, { error: true }); go.disabled = false; }
      });
      const row = el('div', 'ugc-next'); row.append(go); card.append(row);
    }).catch((e) => { if (mine === card.quoteNo) { card.classList.remove('busy'); card.replaceChildren(el('p', 'msg', e.message)); } });
  }

  // The clips' model and resolution. Each pick saves at once, marks itself at once and the price below is worked out
  // again, without drawing the page again (F223). `quote` is the price card below.
  clipChoices(quote) {
    const r = this.run;
    const card = el('div', 'plan-card ugc-choices');
    const groups = [];
    const paint = () => groups.forEach((g) => g());
    const save = async (patch) => {
      // The price on screen is for the old pick: grey it and keep Make my ad off until the new price is in.
      quote.classList.add('busy');
      quote.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      try {
        this.run = { ...this.run, ...(await api('PATCH', `/api/ugc/${r.id}`, patch)) };
        this.loadQuote(quote);
      } catch (e) { toast(e.message, null, null, { error: true }); quote.classList.remove('busy'); quote.querySelectorAll('button').forEach((x) => { x.disabled = false; }); paint(); }
    };
    const pick = (title, options, now, onPick) => {
      const box = el('div', 'ugc-choice');
      box.append(el('strong', '', title));
      const list = el('div', 'ugc-options');
      const marks = [];
      let chosen = now();
      for (const o of options) {
        const b = btn('ugc-option', '', () => { if (o.value === chosen) return; chosen = o.value; mark(); onPick(o.value); });
        const head = el('span', 'ugc-option-head');
        head.append(keep(el('span', 'ugc-option-name', o.name)));
        if (o.tag) head.append(el('span', 'ugc-tag', o.tag));
        b.append(head);
        if (o.about) b.append(el('span', 'muted', o.about));
        marks.push([b, o.value]);
        list.append(b);
      }
      const mark = () => marks.forEach(([b, v]) => { b.classList.toggle('on', v === chosen); b.setAttribute('aria-pressed', String(v === chosen)); });
      mark();
      groups.push(() => { chosen = now(); mark(); });
      box.append(list);
      return box;
    };
    card.append(pick('Model for the new clips', [
      { value: 'wan-3-prime', name: 'Wan 3.0', tag: 'Recommended', about: 'Best for most ads: talking to the camera, holding the product.' },
      { value: 'seedance-2-5', name: 'Seedance 2.5', about: 'For harder clips: lots of movement, hands, using the product. Costs more.' },
    ], () => this.run.clip_model_used, (v) => save({ clip_model: v })));
    card.append(pick('Resolution', UGC_CLIP_RESOLUTIONS.map((x) => ({ value: x, name: x, tag: x === r.clip_res_matches ? 'Matches your video' : '', about: RES_ABOUT[x] })),
      () => this.run.clip_res_used, (v) => save({ clip_resolution: v })));
    card.append(el('p', 'muted', 'The face swap on the real clip is always made at 720p.'));
    return card;
  }

  // ---- Page 6: the run and the finished ad ----

  adPage() {
    const r = this.run;
    const out = [];
    if (r.status === 'done' && r.final_url) {
      out.push(this.directions('Your ad is ready', ['Watch it below, then download it, or press Open in Video Editing to add captions and cuts. Its clips are also in your Library, in a project with this ad\'s name.']));
      const card = el('div', 'plan-card ugc-final');
      card.append(Object.assign(el('video', 'ugc-preview'), { src: r.final_url, controls: true, playsInline: true }));
      const dl = Object.assign(el('a', 'pill-btn primary', 'Download'), { href: r.final_url, download: `${(r.name || 'realistic-ugc').replace(/[^\w -]+/g, '')}.mp4` });
      const row = el('div', 'ugc-final-actions');
      row.append(dl);
      // Open in Video Editing: the finished ad alone goes into a new editing project, for captions and cuts.
      if (r.project && r.final?.task_id) {
        const ed = btn('pill-btn ghost', 'Open in Video Editing', () => {
          const label = String(r.final_label || 'Final ad').toLowerCase();
          document.dispatchEvent(new CustomEvent('cs:open-in-editor', { detail: { id: r.project.id, name: r.project.name, button: ed, skip: (t) => String(t.label || '').toLowerCase() !== label } }));
        });
        row.append(ed);
      }
      card.append(row);
      out.push(card);
      return out;
    }
    if (r.status === 'failed') {
      // It can't be run again: what it cost, why it stopped, and one button to start over. The face swap and clips that
      // finished were charged (each task settles on its own), so never "nothing was charged" here.
      out.push(this.directions('Your ad could not be finished', [
        "You only pay for the face swap and clips that finished. Those are in your Library, in a project with this ad's name.",
        'To try again, press Start a new ad, then add your video, face, product and script one more time.',
      ]));
      const failed = el('div', 'plan-card ugc-steps');
      // In house a failure never names a provider (Christian, 2026-12-05: no KIE anywhere an in-house member looks).
      failed.append(el('p', 'msg', `It stopped: ${(billingMode() === 'in_house' ? rendrMessage(r.fail_msg) : r.fail_msg) || 'something went wrong'}`));
      out.push(failed, this.startOver('Start a new ad'));
      return out;
    }
    out.push(this.directions('Making your ad', ['This runs on its own. You can leave this page; it keeps going and the ad shows here when it is done.']));
    const card = el('div', 'plan-card ugc-steps');
    const at = RUN_STEPS.findIndex(([s]) => s === r.status);
    RUN_STEPS.forEach(([s, label], i) => {
      const row = el('div', `ugc-step${i < at || r.status === 'done' ? ' done' : ''}${i === at ? ' now' : ''}`);
      row.append(el('i'), el('span', '', label));
      card.append(row);
    });
    out.push(card);
    return out;
  }
}

// The video upload with a progress callback (brands.js send): one PUT with its type and file name.
const sendSource = (url, file, type, onProgress) => xhrPut(url, file, { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, onProgress);

// Over one request's size the video goes up in parts that R2 joins (edit.js sendParts, the same scheme): start, each part
// with its own progress (up to 4 at once, 3 tries each), finish. Answers the run with its new video.
async function sendSourceParts(base, file, type, onProgress) {
  const start = await api('POST', `${base}/parts`, { name: file.name, type, size: file.size });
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
          const r = await xhrPut(`${base}/parts/${n}`, piece, { 'Content-Type': type, 'X-Upload-Token': start.token }, (p) => { sent[n - 1] = p * piece.size; onProgress(sent.reduce((a, b) => a + b, 0) / file.size); });
          parts[n - 1] = { part: r.part, etag: r.etag };
          break;
        } catch (e) { if (attempt >= 3) throw e; }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, start.parts) }, worker));
  return api('POST', `${base}/finish`, { token: start.token, parts });
}

async function xhrPut(url, payload, headers, onProgress) {
  guardGuest();
  const token = await getToken();
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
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
