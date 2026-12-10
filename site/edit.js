// The Video Editing tab (PRD create-studio-video-editing §9 "Browser"): editing projects, each with a bin, a
// "What do you want made?" request the person's own Claude carries out, and the finished ads.
import { api } from './api.js';
import { getToken } from './auth.js';
import { toast, DOWNLOADED } from './grid.js';
import { SENT_TOAST, TELL_AGENT, waitLine, sayRow } from './shared/waiting.js';
import { clipName } from './shared/dashboard.js';
import { ACCEPT, LIMITS, LOOK_PRESETS, EDIT_STYLES, STYLE_ALIASES } from './shared/edit-spec.js';
import { quoteAt } from './shared/quotes.js';
import { NOTE_ADDS, planNote, toggleLine } from './shared/edit-note.js';
import { emptyState } from './reveal.js';
import { QuickEditor } from './quick-edit.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ago = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min` : `${Math.round(m / 60)} h`;
};
const KIND_ICON = { audio: '♪', script: '¶' };

// Video thumbnails load only when they scroll into view, and only the first frame: dozens of videos all seeking at
// once made the picker crawl (Christian, 2026-10-29).
const lazy = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const v = e.target;
    lazy.unobserve(v);
    v.preload = 'metadata';
    v.src = v.dataset.src;
  }
}, { rootMargin: '200px' });
function videoThumb(src) {
  const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'none' });
  v.dataset.src = src;
  lazy.observe(v);
  return v;
}
const CAPTION_PICKS = [['', 'Let your AI agent decide'], ...Object.entries(LOOK_PRESETS.caption).map(([k, v]) => [k, v.label]), ['none', 'No captions']];
const HOOK_PICKS = [['', 'Let your AI agent decide'], ...Object.entries(LOOK_PRESETS.hook).map(([k, v]) => [k, v.label])];
const GRADE_PICKS = [['', 'Realism grade on'], ['off', 'Realism grade off']];

export class EditTab {
  // billing: () => the account's {plan, billing} (pricing tiers §9.7); offer: () => opens the offer screen.
  constructor(root, { billing = () => null, offer = () => {} } = {}) {
    this.root = root;
    this.billing = billing;
    this.offer = offer;
    this.offered = false; // the offer opens by itself once per visit when out of ads
    this.quick = new QuickEditor({ toast, onSaved: () => this.refresh().catch(() => {}) });
    this.edit = null;          // the open project's id
    this.view = null;          // its last loaded view
    this.sig = null;
    this.build();
    setInterval(() => this.tick(), 5000);
  }

