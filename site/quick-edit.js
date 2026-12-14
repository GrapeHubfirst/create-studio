// The quick editor (Video Editing, Quick edit on a finished ad, 2026-11-17). Christian: "edit the video ... cut
// something, shorten a clip, or edit audio ... on their own quickly, instead of having to ask Claude", then "it needs to
// be like a CapCut timeline where they could see the clips ... individual audio layers, caption layers", and "make sure
// it doesn't lag the browser and it's not slow".
//
// The timeline shows the ad's layers (render/layers.py): text cards, captions and overlays (shown, locked for now), the
// video clips as thumbnails, and the voice, music and sound effects as waveforms. The person splits at the playhead,
// picks a piece and deletes it, drags a picked piece's edge inward to shorten it, and sets each sound's volume or
// mutes it. The preview plays the result in the browser (cut spans skipped, the stems mixed live with the music ducked
// the way the render does it, web/duck-worklet.js). Save sends it as one quick change (adjust_ad), made on the
// finished video in seconds as the ad's next version. Nothing renders while editing.
//
// Speed: nothing is decoded in the browser to draw the timeline (thumbnails come as one strip image, waveforms as 20
// bytes a second); the tracks are drawn only for the visible part and only when something changes, and the moving
// playhead has its own small canvas, so playing never redraws the tracks.
import { api } from './api.js';
import {
  SOUNDS, DB_MIN, DB_MAX, MIN_CUT_S, MUSIC_DB, mergeCuts, skipCuts, afterCuts, beforeCuts, segments, trimCut, buildChanges, clock, summary,
  musicStart,
} from './shared/quick-edit.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const dbGain = (db) => 10 ** (db / 20);
const MUTE_DB = -40;
const DRIFT_S = 0.06;
const RULER_H = 22;
const EDGE_PX = 7;
const MAX_PX_PER_S = 400;
const PICKED = '#FFFFFF';   // the outline of a picked clip or sound, white in both looks
const LOCKED = 'Text, captions and overlays can’t be changed here yet. Re-edit asks your AI agent to change them.';