  build() {
    this.root.innerHTML = `
      <div id="edit-list">
        <div class="library-bar">
          <span class="quota-meter muted" data-quota-meter hidden></span>
          <form class="edit-new" id="edit-new"><input class="field" id="edit-new-name" maxlength="${LIMITS.projectChars}" placeholder="New project name, for example Spring launch ads"><button class="pill-btn primary" type="submit">New project</button></form>
        </div>
        <div class="empty-note" id="edit-empty" hidden></div>
        <div class="project-grid" id="edit-grid"></div>
      </div>
      <div id="edit-project" hidden>
        <div class="library-bar">
          <div class="dash-head"><button class="pill-btn ghost" id="edit-back">← All projects</button><h2 id="edit-title"></h2><span class="quota-meter muted" data-quota-meter hidden></span></div>
          <div class="dash-tools"><button class="pill-btn ghost" id="edit-rename">Rename</button><button class="pill-btn ghost danger" id="edit-delete">Delete project</button></div>
        </div>
        <div class="edit-layout">
          <section class="edit-bin" id="edit-bin-drop">
            <div class="edit-head"><strong>Bin</strong><span class="muted" id="edit-bin-count"></span></div>
            <div class="bin-grid" id="edit-bin"></div>
            <div class="edit-uploads" id="edit-uploads"></div>
            <div class="edit-actions">
              <button class="pill-btn ghost" id="edit-add-clips">+ Add from Create Studio</button>
              <button class="pill-btn ghost" id="edit-upload">Upload files</button>
              <input type="file" id="edit-file" multiple accept="${ACCEPT}" hidden>
            </div>
            <p class="edit-hint">Drop videos, songs, photos, B-roll or your script (PDF or text) here. Up to ${LIMITS.uploadCapText} each. Click a name to rename it, so you can point at it in your instructions.</p>
          </section>
          <section class="edit-ask">
            <div class="edit-head"><strong>Editing styles</strong><span class="muted">Trained on winning ads. Pick one, or let your AI agent decide.</span></div>
            <div class="style-grid" id="edit-styles" role="radiogroup" aria-label="Editing style">${EDIT_STYLES.map((st) => `<button type="button" class="style-card" role="radio" aria-checked="false" data-style="${st.id}"><strong>${st.title}</strong><span>${st.line}</span></button>`).join('')}</div>
            <div class="edit-head"><strong>What do you want made?</strong><span class="muted">Optional. Leave it empty and your AI agent makes one ad per hook.</span></div>
            <textarea class="field area" id="edit-note" rows="5" maxlength="${LIMITS.noteChars}" placeholder="For example: Make one ad per hook with B1 to B12 as the body. Soft shadow captions, the hook text THIS VIDEO WAS BANNED FROM THE INTERNET, SONG quiet underneath, and show COVER for the last 3 seconds."></textarea>
            <div class="note-chips" id="edit-adds" aria-label="Add to your request">${NOTE_ADDS.map(([label, line]) => `<button type="button" class="note-chip" aria-pressed="false" data-line="${line}">${label}</button>`).join('')}</div>
            <div class="edit-picks">
              <select class="field pick" id="edit-captions" aria-label="Captions">${CAPTION_PICKS.map(([v, l]) => `<option value="${v}">Captions: ${l}</option>`).join('')}</select>
              <select class="field pick" id="edit-hook" aria-label="Hook text look">${HOOK_PICKS.map(([v, l]) => `<option value="${v}">Hook text: ${l}</option>`).join('')}</select>
              <select class="field pick" id="edit-grade" aria-label="Realism grade">${GRADE_PICKS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
            </div>
            <div class="edit-go"><button class="pill-btn primary" id="edit-make">Make ads</button><span class="muted" id="edit-claude">Your AI agent builds your ads. If it does not start, go to your AI chat and type: ${TELL_AGENT}</span></div>
            <div class="edit-status" id="edit-status" hidden></div>
          </section>
        </div>
        <div class="edit-head edit-ads-head"><strong>Finished ads</strong><span class="muted" id="edit-ads-count"></span></div>
        <div class="fin-grid" id="edit-ads"></div>
        <div class="empty-note" id="edit-ads-empty" hidden>Your ads show up here as they finish.</div>
      </div>
      <div class="modal-backdrop" id="edit-pick-modal" hidden>
        <div class="modal edit-picker">
          <strong>Add from Create Studio</strong>
          <select class="field" id="edit-pick-from"></select>
          <div class="pick-grid" id="edit-pick-grid"></div>
          <button class="pill-btn ghost" id="edit-pick-more" hidden>Load more</button>
          <div class="modal-actions"><button class="pill-btn ghost" id="edit-pick-cancel">Cancel</button><button class="pill-btn primary" id="edit-pick-add">Add</button></div>
          <div class="msg" id="edit-pick-msg"></div>
        </div>
      </div>
      <div class="modal-backdrop" id="edit-reedit-modal" hidden>
        <form class="modal" id="edit-reedit-form">
          <strong>Re-edit <span id="edit-reedit-name"></span></strong>
          <p>What should change? Your AI agent makes the next version.</p>
          <textarea class="field area" id="edit-reedit-note" rows="4" maxlength="${LIMITS.reeditChars}" placeholder="For example: faster hook, and put the captions higher"></textarea>
          <div class="modal-actions"><button type="button" class="pill-btn ghost" id="edit-reedit-cancel">Cancel</button><button class="pill-btn primary" type="submit">Re-edit</button></div>
          <div class="msg" id="edit-reedit-msg"></div>
        </form>
      </div>
      <div class="modal-backdrop" id="edit-play-modal" hidden>
        <div class="edit-player"><video id="edit-play" controls playsinline></video><button class="pill-btn ghost" id="edit-play-close">Close</button></div>
      </div>`;

    $('edit-new').addEventListener('submit', (e) => { e.preventDefault(); this.create(); });
    $('edit-back').addEventListener('click', () => this.openList());
    $('edit-rename').addEventListener('click', () => this.rename());
    $('edit-delete').addEventListener('click', () => this.remove());
    $('edit-make').addEventListener('click', () => this.make());
    // A second click on the picked style clears it, back to letting their AI decide.
    $('edit-styles').addEventListener('click', (e) => {
      const card = e.target.closest('.style-card');
      if (card) this.setStyle(card.dataset.style === this.style ? null : card.dataset.style);
    });
    $('edit-adds').addEventListener('click', (e) => {
      const chip = e.target.closest('.note-chip');
      if (!chip) return;
      $('edit-note').value = toggleLine($('edit-note').value, chip.dataset.line);
      this.syncAdds();
    });
    $('edit-note').addEventListener('input', () => this.syncAdds());
    $('edit-upload').addEventListener('click', () => $('edit-file').click());
    $('edit-file').addEventListener('change', (e) => { this.upload([...e.target.files]); e.target.value = ''; });
    const drop = $('edit-bin-drop');
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('dragging'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('dragging'); this.upload([...e.dataTransfer.files]); });
    $('edit-add-clips').addEventListener('click', () => this.openPicker());
    $('edit-pick-cancel').addEventListener('click', () => { $('edit-pick-modal').hidden = true; });
    $('edit-pick-from').addEventListener('change', () => this.loadPicker(true));
    $('edit-pick-more').addEventListener('click', () => this.loadPicker(false));
    $('edit-pick-add').addEventListener('click', () => this.addPicked());
    $('edit-reedit-cancel').addEventListener('click', () => { $('edit-reedit-modal').hidden = true; });
    $('edit-reedit-form').addEventListener('submit', (e) => { e.preventDefault(); this.sendReedit(); });
    $('edit-play-close').addEventListener('click', () => this.closePlayer());
    $('edit-play-modal').addEventListener('click', (e) => { if (e.target.id === 'edit-play-modal') this.closePlayer(); });
    // The pop-ups sit on the page itself, not inside the tab (2026-11-18): the page panel has a layer of its own
    // (main, z-index 1), so a pop-up inside it couldn't cover the top bar, and a tall ad played tucked under it.
    for (const id of ['edit-pick-modal', 'edit-reedit-modal', 'edit-play-modal']) document.body.append($(id));
  }

  // ---- The project list ----

  // The Starter's ads meter: "12 of 40 ads this month" (and " · 15 extra" while pack ads remain). Pro, the owner and
  // editors see none. Out of ads, the offer opens by itself once per visit.
  showAds() {
    const ads = this.billing()?.billing?.ads;
    for (const m of this.root.querySelectorAll('[data-quota-meter]')) {
      m.hidden = !ads;
      if (!ads) continue;
      m.textContent = `${Math.min(ads.used, ads.limit)} of ${ads.limit} ads this month${ads.packs_left ? ` · ${ads.packs_left} extra` : ''}`;
      m.toggleAttribute('data-out', ads.used >= ads.limit && !ads.packs_left);
    }
    if (ads && ads.used >= ads.limit && !ads.packs_left && !this.offered) { this.offered = true; this.offer(); }
  }

  show(hash) {
    this.showAds();
    const [, id] = (hash || '').split('/');
    if (id) this.openProject(id); else this.openList();
  }

  async openList() {
    this.edit = null; this.view = null;
    $('edit-list').hidden = false; $('edit-project').hidden = true;
    history.replaceState(null, '', '#edit');
    await this.loadList(true);
  }

  async loadList(force = false) {
    let items;
    try { ({ items } = await api('GET', '/api/edits')); } catch (e) { $('edit-empty').hidden = false; $('edit-empty').textContent = e.message; this.emptyDrawn = false; return; }
    const sig = JSON.stringify(items);
    if (!force && sig === this.sig) return;
    this.sig = sig;
    $('edit-empty').hidden = items.length > 0;
    if (!items.length && !this.emptyDrawn) {
      this.emptyDrawn = true;
      emptyState($('edit-empty'), 'No editing projects yet. Make one, put your clips in its bin, and say what you want made.', quoteAt(Math.floor(Math.random() * 1000)));
    }
    $('edit-grid').replaceChildren(...items.map((p) => this.card(p)));
  }

  card(p) {
    const card = el('button', 'project-card');
    const cover = el('div', 'cover');
    if (p.cover_url) cover.append(Object.assign(document.createElement('img'), { src: p.cover_url, alt: '', loading: 'lazy' }));
    if (p.waiting_count) { const b = el('span', 'tile-badge badge-regen'); b.innerHTML = '<i></i>'; b.append('Waiting for your AI agent'); cover.append(b); }
    const info = el('div', 'info');
    const parts = [`${p.bin_count} in the bin`, `${p.ad_count} ${p.ad_count === 1 ? 'ad' : 'ads'}`];
    if (p.rendering_count) parts.push(`${p.rendering_count} rendering`);
    info.append(el('span', 'name', p.name), el('span', 'sub', parts.join(' · ')), el('span', 'sub', new Date(p.last_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })));
    card.append(cover, info);
    card.addEventListener('click', () => this.openProject(p.id));
    return card;
  }

  async create() {
    const name = $('edit-new-name').value.trim();
    if (!name) { $('edit-new-name').focus(); return; }
    try {
      const e = await api('POST', '/api/edits', { name });
      $('edit-new-name').value = '';
      this.openProject(e.id);
    } catch (err) { toast(err.message); }
  }

  // ---- One project ----

  async openProject(id) {
    this.edit = id; this.view = null; this.sig = null;
    $('edit-list').hidden = true; $('edit-project').hidden = false;
    $('edit-title').textContent = '';
    $('edit-note').value = '';
    this.setStyle(null);
    history.replaceState(null, '', `#edit/${id}`);
    try { await this.refresh(true); } catch (e) { toast(e.message); this.openList(); }
  }

  async refresh(fillForm = false) {
    if (!this.edit) return;
    const v = await api('GET', `/api/edits/${this.edit}`);
    if (v.edit.id !== this.edit) return;
    const sig = JSON.stringify([v.assets.map((a) => [a.id, a.name, a.transcribed, a.has_text, a.text_failed]), v.request, v.last_request?.id, v.outputs.map((o) => [o.id, o.state, o.reedit?.id])]);
    const changed = sig !== this.sig;
    this.view = v; this.sig = sig;
    $('edit-title').textContent = v.edit.name;
    if (fillForm && v.request) {
      $('edit-note').value = v.request.note;
      $('edit-captions').value = v.request.looks?.captions ?? '';
      $('edit-hook').value = v.request.looks?.hook_look ?? '';
      $('edit-grade').value = v.request.looks?.grade === false ? 'off' : '';
      const concept = v.request.looks?.concept ?? null;
      this.setStyle(STYLE_ALIASES[concept] ?? concept);
    } else if (fillForm && v.edit.plan) {
      // Sent from a Plan page: the plan's ad type is the style, and a project with no request yet starts with the plan's
      // own request, so Make ads is the only click (Christian 2026-11-15).
      this.setStyle(EDIT_STYLES.some((st) => st.id === v.edit.plan.ad_type) ? v.edit.plan.ad_type : null);
      if (!v.last_request) $('edit-note').value = planNote(v.edit.plan);
    }
    if (fillForm) this.syncAdds();
    this.renderStatus();
    if (!changed && !fillForm) return;
    this.renderBin();
    this.renderAds();
  }

  renderBin() {
    const { assets } = this.view;
    $('edit-bin-count').textContent = `${assets.length} of ${LIMITS.binItems}`;
    $('edit-bin').replaceChildren(...assets.map((a) => {
      const item = el('div', `bin-item kind-${a.kind}${a.expired ? ' expired' : ''}`);
      const thumb = el('div', 'bin-thumb');
      if (a.expired) thumb.append(el('span', 'bin-icon', '×'));
      else if (a.kind === 'video' && a.preview_url) thumb.append(videoThumb(a.preview_url));
      else if (a.kind === 'image' && a.preview_url) thumb.append(Object.assign(document.createElement('img'), { src: a.preview_url, alt: '', loading: 'lazy' }));
      else thumb.append(el('span', 'bin-icon', KIND_ICON[a.kind] || '•'));
      const name = el('button', 'bin-name', a.name);
      name.title = [a.filename, a.expired ? 'deleted after 30 days' : '', a.kind === 'video' && a.transcribed ? 'transcribed' : '', a.kind === 'script' && !a.has_text ? (a.text_failed ? 'This PDF could not be read. Paste your script as text or upload it as a TXT file' : 'reading the text…') : ''].filter(Boolean).join(' · ') || 'Rename';
      name.addEventListener('click', () => this.renameAsset(a));
      const x = el('button', 'bin-x', '×');
      x.title = 'Remove from the bin';
      x.addEventListener('click', async () => {
        try { await api('POST', `/api/edit-assets/${a.id}/remove`); await this.refresh(); } catch (e) { toast(e.message); }
      });
      item.append(thumb, name, x);
      return item;
    }));
  }

  renderStatus() {
    const { request, last_request: last } = this.view;
    const s = $('edit-status');
    $('edit-make').textContent = request ? 'Update request' : 'Make ads';
    if (request) {
      s.hidden = false;
      s.innerHTML = '';
      // The one line every waiting box has: their AI is listening and this starts by itself, or what to type in the
      // AI chat (web/shared/waiting.js, D-86).
      s.append(el('strong', '', `Waiting for your AI agent · ${ago(request.created_at)}`), el('span', 'muted', waitLine()));
      const cancel = el('button', 'pill-btn ghost', 'Cancel request');
      cancel.addEventListener('click', async () => {
        try { await api('POST', `/api/edit-requests/${request.id}/dismiss`, { reason: 'Cancelled' }); await this.refresh(); } catch (e) { toast(e.message); }
      });
      s.append(sayRow(toast, cancel));
    } else if (last?.status === 'dismissed' && last.dismiss_reason !== 'Cancelled') {
      s.hidden = false;
      s.innerHTML = '';
      s.append(el('strong', '', 'Your AI agent turned down the last request'), el('span', 'muted', last.dismiss_reason || ''));
    } else s.hidden = true;
  }

  renderAds() {
    const { outputs } = this.view;
    $('edit-ads-empty').hidden = outputs.length > 0;
    $('edit-ads-count').textContent = outputs.length ? `${outputs.filter((o) => o.state === 'success').length} done` : '';
    $('edit-ads').replaceChildren(...outputs.map((o) => this.adTile(o)));
  }

  adTile(o) {
    const tile = el('div', `fin-tile state-${o.state}`);
    const media = el('div', 'fin-media');
    if (o.state === 'success' && o.poster_url) media.append(Object.assign(document.createElement('img'), { src: o.poster_url, alt: '', loading: 'lazy' }));
    else if (o.state === 'queued' || o.state === 'rendering') media.append(el('span', 'fin-wait', o.state === 'queued' ? 'Waiting to render…' : 'Rendering…'));
    else if (o.state === 'failed') media.append(el('span', 'fin-fail', o.fail_msg || 'The render failed'));
    else if (o.expired) media.append(el('span', 'fin-wait', 'Deleted after 30 days'));
    if (o.reedit) { const b = el('span', 'tile-badge badge-regen'); b.innerHTML = '<i></i>'; b.append('Re-edit waiting for your AI agent'); media.append(b); }
    if (o.state === 'success' && o.preview_url) media.addEventListener('click', () => this.play(o));
    const info = el('div', 'fin-info');
    info.append(el('span', 'name', o.label), el('span', 'sub', o.duration_s ? `${Math.round(o.duration_s)} s` : ''));
    const actions = el('div', 'fin-actions');
    if (o.download_url) {
      const d = Object.assign(el('a', 'pill-btn ghost', 'Download'), { href: o.download_url });
      d.addEventListener('click', () => toast(DOWNLOADED));
      actions.append(d);
    }
    // Quick edit: cut parts out and change the volumes themselves, saved in seconds without asking their AI
    // (web/quick-edit.js). Re-edit beside it still asks their AI (Christian named it, 2026-11-17).
    if (o.state === 'success' && o.preview_url) {
      const q = el('button', 'pill-btn ghost', 'Quick edit');
      q.addEventListener('click', () => this.quick.open(o));
      actions.append(q);
    }
    if (o.state === 'success' || o.state === 'failed') {
      const r = el('button', 'pill-btn ghost', o.reedit ? 'Change note' : 'Re-edit');
      r.addEventListener('click', () => this.openReedit(o));
      actions.append(r);
      const h = el('button', 'pill-btn ghost', 'Hide');
      h.addEventListener('click', async () => {
        try { await api('POST', `/api/edit-outputs/${o.id}/hide`); await this.refresh(); } catch (e) { toast(e.message); }
      });
      actions.append(h);
    }
    tile.append(media, info, actions);
    if (o.notes) {
      const n = el('details', 'fin-notes');
      n.append(el('summary', '', 'Editor notes'), el('pre', '', o.notes));
      tile.append(n);
    }
    return tile;
  }

  play(o) {
    const v = $('edit-play');
    v.src = o.preview_url;
    $('edit-play-modal').hidden = false;
    v.play().catch(() => {});
  }

  closePlayer() { const v = $('edit-play'); v.pause(); v.removeAttribute('src'); v.load(); $('edit-play-modal').hidden = true; }

  setStyle(id) {
    this.style = id;
    for (const c of $('edit-styles').children) c.setAttribute('aria-checked', String(c.dataset.style === id));
  }

  // A phrase shows as picked while its sentence is in the box, however it got there.
  syncAdds() {
    const note = $('edit-note').value;
    for (const c of $('edit-adds').children) c.setAttribute('aria-pressed', String(note.includes(c.dataset.line)));
  }

  async make() {
    // An empty request is fine: the agent makes one ad per hook, the way the style (or the plan) says.
    const note = $('edit-note').value.trim();
    const looks = {};
    if ($('edit-captions').value) looks.captions = $('edit-captions').value;
    if ($('edit-hook').value) looks.hook_look = $('edit-hook').value;
    if ($('edit-grade').value === 'off') looks.grade = false;
    if (this.style) looks.concept = this.style;
    try {
      await api('POST', `/api/edits/${this.edit}/requests`, { note, looks });
      toast(SENT_TOAST);
      await this.refresh();
    } catch (e) {
      // Out of ads (a Starter's 40 and any pack ads): the offer opens at the click instead of a toast.
      if (e.code === 'ads_used_up') this.offer(); else toast(e.message);
    }
  }

  async rename() {
    if (!this.view) return;
    const name = prompt('Project name', this.view?.edit.name || '');
    if (!name || name.trim() === this.view?.edit.name) return;
    try { await api('POST', `/api/edits/${this.edit}/rename`, { name }); await this.refresh(); } catch (e) { toast(e.message); }
  }

  async renameAsset(a) {
    const name = prompt('Name in the bin (letters, numbers, spaces, - or _; up to 24)', a.name);
    if (!name || name.trim() === a.name) return;
    try { await api('POST', `/api/edit-assets/${a.id}/rename`, { name }); await this.refresh(); } catch (e) { toast(e.message); }
  }

  async remove() {
    if (!this.view) return;
    const { id, name } = this.view.edit;
    if (!confirm(`Delete "${name}"? Its finished ads stay downloadable until they are deleted after 30 days.`)) return;
    try { await api('POST', `/api/edits/${id}/delete`); } catch (e) { toast(e.message); return; }
    this.openList();
    toast('Project deleted', 'Undo', async () => {
      try { await api('POST', `/api/edits/${id}/restore`); this.loadList(true); } catch (e) { toast(e.message); }
    });
  }

  // ---- Uploads: streamed to the Worker with progress ----

  async upload(files) {
    if (!files.length || !this.edit) return;
    // The files belong to the project they were dropped into, even if the person opens another one while they upload.
    const editId = this.edit;
    const box = $('edit-uploads');
    // Every file gets its row now, and up to 4 upload at once (one at a time was slow for a batch, Christian 2026-10-29).
    const jobs = files.map((f) => {
      const row = el('div', 'upload-row');
      const bar = el('i');
      const name = el('span', '', f.name);
      const prog = el('span', 'progress-line'); prog.append(bar);
      row.append(name, prog);
      box.append(row);
      return { f, row, bar, name };
    });
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const { f, row, bar, name } = jobs[next++];
        try {
          if (f.size > LIMITS.uploadBytes) throw new Error(`${f.name} is over ${LIMITS.uploadCapText}`);
          await this.send(f, editId, (p) => { bar.style.width = `${Math.round(p * 100)}%`; });
          row.remove();
          this.refresh().catch(() => {});
        } catch (e) { name.textContent = `${f.name}: ${e.message}`; row.classList.add('failed'); setTimeout(() => row.remove(), 8000); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
    await this.refresh().catch(() => {});
  }

  async send(file, editId, onProgress) {
    const type = file.type || ({ mov: 'video/quicktime', m4a: 'audio/mp4', md: 'text/markdown', txt: 'text/plain' }[file.name.split('.').pop().toLowerCase()] || '');
    if (file.size > LIMITS.singleUploadBytes) return this.sendParts(file, type, editId, onProgress);
    return this.xhr('POST', `/api/edits/${editId}/assets`, file, { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, onProgress);
  }

  // Over 95 MB: Cloudflare stops one request at 100 MB, so the file goes up in 50 MB parts that R2 joins. Up to 4 parts
  // go at once: one after another took 3 times as long as one request, all at once matched it (measured 2026-11-10).
  async sendParts(file, type, editId, onProgress) {
    const start = await api('POST', `/api/edits/${editId}/uploads`, { name: file.name, type, size: file.size });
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
            const r = await this.xhr('PUT', `/api/edits/${editId}/uploads/${n}`, piece, { 'X-Upload-Token': start.token }, (p) => {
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
    return api('POST', `/api/edits/${editId}/uploads/complete`, { token: start.token, parts });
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

  // ---- Adding clips from the Library or a Dashboard project ----

  async openPicker() {
    this.picked = new Set();
    $('edit-pick-msg').textContent = '';
    const from = $('edit-pick-from');
    from.innerHTML = '<option value="library">Library: every clip and image</option>';
    try {
      const { items } = await api('GET', '/api/projects');
      for (const p of items) from.append(Object.assign(document.createElement('option'), { value: p.id, textContent: `Dashboard: ${p.name}` }));
    } catch {}
    $('edit-pick-modal').hidden = false;
    this.loadPicker(true);
  }

  async loadPicker(reset) {
    const grid = $('edit-pick-grid');
    const from = $('edit-pick-from').value;
    if (reset) { grid.replaceChildren(); this.pickCursor = null; }
    let items = []; let next = null;
    try {
      if (from === 'library') {
        const q = new URLSearchParams({ kind: 'all', order: 'new' });
        if (this.pickCursor) q.set('cursor', this.pickCursor);
        ({ items, next_cursor: next } = await api('GET', `/api/tasks?${q}`));
      } else ({ items } = await api('GET', `/api/projects/${from}/tiles`));
    } catch (e) { $('edit-pick-msg').textContent = e.message; return; }
    this.pickCursor = next;
    $('edit-pick-more').hidden = !next;
    for (const t of items.filter((x) => x.state === 'success' && x.preview_url)) {
      const b = el('button', 'pick');
      b.append(t.kind === 'audio' ? el('span', 'pick-audio', KIND_ICON.audio) : t.kind === 'video'
        ? videoThumb(t.preview_url)
        : Object.assign(document.createElement('img'), { src: t.preview_url, alt: '', loading: 'lazy', decoding: 'async' }));
      const label = clipName(t);
      if (label) b.append(el('span', 'pick-label', label));
      b.addEventListener('click', () => {
        if (this.picked.has(t.id)) this.picked.delete(t.id); else this.picked.add(t.id);
        b.classList.toggle('on', this.picked.has(t.id));
        $('edit-pick-add').textContent = this.picked.size ? `Add ${this.picked.size}` : 'Add';
      });
      grid.append(b);
    }
    if (!grid.children.length) $('edit-pick-msg').textContent = 'Nothing finished here yet.';
  }

  async addPicked() {
    if (!this.picked?.size) { $('edit-pick-msg').textContent = 'Pick the clips to add'; return; }
    try {
      const r = await api('POST', `/api/edits/${this.edit}/clips`, { task_ids: [...this.picked] });
      $('edit-pick-modal').hidden = true;
      toast(`Added ${r.added}${r.skipped ? `, ${r.skipped} already in the bin` : ''}`);
      await this.refresh();
    } catch (e) { $('edit-pick-msg').textContent = e.message; }
  }

  // ---- Re-edit ----

  openReedit(o) {
    this.reeditOf = o;
    $('edit-reedit-name').textContent = o.label;
    $('edit-reedit-note').value = o.reedit?.note || '';
    $('edit-reedit-msg').textContent = '';
    $('edit-reedit-modal').hidden = false;
    $('edit-reedit-note').focus();
  }

  async sendReedit() {
    try {
      await api('POST', `/api/edit-outputs/${this.reeditOf.id}/reedit`, { note: $('edit-reedit-note').value });
      $('edit-reedit-modal').hidden = true;
      toast(`Your AI agent will re-edit ${this.reeditOf.label}`);
      await this.refresh();
    } catch (e) { $('edit-reedit-msg').textContent = e.message; }
  }

  // Every 5 seconds while the tab is open: the list, or the open project.
  tick() {
    if (document.hidden || this.root.hidden) return;
    (this.edit ? this.refresh() : this.loadList()).catch(() => {});
  }
}