function b64bytes(s) {
  if (!s) return null;
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class QuickEditor {
  // songs: { list() -> the project's bin songs, upload(file, onProgress) -> the new bin song }, for Add music.
  constructor({ toast, onSaved, songs = null }) {
    this.toast = toast;
    this.onSaved = onSaved;
    this.songs = songs;
    this.root = null;
  }

  // ---- Opening and closing ----

  async open(output) {
    this.close();
    this.output = output;
    this.cuts = [];
    this.splits = [];
    this.volumes = { all: 0, main: 0, music: 0, sounds: 0 };
    this.music = null;          // an added song: {asset, url, start_s}, laid from start_s to the end (Add music)
    this.history = [];
    this.sel = null;            // {kind: 'segment', a, b} | {kind: 'track', key}
    this.drag = null;
    this.layers = null;
    this.duration = output.duration_s || 0;
    this.pps = 0;               // pixels per second on the timeline; 0 until fitted
    this.build();
    try {
      this.data = await api('GET', `/api/edit-outputs/${output.id}/editor`, undefined, { recoverVideo: true });
      const loaded = await this.fetchLayers(this.data);
      if (!this.root) return;   // closed while loading
      this.setLayers(loaded);
    } catch (e) {
      if (this.msg) this.msg.textContent = e.message;
      // The window stays covered, says what happened and offers another go; the raw error is never the headline (F118).
      if (this.openLoader && this.root) {
        const retry = el('button', 'pill-btn ghost', 'Try again');
        retry.type = 'button';
        retry.addEventListener('click', () => this.open(output));
        this.openLoader.replaceChildren(el('strong', '', 'The editor did not open'), el('span', 'ved-loader-sub', 'Check your internet, then try again.'), retry);
        this.openLoader.hidden = false;
        this.saveBtn.disabled = true;
      }
      return;
    }
    this.stemNames = Object.keys(this.data.stems || {});
    this.duration = this.layers?.duration_s || this.data.duration_s || this.duration;
    this.title.textContent = `Quick edit ${this.data.label}`;
    this.video.src = this.data.video_url;
    this.video.addEventListener('loadedmetadata', () => {
      if (!this.layers && this.video.duration) { this.duration = this.video.duration; this.fit(); }
    }, { once: true });
    this.rows = this.makeRows();
    this.renderHeads();
    this.showNote();
    this.fit();
    this.update();
    this.openLoader.hidden = true;
    if (!this.layers && this.data.layers_pending) this.waitForLayers(output.id);
  }

  // The layers and the thumbnail strip, downloaded together (both small). Freshly made ones skip the browser's copy:
  // the files are served as unchanging, and an older ad's are new under a name the browser may have asked for before.
  async fetchLayers(d, fresh = false) {
    const bust = (u) => (fresh ? `${u}&fresh=${Date.now()}` : u);
    const [layers, strip] = await Promise.all([
      d.timeline_url ? fetch(bust(d.timeline_url), fresh ? { cache: 'no-store' } : {}).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
      d.strip_url ? new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = bust(d.strip_url); }) : null,
    ]);
    return { layers, strip };
  }

  setLayers({ layers, strip }) {
    this.layers = layers;
    this.strip = strip;
    this.peaks = {};
    for (const [k, v] of Object.entries(layers?.peaks || {})) this.peaks[k] = b64bytes(v);
  }

  showNote() {
    const L = this.layers;
    this.oldNote.hidden = Boolean(L && !L.prepared);
    this.oldNote.textContent = !L
      ? (this.data?.layers_pending ? 'Getting this ad’s thumbnails and sound wave ready. It takes a few seconds, once.' : 'This ad shows as one clip with its sound.')
      : 'This ad was made before its captions and text were kept, so its timeline shows its shots and sound. Ads made from now on show every caption and text too.';
  }

  // An older ad's layers are being made on a render box (once): ask again every few seconds and fill the timeline in
  // when they are there, keeping whatever the person already changed.
  async waitForLayers(id) {
    const eta = Math.max(10, this.data.layers_eta_s || 45);
    const started = Date.now();
    const fill = this.tlLoader.querySelector('.ved-progress i');
    this.tlLoader.hidden = false;
    const tick = () => {
      if (!this.root || this.tlLoader.hidden) return;
      const gone = (Date.now() - started) / 1000;
      fill.style.width = `${Math.min(95, (gone / eta) * 100)}%`;
      const left = Math.max(0, Math.round(eta - gone));
      this.tlLoader.eta.textContent = left > 3 ? `About ${left} seconds` : 'Almost there';
      setTimeout(tick, 500);
    };
    tick();
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      if (!this.root || this.output?.id !== id) return;
      let d;
      try { d = await api('GET', `/api/edit-outputs/${id}/editor`); } catch { continue; }
      if (!d.timeline_url) continue;
      const loaded = await this.fetchLayers(d, true);
      if (!this.root || this.output?.id !== id || !loaded.layers) return;
      this.data = { ...this.data, ...d };
      this.setLayers(loaded);
      this.rows = this.makeRows();
      this.renderHeads();
      this.showNote();
      this.fit(true);
      this.update();
      fill.style.width = '100%';
      this.tlLoader.hidden = true;
      return;
    }
    if (this.root && this.output?.id === id) {
      this.tlLoader.hidden = true;
      this.msg.textContent = 'This ad’s thumbnails are taking longer than usual. You can still edit it; open it again in a minute to see them.';
    }
  }

  close() {
    if (!this.root) return;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    for (const m of [this.video, ...Object.values(this.audios || {}), this.musicAudio].filter(Boolean)) { try { m.pause(); m.removeAttribute('src'); m.load(); } catch { /* gone */ } }
    this.ctx?.close().catch(() => {});
    this.ctx = null; this.audios = null; this.gains = null; this.musicAudio = null;
    this.root.remove();
    this.root = null;
  }

  dirty() { return this.cuts.length > 0 || Object.values(this.volumes).some((v) => v) || Boolean(this.music); }

  // ---- The window ----

  build() {
    this.cols = null;           // the colours are read again, so a change of look shows
    const back = el('div', 'modal-backdrop ved-backdrop');
    const box = el('div', 'ved');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');

    const top = el('div', 'ved-top');
    this.title = el('strong', 'ved-title', `Quick edit ${this.output.label}`);
    const close = el('button', 'pill-btn ghost ved-small', 'Close');
    close.addEventListener('click', () => { if (this.dirty() && !confirm('Leave without saving? Your cuts and sound changes will be lost.')) return; this.close(); });
    this.saveBtn = el('button', 'pill-btn primary ved-small', 'Save');
    this.saveBtn.addEventListener('click', () => this.save());
    const right = el('div', 'ved-top-actions');
    right.append(close, this.saveBtn);
    top.append(this.title, right);

    const viewer = el('div', 'ved-viewer');
    this.video = Object.assign(document.createElement('video'), { playsInline: true, preload: 'auto' });
    this.video.className = 'ved-video';
    this.video.addEventListener('click', () => this.toggle());
    viewer.append(this.video);

    const bar = el('div', 'ved-bar');
    this.playBtn = el('button', 'pill-btn ghost ved-small ved-play', 'Play');
    this.playBtn.addEventListener('click', () => this.toggle());
    this.time = el('span', 'ved-time num', '0:00.0 / 0:00.0');
    const tool = (label, title, fn) => { const b = el('button', 'pill-btn ghost ved-small', label); b.title = title; b.addEventListener('click', fn); return b; };
    this.splitBtn = tool('Split', 'Split at the playhead (S)', () => this.split());
    this.delBtn = tool('Delete', 'Delete the picked piece (Delete)', () => this.deleteSel());
    this.undoBtn = tool('Undo', 'Undo (⌘Z or Ctrl+Z)', () => this.undo());
    const tools = el('div', 'ved-tools');
    tools.append(this.splitBtn, this.delBtn, this.undoBtn);
    // Add music (2026-11-26): a song from this project's bin becomes the ad's own Music track, under the voice.
    if (this.songs) {
      this.musicBtn = tool('Add music', 'Add a song from this project as the ad’s music', () => this.toggleSongs());
      tools.append(this.musicBtn);
    }
    // The volume of the picked sound, or of the whole ad when no sound is picked.
    const vol = el('div', 'ved-vol');
    this.volName = el('span', 'ved-vol-name', 'Volume: whole ad');
    this.volInput = Object.assign(document.createElement('input'), { type: 'range', min: DB_MIN, max: DB_MAX, step: 1, value: 0 });
    this.volInput.setAttribute('aria-label', 'Volume in dB');
    this.volVal = el('span', 'ved-vol-val num', 'Normal');
    this.muteBtn = el('button', 'pill-btn ghost ved-small', 'Mute');
    this.volInput.addEventListener('pointerdown', () => this.remember());
    this.volInput.addEventListener('keydown', () => this.remember());
    this.volInput.addEventListener('input', () => this.setVolume(Number(this.volInput.value)));
    this.volInput.addEventListener('dblclick', () => { this.remember(); this.setVolume(0); });
    this.muteBtn.addEventListener('click', () => { this.remember(); const t = this.volTarget(); this.setVolume(this.volumes[t] <= MUTE_DB ? 0 : MUTE_DB); });
    vol.append(this.volName, this.volInput, this.volVal, this.muteBtn);
    const zoom = el('div', 'ved-zoom');
    const zOut = tool('−', 'Zoom out', () => this.zoomBy(1 / 1.6));
    const zIn = tool('+', 'Zoom in', () => this.zoomBy(1.6));
    zOut.setAttribute('aria-label', 'Zoom out'); zIn.setAttribute('aria-label', 'Zoom in');
    zoom.append(zOut, zIn);
    bar.append(this.playBtn, this.time, tools, vol, zoom);
    this.songPanel = el('div', 'ved-songs');
    this.songPanel.hidden = true;

    const tl = el('div', 'ved-tl');
    this.heads = el('div', 'ved-heads');
    this.scroller = el('div', 'ved-scroll');
    this.stage = el('div', 'ved-stage');
    this.tracks = el('canvas', 'ved-tracks');
    this.head = el('canvas', 'ved-playhead');
    this.tracks.setAttribute('aria-label', 'Timeline: click the ruler to move the playhead, click a clip to pick it');
    this.stage.append(this.tracks, this.head);
    this.spacer = el('div', 'ved-spacer');
    this.scroller.append(this.stage, this.spacer);
    tl.append(this.heads, this.scroller);
    this.scroller.addEventListener('scroll', () => this.paint(), { passive: true });
    this.scroller.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    this.bindPointer();

    const foot = el('div', 'ved-foot');
    this.summaryLine = el('span', 'muted ved-summary', 'No changes yet');
    this.oldNote = el('span', 'muted ved-summary', 'This ad was made before its layers were kept, so it shows as one clip with its sound. Ads made from now on show every clip, caption and sound.');
    this.oldNote.hidden = true;
    this.msg = el('span', 'msg ved-msg');
    foot.append(this.summaryLine, this.oldNote, this.msg);

    // Loading, shown big (Christian, 2026-11-18: "the loading needs to be more prominent"): over the whole editor while
    // it opens, and over the timeline while an older ad's thumbnails are made.
    this.openLoader = this.loader('Opening the editor…', '');
    this.tlLoader = this.loader('Getting this ad ready to edit', 'Only the first time. You can play the ad while it works.', true);
    this.tlLoader.hidden = true;
    tl.append(this.tlLoader);
    box.append(top, viewer, bar, this.songPanel, tl, foot, this.openLoader);
    back.append(box);
    back.addEventListener('pointerdown', (e) => { if (e.target === back && !this.dirty()) this.close(); });
    this.onKey = (e) => this.key(e);
    document.addEventListener('keydown', this.onKey);
    this.onResize = () => { this.fit(true); };
    window.addEventListener('resize', this.onResize);
    document.body.append(back);
    this.root = back;
    this.loop();
  }

  loader(title, sub, progress = false) {
    const l = el('div', 'ved-loader');
    l.setAttribute('role', 'status');
    const dots = el('div', 'ved-dots');
    for (let i = 0; i < 5; i++) dots.append(el('i'));
    l.append(dots, el('strong', '', title));
    if (progress) {
      const bar = el('div', 'ved-progress');
      bar.append(el('i'));
      l.append(bar);
      l.eta = el('span', 'ved-loader-sub num', '');
      l.append(l.eta);
    }
    if (sub) l.append(el('span', 'ved-loader-sub', sub));
    return l;
  }

  // The tracks this ad has, top to bottom as in CapCut: words and pictures above the video, sound below.
  makeRows() {
    const L = this.layers;
    const rows = [];
    if (L?.texts?.length) rows.push({ key: 'texts', label: 'Text', h: 26, locked: true, items: L.texts, word: (x) => x.text });
    if (L?.captions?.length) rows.push({ key: 'captions', label: 'Captions', h: 26, locked: true, items: L.captions, word: (x) => x.text });
    if (L?.overlays?.length) rows.push({ key: 'overlays', label: 'Overlays', h: 26, locked: true, items: L.overlays, word: (x) => x.name });
    rows.push({ key: 'video', label: 'Video', h: 54 });
    // A sound track for each stem the ad has (an ad rendered with stems but before layers still gets them, as one
    // block each); an ad from before stems has one track, the ad's own sound.
    const stems = this.stemNames;
    const whole = [{ s: 0, e: this.duration }];
    // An added song is the Music track from where it starts, in place of any music the ad had; it can be dragged.
    const added = this.music ? { key: 'music', label: 'Music', h: 32, audio: 'music', added: true, items: [{ s: this.music.start_s, e: this.duration, name: this.music.asset }] } : null;
    if (stems.includes('main')) rows.push({ key: 'main', label: L?.main?.label || 'Voice', h: 36, audio: 'main', items: [{ s: 0, e: this.duration, name: L?.main?.name }] });
    else rows.push({ key: 'all', label: 'Ad sound', h: 36, audio: 'all', items: whole });
    if (added) rows.push(added);
    else if (stems.includes('music')) rows.push({ key: 'music', label: 'Music', h: 32, audio: 'music', items: L?.music?.length ? L.music : whole });
    if (stems.includes('sounds')) rows.push({ key: 'sounds', label: 'Sound effects', h: 30, audio: 'sounds', items: L?.sounds?.length ? L.sounds : whole });
    let y = RULER_H;
    for (const r of rows) { r.y = y; y += r.h + 4; }
    this.tracksH = y;
    this.clips = L?.clips?.length ? L.clips : [{ name: this.data?.label || 'Ad', s: 0, e: this.duration }];
    return rows;
  }

  renderHeads() {
    this.heads.replaceChildren(el('div', 'ved-head-ruler'));
    for (const r of this.rows) {
      const h = el('button', `ved-head${r.locked ? ' locked' : ''}${r.audio ? ' audio' : ''}`);
      h.style.height = `${r.h}px`;
      h.dataset.key = r.key;
      h.append(el('span', 'ved-head-name', r.label)); h.lastChild.setAttribute('translate', 'no');
      if (r.audio) h.append(el('span', 'ved-head-db num', ''));
      if (r.locked) h.title = LOCKED;
      h.addEventListener('click', () => {
        if (r.audio) this.pick({ kind: 'track', key: r.audio });
        else if (r.locked) this.msg.textContent = LOCKED;
      });
      this.heads.append(h);
    }
    this.stage.style.height = `${this.tracksH}px`;
    this.heads.style.height = `${this.tracksH}px`;
  }

  key(e) {
    if (!this.root) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (this.sel) this.pick(null);
      else if (!this.dirty()) this.close();
      else this.msg.textContent = 'You have changes. Save them, or click Close to leave without saving.';
      return;
    }
    if (e.target.closest?.('input, textarea, select')) return;
    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); this.undo(); return; }
    if (mod && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); this.split(); return; }
    if (mod) return;
    if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); this.toggle(); }
    else if (e.key === 's' || e.key === 'S') { e.preventDefault(); this.split(); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); this.deleteSel(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const step = (e.shiftKey ? 1 : 1 / (this.layers?.fps || 30)) * (e.key === 'ArrowLeft' ? -1 : 1);
      this.seekShown(this.shownNow() + step);
    } else if (e.key === '=' || e.key === '+') this.zoomBy(1.6);
    else if (e.key === '-') this.zoomBy(1 / 1.6);
  }

  // ---- Time: the ad as it is now (the video's own clock) and the timeline (after the cuts) ----

  shownTotal() { return afterCuts(this.duration, this.cuts); }
  shownNow() { return afterCuts(this.video?.currentTime || 0, this.cuts); }
  xOf(shown) { return shown * this.pps - this.scroller.scrollLeft; }
  shownAt(clientX) { const r = this.scroller.getBoundingClientRect(); return Math.max(0, Math.min(this.shownTotal(), (clientX - r.left + this.scroller.scrollLeft) / this.pps)); }

  seekShown(shown) {
    const t = Math.max(0, Math.min(this.duration, skipCuts(beforeCuts(Math.max(0, shown), this.cuts), this.cuts)));
    this.video.currentTime = t;
    for (const a of Object.values(this.audios || {})) a.currentTime = t;
    this.syncMusic(true);
    this.headDirty = true;
  }

  // ---- Zoom and scroll ----

  fit(keep = false) {
    if (!this.root || !this.duration) return;
    const w = Math.max(200, this.scroller.clientWidth - 16);
    const fitPps = w / Math.max(0.5, this.shownTotal());
    this.minPps = fitPps;
    this.pps = keep && this.pps ? Math.max(fitPps, this.pps) : fitPps;
    this.layout();
  }

  zoomBy(k, clientX = null) {
    if (!this.pps) return;
    const r = this.scroller.getBoundingClientRect();
    const anchorX = clientX == null ? Math.max(0, Math.min(r.width, this.xOf(this.shownNow()))) : clientX - r.left;
    const anchorT = (anchorX + this.scroller.scrollLeft) / this.pps;
    this.pps = Math.max(this.minPps, Math.min(MAX_PX_PER_S, this.pps * k));
    this.layout();
    this.scroller.scrollLeft = Math.max(0, anchorT * this.pps - anchorX);
    this.paint();
  }

  wheel(e) {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX); return; }
    // A plain vertical wheel scrolls the timeline sideways, as editors do.
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && this.scroller.scrollWidth > this.scroller.clientWidth) {
      e.preventDefault();
      this.scroller.scrollLeft += e.deltaY;
    }
  }

  layout() {
    this.spacer.style.width = `${Math.ceil(this.shownTotal() * this.pps) + 16}px`;
    this.paint();
  }

  // ---- Picking, splitting, deleting, trimming ----

  remember() {
    this.history.push({ cuts: this.cuts.map((c) => ({ ...c })), splits: [...this.splits], volumes: { ...this.volumes }, music: this.music && { ...this.music } });
    if (this.history.length > 100) this.history.shift();
  }

  undo() {
    const h = this.history.pop();
    if (!h) return;
    const songChanged = (h.music?.asset || null) !== (this.music?.asset || null);
    this.cuts = h.cuts; this.splits = h.splits; this.volumes = h.volumes; this.music = h.music;
    this.sel = null;
    if (songChanged) this.songsChanged();
    else { this.rows = this.makeRows(); this.syncMusic(true); }
    this.applyGains();
    this.layout();
    this.update();
  }

  // ---- Add music ----

  async toggleSongs() {
    if (!this.songPanel.hidden) { this.songPanel.hidden = true; return; }
    this.songPanel.hidden = false;
    this.songPanel.replaceChildren(el('span', 'muted', 'Loading your songs…'));
    let list = [];
    try { list = await this.songs.list(); } catch (e) { this.songPanel.replaceChildren(el('span', 'msg', e.message)); return; }
    if (!this.root || this.songPanel.hidden) return;
    const head = el('div', 'ved-songs-head');
    head.append(el('span', 'muted', 'Pick a song for the music. It plays under the voice, from where you drag it to the end of the ad.'));
    const shut = el('button', 'pill-btn ghost ved-small', 'Close');
    shut.addEventListener('click', () => { this.songPanel.hidden = true; });
    head.append(shut);
    const row = el('div', 'ved-songs-list');
    for (const a of list) {
      const b = el('button', 'pill-btn ghost ved-small');
      b.classList.toggle('picked', this.music?.asset === a.name);
      const name = el('span', '', a.name);
      name.setAttribute('translate', 'no');
      b.append(name);
      if (a.duration_s) b.append(el('span', 'muted num', ` ${clock(a.duration_s)}`));
      b.addEventListener('click', () => this.pickSong(a));
      row.append(b);
    }
    if (!list.length) row.append(el('span', 'muted', 'No songs in this project yet. Upload one.'));
    const file = Object.assign(document.createElement('input'), { type: 'file', accept: 'audio/*,.mp3,.wav,.m4a', hidden: true });
    const up = el('button', 'pill-btn ghost ved-small', 'Upload a song');
    up.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      up.disabled = true;
      try {
        const a = await this.songs.upload(f, (p) => { up.textContent = `Uploading ${Math.round(p * 100)}%`; });
        if (this.root) this.pickSong(a);
      } catch (e) { up.disabled = false; up.textContent = 'Upload a song'; this.msg.textContent = e.message; }
    });
    row.append(up, file);
    if (this.music) {
      const rm = el('button', 'pill-btn ghost ved-small', 'Remove the added song');
      rm.addEventListener('click', () => { this.remember(); this.music = null; this.songsChanged(); this.songPanel.hidden = true; this.update(); });
      row.append(rm);
    }
    this.songPanel.replaceChildren(head, row);
  }

  pickSong(a) {
    if (!a?.preview_url) { this.msg.textContent = 'That song can’t be played. Upload it again.'; return; }
    this.remember();
    this.music = { asset: a.name, url: a.preview_url, start_s: this.music?.start_s || 0 };
    this.volumes.music = 0;
    this.songPanel.hidden = true;
    this.songsChanged();
    this.pick({ kind: 'track', key: 'music' });
    this.msg.textContent = 'Drag the music bar to choose where it starts.';
  }

  // The tracks and the preview's sound are made again for the new song (or none).
  songsChanged() {
    this.resetAudio();
    this.rows = this.makeRows();
    this.renderHeads();
    this.layout();
  }

  pick(sel) {
    this.sel = sel;
    this.msg.textContent = '';
    this.update();
  }

  split() {
    if (!this.data) return;
    const t = this.video.currentTime;
    if (t <= 0.02 || t >= this.duration - 0.02 || this.splits.some((s) => Math.abs(s - t) < 0.02)) {
      this.msg.textContent = 'Move the playhead to where you want to cut first (click the ruler or press Play), then press Split.';
      return;
    }
    this.msg.textContent = '';
    this.remember();
    this.splits.push(t);
    this.update();
  }

  deleteSel() {
    if (this.sel?.kind !== 'segment') { this.msg.textContent = 'Click a piece of the video on the timeline first, then click Delete.'; return; }
    const { a, b } = this.sel;
    const next = mergeCuts([...this.cuts, { from_s: a, to_s: b }], this.duration);
    if (afterCuts(this.duration, next) < 0.5) { this.msg.textContent = 'That would leave less than half a second of the ad.'; return; }
    this.remember();
    this.cuts = next;
    this.sel = null;
    this.seekShown(afterCuts(a, this.cuts));
    this.layout();
    this.update();
  }

  bindPointer() {
    const c = this.stage;
    c.addEventListener('pointerdown', (e) => {
      if (!this.data || !this.pps) return;
      const r = c.getBoundingClientRect();
      const y = e.clientY - r.top;
      const shown = this.shownAt(e.clientX);
      c.setPointerCapture(e.pointerId);
      if (y < RULER_H) { this.drag = { mode: 'scrub' }; this.seekShown(shown); return; }
      const row = this.rows.find((rw) => y >= rw.y && y < rw.y + rw.h);
      if (!row) { this.pick(null); return; }
      if (row.key === 'video') {
        // A picked piece's edge is a handle: dragging it inward shortens the piece.
        if (this.sel?.kind === 'segment') {
          const xa = this.xOf(afterCuts(this.sel.a, this.cuts)); const xb = this.xOf(afterCuts(this.sel.b, this.cuts));
          const x = e.clientX - r.left;
          const edge = Math.abs(x - xa) <= EDGE_PX ? 'start' : Math.abs(x - xb) <= EDGE_PX ? 'end' : null;
          if (edge) { this.drag = { mode: 'trim', edge, x0: e.clientX, seg: { ...this.sel }, preview: null }; return; }
        }
        const t = beforeCuts(shown, this.cuts);
        const seg = this.segs.find((s) => t >= s.a && t < s.b);
        this.pick(seg ? { kind: 'segment', a: seg.a, b: seg.b } : null);
        return;
      }
      if (row.audio) {
        // The added song is dragged along its track to start later or sooner.
        if (row.added) this.drag = { mode: 'music', x0: e.clientX, start0: this.music.start_s, moved: false };
        this.pick({ kind: 'track', key: row.audio });
        return;
      }
      if (row.locked) { this.pick(null); this.msg.textContent = LOCKED; }
    });
    c.addEventListener('pointermove', (e) => {
      if (this.drag?.mode === 'music') {
        const d = (e.clientX - this.drag.x0) / this.pps;
        if (!this.drag.moved && Math.abs(d * this.pps) < 3) return;
        if (!this.drag.moved) { this.remember(); this.drag.moved = true; }
        const shown = Math.max(0, afterCuts(this.drag.start0, this.cuts) + d);
        this.music.start_s = musicStart(beforeCuts(shown, this.cuts), 0, this.duration);
        const row = this.rows.find((rw) => rw.added);
        if (row) row.items[0].s = this.music.start_s;
        this.syncMusic(true);
        this.paint();
        return;
      }
      if (this.drag?.mode === 'scrub') this.seekShown(this.shownAt(e.clientX));
      else if (this.drag?.mode === 'trim') {
        const d = (e.clientX - this.drag.x0) / this.pps;
        this.drag.preview = trimCut(this.drag.seg, this.drag.edge, d, this.layers?.fps || 30);
        if ((this.drag.edge === 'start' ? d : -d) < -0.05 && !this.drag.told) {
          this.drag.told = true;
          this.msg.textContent = 'A clip can only get shorter here. Making one longer needs a Re-edit.';
        }
        this.paint();
      } else if (this.sel?.kind === 'segment' && this.pps) {
        // The cursor shows when it is over a handle.
        const r = c.getBoundingClientRect(); const x = e.clientX - r.left; const y = e.clientY - r.top;
        const vrow = this.rows.find((rw) => rw.key === 'video');
        const over = vrow && y >= vrow.y && y < vrow.y + vrow.h
          && [this.sel.a, this.sel.b].some((t) => Math.abs(x - this.xOf(afterCuts(t, this.cuts))) <= EDGE_PX);
        c.style.cursor = over ? 'ew-resize' : '';
      } else if (this.music && this.pps) {
        const y = e.clientY - c.getBoundingClientRect().top;
        const mrow = this.rows.find((rw) => rw.added);
        c.style.cursor = mrow && y >= mrow.y && y < mrow.y + mrow.h ? 'grab' : '';
      }
    });
    const end = () => {
      if (this.drag?.mode === 'trim' && this.drag.preview) {
        this.remember();
        const cut = this.drag.preview;
        this.cuts = mergeCuts([...this.cuts, cut], this.duration);
        const seg = this.drag.seg;
        this.sel = this.drag.edge === 'start' ? { kind: 'segment', a: cut.to_s, b: seg.b } : { kind: 'segment', a: seg.a, b: cut.from_s };
        this.layout();
        this.update();
      }
      if (this.drag?.mode === 'music' && this.drag.moved) this.update();
      this.drag = null;
      this.paint();
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }

  // ---- Sound ----

  volTarget() { return this.sel?.kind === 'track' ? this.sel.key : 'all'; }

  setVolume(db) {
    const t = this.volTarget();
    this.volumes[t] = Math.max(MUTE_DB, Math.min(DB_MAX, db));
    this.applyGains();
    this.update();
  }

  // The preview's sound is built again on the next Play (a song was added, changed or taken away). A video element can
  // feed only one audio graph, so the editor's video is made again too when it fed the old one.
  resetAudio() {
    this.video.pause();
    for (const m of [...Object.values(this.audios || {}), this.musicAudio].filter(Boolean)) { try { m.pause(); m.removeAttribute('src'); m.load(); } catch { /* gone */ } }
    this.ctx?.close().catch(() => {});
    if (this.videoInGraph) this.replaceVideo();
    this.ctx = null; this.audios = null; this.gains = null; this.musicAudio = null; this.videoInGraph = false;
    this.video.muted = false;
    if (this.playBtn) this.playBtn.textContent = 'Play';
  }

  replaceVideo() {
    const old = this.video;
    const v = Object.assign(document.createElement('video'), { playsInline: true, preload: 'auto', className: old.className });
    v.addEventListener('click', () => this.toggle());
    v.src = old.src;
    const t = old.currentTime;
    v.addEventListener('loadedmetadata', () => { v.currentTime = t; }, { once: true });
    old.replaceWith(v);
    try { old.removeAttribute('src'); old.load(); } catch { /* gone */ }
    this.video = v;
  }

  ensureAudio() {
    if (this.ctx) return;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.gains = {};
    const all = ctx.createGain();
    this.gains.all = all;
    // An added song stands in for the ad's own music stem.
    const stemNames = this.stemNames.filter((s) => !(s === 'music' && this.music));
    if (!stemNames.length && !this.music) {
      ctx.createMediaElementSource(this.video).connect(all);
      this.videoInGraph = true;
      all.connect(ctx.destination);
      this.applyGains();
      return;
    }
    // The stems carry the sound; the video only gives the picture (an ad without stems: the video's own sound is the voice).
    this.audios = {};
    const mix = ctx.createGain();
    const src = {};
    if (!stemNames.length) {
      const g = ctx.createGain();
      ctx.createMediaElementSource(this.video).connect(g);
      this.videoInGraph = true;
      src.main = g;
    } else this.video.muted = true;
    if (this.music) {
      const a = new Audio();
      a.preload = 'auto';
      a.loop = true;
      a.src = this.music.url;
      this.musicAudio = a;
      const g = ctx.createGain();
      ctx.createMediaElementSource(a).connect(g);
      this.gains.music = g;
      src.music = g;
    }
    for (const s of stemNames) {
      const a = new Audio();
      a.preload = 'auto';
      a.src = this.data.stems[s];
      this.audios[s] = a;
      const g = ctx.createGain();
      ctx.createMediaElementSource(a).connect(g);
      this.gains[s] = g;
      src[s] = g;
    }
    if (src.main) src.main.connect(mix);
    if (src.sounds) src.sounds.connect(mix);
    if (src.music) {
      const plain = () => src.music.connect(mix);
      if (!ctx.audioWorklet) plain();
      else {
        ctx.audioWorklet.addModule('/duck-worklet.js').then(() => {
          if (!this.ctx) return;
          const duck = new AudioWorkletNode(ctx, 'duck', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2] });
          src.music.connect(duck, 0, 0);
          if (src.main) src.main.connect(duck, 0, 1);
          duck.connect(mix);
        }).catch(plain);
      }
    }
    // The render limits the mix at 0.95; a fast compressor stands in for it here.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -1; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.1;
    mix.connect(all); all.connect(limit); limit.connect(ctx.destination);
    this.applyGains();
  }

  applyGains() {
    if (!this.gains) return;
    for (const [k, g] of Object.entries(this.gains)) {
      const v = this.volumes[k] || 0;
      // The added song plays from its file, so the preview lays it at the music level the save will use.
      g.gain.value = v <= MUTE_DB ? 0 : dbGain(k === 'music' && this.music ? MUSIC_DB + v : v);
    }
  }

  // The added song follows the picture: silent before it starts, then looped, kept within a few frames.
  syncMusic(force = false) {
    const a = this.musicAudio;
    if (!a || !this.music) return;
    const t = this.video.currentTime - this.music.start_s;
    if (t < 0 || this.video.paused) {
      if (!a.paused) a.pause();
      if (t < 0) { if (a.currentTime) a.currentTime = 0; return; }
      if (!force) return;
    }
    const d = a.duration;
    const want = d && Number.isFinite(d) ? t % d : t;
    if (force || Math.abs(a.currentTime - want) > DRIFT_S * 2) a.currentTime = want;
    if (!this.video.paused && a.paused) a.play().catch(() => {});
  }

  async toggle() {
    if (!this.data) return;
    if (this.video.paused) {
      this.ensureAudio();
      await this.ctx.resume().catch(() => {});
      if (this.video.currentTime >= this.duration - 0.05) this.video.currentTime = 0;
      this.video.currentTime = skipCuts(this.video.currentTime, this.cuts);
      for (const a of Object.values(this.audios || {})) a.currentTime = this.video.currentTime;
      await this.video.play().catch(() => {});
      for (const a of Object.values(this.audios || {})) a.play().catch(() => {});
      this.syncMusic(true);
    } else {
      this.video.pause();
      for (const a of Object.values(this.audios || {})) a.pause();
      this.musicAudio?.pause();
    }
    this.playBtn.textContent = this.video.paused ? 'Play' : 'Pause';
  }

  // Each frame: skip cut spans, keep the stems on the picture's clock, and move the playhead (its own small canvas).
  // The tracks are drawn only when something changed (paint()).
  loop() {
    let lastT = -1;
    const step = () => {
      if (!this.root) return;
      const v = this.video;
      if (!v.paused) {
        const to = skipCuts(v.currentTime, this.cuts);
        if (to !== v.currentTime) { v.currentTime = to; for (const a of Object.values(this.audios || {})) a.currentTime = to; }
        for (const a of Object.values(this.audios || {})) if (Math.abs(a.currentTime - v.currentTime) > DRIFT_S) a.currentTime = v.currentTime;
        this.syncMusic(to !== v.currentTime);
        if (v.ended || v.currentTime >= this.duration - 0.02) {
          v.pause(); for (const a of Object.values(this.audios || {})) a.pause(); this.musicAudio?.pause(); this.playBtn.textContent = 'Play';
        }
        // Keep the playhead in view while playing: a page at a time, not a scroll every frame.
        const x = this.xOf(this.shownNow());
        if (x > this.scroller.clientWidth - 24 || x < 0) this.scroller.scrollLeft = Math.max(0, this.shownNow() * this.pps - 40);
      }
      if (v.currentTime !== lastT || this.headDirty) {
        lastT = v.currentTime;
        this.headDirty = false;
        this.time.textContent = `${clock(this.shownNow())} / ${clock(this.shownTotal())}`;
        this.drawHead();
      }
      if (this.tracksDirty) { this.tracksDirty = false; this.drawTracks(); }
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  paint() { this.tracksDirty = true; this.headDirty = true; }

  // ---- Drawing ----

  sizeCanvas(c) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.scroller.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.tracksH * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; c.style.width = `${this.scroller.clientWidth}px`; c.style.height = `${this.tracksH}px`; }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return g;
  }

  colors() {
    if (!this.cols) {
      const css = getComputedStyle(this.root);
      const v = (n, fb) => css.getPropertyValue(n).trim() || fb;
      this.cols = { text: v('--text', '#EDEDEF'), text2: v('--text-2', '#9C9CA3'), text3: v('--text-3', '#82828A'), raise: v('--raise', '#1C1C1F'), line: v('--line-2', 'rgba(255,255,255,.14)'), line1: v('--line', 'rgba(255,255,255,.08)'), panel: v('--panel', '#141416') };
    }
    return this.cols;
  }

  drawHead() {
    if (!this.root || !this.pps || !this.rows) return;
    const g = this.sizeCanvas(this.head);
    const W = this.scroller.clientWidth;
    g.clearRect(0, 0, W, this.tracksH);
    const x = this.xOf(this.shownNow());
    if (x < -2 || x > W + 2) return;
    const { text } = this.colors();
    g.fillStyle = text;
    g.fillRect(Math.round(x) - 1, 0, 2, this.tracksH);
    g.beginPath(); g.moveTo(x - 6, 0); g.lineTo(x + 6, 0); g.lineTo(x, 8); g.closePath(); g.fill();
  }

  drawTracks() {
    if (!this.root || !this.pps || !this.rows) return;
    const g = this.sizeCanvas(this.tracks);
    const W = this.scroller.clientWidth;
    const C = this.colors();
    g.clearRect(0, 0, W, this.tracksH);
    const t0 = this.scroller.scrollLeft / this.pps;            // visible span, on the timeline
    const t1 = t0 + W / this.pps;
    const cuts = this.drag?.preview ? mergeCuts([...this.cuts, this.drag.preview], this.duration) : this.cuts;
    const show = (t) => afterCuts(t, cuts);
    const X = (shown) => shown * this.pps - this.scroller.scrollLeft;
    g.font = '11px Archivo, Helvetica Neue, Arial, sans-serif';
    g.textBaseline = 'middle';

    // The ruler: a tick every so often, labelled.
    const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const stepS = steps.find((s) => s * this.pps >= 70) || 600;
    g.fillStyle = C.text3; g.strokeStyle = C.line1;
    for (let s = Math.floor(t0 / stepS) * stepS; s <= t1; s += stepS) {
      const x = Math.round(X(s)) + 0.5;
      g.fillRect(x, RULER_H - 7, 1, 7);
      g.fillText(clock(s).replace(/\.0$/, ''), x + 3, 9);
    }

    const block = (x0, x1, row, fill) => {
      const a = Math.max(-2, x0); const b = Math.min(W + 2, x1);
      if (b - a < 0.5) return null;
      g.fillStyle = fill;
      g.beginPath(); g.roundRect(a, row.y, b - a, row.h, 5); g.fill();
      return [a, b];
    };
    const label = (txt, x0, x1, row, color) => {
      if (!txt || x1 - x0 < 24) return;
      g.save(); g.beginPath(); g.rect(x0 + 5, row.y, x1 - x0 - 10, row.h); g.clip();
      g.fillStyle = color; g.fillText(txt, Math.max(x0, 0) + 6, row.y + row.h / 2);
      g.restore();
    };

    for (const row of this.rows) {
      // Words and pictures: shown, locked.
      if (row.locked) {
        g.globalAlpha = 0.8;
        for (const it of row.items) {
          const a = show(it.s); const b = show(it.e);
          if (b - a < 0.01 || b < t0 || a > t1) continue;
          const r = block(X(a) + 0.5, X(b) - 0.5, row, C.raise);
          if (r) label(row.word(it), r[0], r[1], row, C.text2);
        }
        g.globalAlpha = 1;
        continue;
      }
      if (row.key === 'video') { this.drawVideo(g, row, cuts, t0, t1, X, C, block, label); continue; }
      if (row.audio) this.drawAudio(g, row, cuts, t0, t1, X, C, block, label);
    }
  }

  drawVideo(g, row, cuts, t0, t1, X, C, block, label) {
    this.segs = segments(this.clips, this.splits, this.cuts, this.duration);
    const segs = this.drag?.preview ? segments(this.clips, this.splits, cuts, this.duration) : this.segs;
    const S = this.layers?.strip;
    const slot = row.h * (9 / 16);
    for (const seg of segs) {
      const a = afterCuts(seg.a, cuts); const b = afterCuts(seg.b, cuts);
      if (b < t0 || a > t1) continue;
      const r = block(X(a) + 0.5, X(b) - 0.5, row, C.raise);
      if (!r) continue;
      if (this.strip && S) {
        g.save(); g.beginPath(); g.roundRect(r[0], row.y, r[1] - r[0], row.h, 5); g.clip();
        const first = Math.floor((Math.max(0, r[0]) - X(a)) / slot);
        for (let k = Math.max(0, first); ; k++) {
          const x = X(a) + k * slot;
          if (x > r[1] || x > this.scroller.clientWidth) break;
          const orig = beforeCuts(a + (k * slot + slot / 2) / this.pps, cuts);
          const i = Math.min(S.count - 1, Math.max(0, Math.floor(orig / S.every_s)));
          g.drawImage(this.strip, (i % S.cols) * S.w, Math.floor(i / S.cols) * S.h, S.w, S.h, x, row.y, slot, row.h);
        }
        g.restore();
      }
      if (seg.name && r[1] - r[0] > 40) {
        g.save(); g.beginPath(); g.rect(r[0], row.y, r[1] - r[0], row.h); g.clip();
        const tw = Math.min(g.measureText(seg.name).width + 10, r[1] - r[0] - 6);
        g.fillStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.roundRect(Math.max(r[0], 0) + 3, row.y + 3, tw, 16, 4); g.fill();
        g.fillStyle = '#FFFFFF'; g.fillText(seg.name, Math.max(r[0], 0) + 8, row.y + 11);
        g.restore();
      }
    }
    // The picked piece: an outline and its two handles.
    if (this.sel?.kind === 'segment') {
      const a = X(afterCuts(this.drag?.preview && this.drag.edge === 'start' ? this.drag.preview.to_s : this.sel.a, cuts));
      const b = X(afterCuts(this.drag?.preview && this.drag.edge === 'end' ? this.drag.preview.from_s : this.sel.b, cuts));
      // White, in both looks (Christian, 2026-11-18), with a thin dark edge so it shows on light thumbnails too.
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 4;
      g.beginPath(); g.roundRect(a + 1, row.y + 1, b - a - 2, row.h - 2, 5); g.stroke();
      g.strokeStyle = PICKED; g.lineWidth = 2;
      g.beginPath(); g.roundRect(a + 1, row.y + 1, b - a - 2, row.h - 2, 5); g.stroke();
      g.fillStyle = PICKED;
      for (const x of [a + 1, b - 5]) { g.beginPath(); g.roundRect(x, row.y + row.h / 2 - 9, 4, 18, 2); g.fill(); }
    }
    // A thin mark where a cut closed up, so the jump shows.
    g.fillStyle = C.text3;
    for (const c of cuts) {
      const x = X(afterCuts(c.from_s, cuts));
      if (x >= 0 && x <= this.scroller.clientWidth) g.fillRect(Math.round(x) - 0.5, row.y - 2, 1, 4);
    }
  }

  drawAudio(g, row, cuts, t0, t1, X, C, block, label) {
    const picked = this.sel?.kind === 'track' && this.sel.key === row.audio;
    const db = this.volumes[row.audio] || 0;
    const gain = db <= MUTE_DB ? 0 : Math.sqrt(dbGain(db));   // the waveform is on a square-root scale
    const pk = row.added ? null : this.peaks[row.key === 'all' ? 'main' : row.key];   // a new song has no waveform yet
    const rate = this.layers?.peaks_per_s || 20;
    for (const it of row.items) {
      const a = afterCuts(it.s, cuts); const b = afterCuts(it.e, cuts);
      if (b - a < 0.01 || b < t0 || a > t1) continue;
      const r = block(X(a) + 0.5, X(b) - 0.5, row, C.raise);
      if (!r) continue;
      if (pk) {
        g.fillStyle = C.text2;
        const mid = row.y + row.h / 2;
        const x0 = Math.max(0, Math.floor(r[0])); const x1 = Math.min(this.scroller.clientWidth, Math.ceil(r[1]));
        for (let x = x0; x < x1; x += 2) {
          const s0 = beforeCuts((x + this.scroller.scrollLeft) / this.pps, cuts);
          const s1 = beforeCuts((x + 2 + this.scroller.scrollLeft) / this.pps, cuts);
          let m = 0;
          for (let i = Math.floor(s0 * rate), e = Math.max(i + 1, Math.ceil(s1 * rate)); i < e && i < pk.length; i++) if (pk[i] > m) m = pk[i];
          const h = Math.max(1, Math.min(row.h - 6, (m / 255) * gain * (row.h - 6)));
          g.fillRect(x, mid - h / 2, 1.5, h);
        }
      }
      label(it.name && row.key !== 'main' ? it.name : '', r[0], r[1], row, C.text);
      if (picked) {
        g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 4; g.beginPath(); g.roundRect(r[0] + 1, row.y + 1, r[1] - r[0] - 2, row.h - 2, 5); g.stroke();
        g.strokeStyle = PICKED; g.lineWidth = 2; g.beginPath(); g.roundRect(r[0] + 1, row.y + 1, r[1] - r[0] - 2, row.h - 2, 5); g.stroke();
      }
    }
  }

  // ---- State shown around the timeline ----

  update() {
    if (!this.root) return;
    const t = this.volTarget();
    const sound = SOUNDS.find((s) => s.target === t);
    const rowLabel = this.rows?.find((r) => r.audio === t)?.label;
    this.volName.textContent = t === 'all' ? 'Volume: whole ad' : `Volume: ${rowLabel || sound.label}`;
    const db = this.volumes[t] || 0;
    const muted = db <= MUTE_DB;
    this.volInput.value = muted ? DB_MIN : db;
    this.volInput.disabled = muted;
    this.volVal.textContent = muted ? 'Muted' : db === 0 ? 'Normal' : `${db > 0 ? '+' : ''}${db} dB`;
    this.muteBtn.textContent = muted ? 'Unmute' : 'Mute';
    for (const h of this.heads.querySelectorAll('.ved-head')) {
      const row = this.rows?.find((r) => r.key === h.dataset.key);
      h.classList.toggle('picked', Boolean(row?.audio && this.sel?.kind === 'track' && this.sel.key === row.audio));
      const v = row?.audio ? this.volumes[row.audio] || 0 : 0;
      const dbEl = h.querySelector('.ved-head-db');
      if (dbEl) dbEl.textContent = v <= MUTE_DB ? 'muted' : v ? `${v > 0 ? '+' : ''}${v} dB` : '';
    }
    this.undoBtn.disabled = !this.history.length;
    if (this.musicBtn) this.musicBtn.textContent = this.music ? 'Change music' : 'Add music';
    const { ops, problem } = buildChanges({ volumes: this.volumes, cuts: this.cuts, duration: this.duration || 0, stems: this.stemNames || [], music: this.music });
    this.saveBtn.disabled = Boolean(problem) || !this.data || this.saving;
    this.summaryLine.textContent = ops.length ? `Will save: ${summary(ops)}` : 'No changes yet';
    if (!this.saving && ops.length && problem) this.msg.textContent = problem;
    this.segs = segments(this.clips || [], this.splits, this.cuts, this.duration);
    this.paint();
  }

  async save() {
    const { ops, problem } = buildChanges({ volumes: this.volumes, cuts: this.cuts, duration: this.duration, stems: this.stemNames, music: this.music });
    if (problem) { this.msg.textContent = problem; return; }
    this.saving = true; this.update();
    this.saveBtn.textContent = 'Saving…';
    try {
      const r = await api('POST', `/api/edit-outputs/${this.output.id}/adjust`, { ops });
      if (!r.unlock_url) this.toast(`Saved as ${r.name} v${r.version}. Your first version stays as it is. This one is ready in about 20 seconds.`);
      this.close();
      this.onSaved?.(r);
    } catch (e) {
      this.saving = false;
      this.saveBtn.textContent = 'Save';
      this.msg.textContent = e.message;
      this.update();
    }
  }
}

export { MIN_CUT_S };
