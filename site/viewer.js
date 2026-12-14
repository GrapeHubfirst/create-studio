// Full-screen view of one result: the image or video large on the left, and a panel with the prompt,
// its reference images, the details, Recreate and Download. Arrow keys move through the grid; Esc closes.
import { api } from './api.js';
import { icon } from './icons.js';
import { MODELS, creditsToUsd } from './shared/models.js';
import { STYLES } from './shared/styles.js';
import { mark } from './marks.js';
import { runDownload } from './grid.js';
import { shortDate } from './shared/uploads.js';
import { isLocked, showUsageBanner, chargedText, payTab } from './usage-tab.js';
import { billingMode } from './billing-mode.js';
import { waitLine, sayRow } from './shared/waiting.js';
import { keep } from './shared/i18n-core.js';

const ago = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min` : `${Math.round(m / 60)} h`;
};
import { modelLabel, inHouseCost } from './shared/rendr-words.js';

const RES_LABEL = { '4k': '4K' };

export class Viewer {
  // viewOnly: Admin's look at someone else's result, with no Recreate and no Last viewed or downloaded marks.
  constructor({ onRecreate, email, actionLabel = 'Recreate', viewOnly = false }) {
    this.onRecreate = onRecreate;
    this.email = email;
    this.viewOnly = viewOnly;
    this.el = document.createElement('div');
    this.el.className = 'viewer';
    this.el.hidden = true;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.innerHTML = `
      <button class="viewer-nav prev" aria-label="Previous">‹</button>
      <div class="viewer-media"></div>
      <button class="viewer-nav next" aria-label="Next">›</button>
      <aside class="viewer-panel">
        <div class="viewer-head"><div class="viewer-model"></div><button class="viewer-close" aria-label="Close">${icon('close', 18)}</button></div>
        <div class="edit-status viewer-wait" hidden></div>
        <section class="viewer-card">
          <div class="viewer-label"><span>Prompt</span><button class="pill-btn ghost copy">Copy</button></div>
          <div class="viewer-refs"></div>
          <div class="viewer-prompt" translate="no"></div>
        </section>
        <section class="viewer-card"><div class="viewer-label"><span>Details</span></div><dl class="viewer-details"></dl></section>
        <div class="viewer-actions">
          <a class="pill-btn ghost download" download>${icon('download')} Download</a>
          <button class="pill-btn primary recreate">${icon('recreate')} ${actionLabel}</button>
        </div>
        <button class="pill-btn ghost viewer-fix" type="button" hidden><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg> Fix a part of this</button>
      </aside>`;
    document.body.append(this.el);
    const q = (s) => this.el.querySelector(s);
    this.mediaEl = q('.viewer-media');
    q('.viewer-close').addEventListener('click', () => this.close());
    q('.prev').addEventListener('click', () => this.step(-1));
    q('.next').addEventListener('click', () => this.step(1));
    // The stage fills the media area (theme.css .viewer-stage), so a click on its empty part is a click beside the picture.
    this.mediaEl.addEventListener('click', (e) => { if (e.target === this.mediaEl || e.target.classList?.contains('viewer-stage')) this.close(); });
    q('.recreate').addEventListener('click', () => { const t = this.tile; this.close(); this.onRecreate(t); });
    q('.recreate').hidden = viewOnly;
    // Fix a part (Christian, 2026-12-11): the result opens in the Editor, where the member marks the part to fix.
    q('.viewer-fix').addEventListener('click', () => {
      const t = this.tile;
      this.close();
      window.csRepair?.open({ task_id: t.id, job_id: t.job_id, kind: t.kind, url: t.full_url || t.preview_url });
    });
    q('.download').addEventListener('click', (e) => {
      // A locked file (web/usage-tab.js): its Download opens the unpaid tab banner instead.
      if (this.locked) { e.preventDefault(); this.close(); showUsageBanner(); return; }
      if (this.tile?.type === 'upload') return;
      const id = this.tile?.id;
      e.preventDefault();
      runDownload(e.currentTarget.href, () => { if (!viewOnly) mark('downloaded', id); });
    });
    q('.copy').addEventListener('click', async (e) => {
      try { await navigator.clipboard.writeText(this.job?.prompt_raw || ''); e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy'; }, 1200); } catch {}
    });
    document.addEventListener('keydown', (e) => {
      if (this.el.hidden) return;
      if (e.key === 'Escape') this.close();
      else if (e.key === 'ArrowLeft') this.step(-1);
      else if (e.key === 'ArrowRight') this.step(1);
    });
  }

  // list: a function returning the finished tiles in grid order, so arrows follow the grid.
  open(tile, list) {
    this.list = list;
    this.el.hidden = false;
    document.body.style.overflow = 'hidden';
    this.show(tile);
  }

  close() {
    this.el.hidden = true;
    document.body.style.overflow = '';
    this.mediaEl.querySelector('video')?.pause();
    this.mediaEl.replaceChildren();
  }

  step(dir) {
    const items = this.list?.() || [];
    const i = items.findIndex((t) => t.id === this.tile?.id);
    const next = items[i + dir];
    if (next) this.show(next);
  }

  async show(tile) {
    this.tile = tile;
    const upload = tile.type === 'upload';
    if (!this.viewOnly && !upload) mark('viewed', tile.id);
    this.job = null;
    const q = (s) => this.el.querySelector(s);
    // An uploaded photo has no prompt or job: its name, when it came in and when it is deleted.
    // An upscale has no prompt or settings to bring back into a composer: it is made again from the Upscale tab.
    q('.recreate').hidden = this.viewOnly || upload || Boolean(tile.imported) || MODELS[tile.model_key]?.family === 'upscale';
    q('.copy').hidden = upload;
    q('.viewer-fix').hidden = this.viewOnly || !window.csRepair?.open || !['video', 'image'].includes(tile.kind)
      || (!upload && tile.state !== 'success');
    // A Dashboard clip with an open Regenerate request shows the waiting box every other tab has (F10).
    const wait = q('.viewer-wait');
    const regen = this.viewOnly || upload ? null : tile.regen;
    wait.hidden = !regen;
    wait.replaceChildren();
    if (regen) {
      const head = document.createElement('strong'); head.textContent = `Waiting for your AI agent · ${ago(regen.created_at)}`;
      wait.append(head);
      if (regen.note) {
        const said = document.createElement('span'); said.textContent = regen.note;
        const note = document.createElement('span'); note.className = 'muted'; note.append('Your note: ', keep(said));
        wait.append(note);
      }
      const line = document.createElement('span'); line.className = 'muted'; line.textContent = waitLine();
      wait.append(line, sayRow(regen.id));
    }
    q('.viewer-label span').textContent = upload ? (tile.kind === 'video' ? 'Video' : 'Photo') : 'Prompt';
    q('.viewer-details').closest('.viewer-card').hidden = upload;
    const items = this.list?.() || [];
    const i = items.findIndex((t) => t.id === tile.id);
    q('.prev').disabled = i <= 0;
    q('.next').disabled = i === -1 || i >= items.length - 1;

    const media = tile.kind === 'audio' ? audioView(tile) : tile.kind === 'video'
      ? Object.assign(document.createElement('video'), { src: tile.full_url || tile.preview_url, controls: true, autoplay: true, loop: true, playsInline: true })
      : Object.assign(document.createElement('img'), { src: tile.preview_url || tile.full_url, alt: 'Result' });
    // A picture shows its small preview at once and swaps to the full size when that has loaded, so the viewer is never a
    // black screen while a big file comes down (Christian, 2026-12-08: "it's just giving me a blank screen"). A full size that
    // does not load leaves the preview where it is.
    if (media.tagName === 'IMG' && tile.full_url && tile.preview_url && tile.full_url !== tile.preview_url) {
      const full = new Image();
      full.onload = () => { if (this.tile === tile) media.src = full.src; };
      full.src = tile.full_url;
    }
    // Until the picture or clip has loaded, the Dot wave at the size the media will be (home_chat_revamp 4.9; web/liquid.js
    // draws on .viewer-skel), never a blank stage. A file that does not load reads so, with Try again, and the prompt and the
    // details still come from the row below. A load or error that lands after the member stepped on changes nothing.
    const stage = document.createElement('div');
    stage.className = 'viewer-stage';
    if (media.tagName === 'IMG' || media.tagName === 'VIDEO') {
      const skel = document.createElement('div');
      skel.className = 'viewer-skel';
      skel.setAttribute('aria-hidden', 'true');
      skel.style.setProperty('--ar', ratioOf(tile));
      media.classList.add('is-loading');
      const loaded = () => { if (this.tile !== tile) return; skel.remove(); media.classList.remove('is-loading'); };
      const failed = () => { if (this.tile !== tile) return; media.remove(); skel.replaceWith(failView(() => this.show(tile))); };
      media.addEventListener(media.tagName === 'VIDEO' ? 'loadeddata' : 'load', loaded, { once: true });
      media.addEventListener('error', failed, { once: true });
      stage.append(skel, media);
      if (media.tagName === 'IMG' && media.complete && media.naturalWidth) loaded();
    } else stage.append(media);
    // A locked file shows no full-size view and no download until its tab is paid (Christian, round 2, D-213).
    this.locked = !upload && isLocked(tile);
    if (this.locked) {
      const box = document.createElement('div');
      box.className = 'viewer-locked';
      const line = document.createElement('p');
      line.textContent = "This file is locked because your Rendr tab didn't go through. Pay it to unlock everything.";
      const pay = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-btn primary', textContent: 'Pay my tab' });
      pay.addEventListener('click', () => payTab(pay));
      box.append(line, pay);
      this.mediaEl.replaceChildren(box);
    } else this.mediaEl.replaceChildren(stage);
    q('.viewer-model').innerHTML = `<strong>${modelLabel(tile.model_key, billingMode())}</strong><span>${this.email || ''}</span>`;
    if (this.locked) q('.download').removeAttribute('href'); else q('.download').href = tile.download_url;
    q('.viewer-prompt').textContent = 'Loading…';
    q('.viewer-refs').replaceChildren();
    q('.viewer-details').replaceChildren();
    if (upload) {
      q('.viewer-model').innerHTML = `<strong>Your ${tile.kind === 'video' ? 'video' : 'photo'}</strong><span></span>`;
      q('.viewer-model span').textContent = tile.filename || '';
      q('.viewer-prompt').textContent = `Uploaded ${shortDate(tile.created_at)}. Deleted on ${shortDate(tile.expires_at)}.`;
      return;
    }

    let data;
    try { data = await api('GET', `${this.viewOnly ? '/api/admin/jobs' : '/api/jobs'}/${tile.job_id}`); } catch (e) { q('.viewer-prompt').textContent = e.message; return; }
    if (this.tile !== tile) return;
    this.job = data.job;

    const refs = data.job.kind === 'video' ? [data.start_ref, data.end_ref].filter(Boolean) : data.refs;
    refs.forEach((r, n) => {
      const d = document.createElement('div');
      d.className = 'thumb';
      d.title = data.job.kind === 'video' ? (n === 0 ? 'Start frame' : 'End frame') : `Image ${n + 1}`;
      if (r.preview_url) d.innerHTML = `<img alt=""><span class="n">${data.job.kind === 'video' ? (n === 0 ? 'Start' : 'End') : n + 1}</span>`;
      else { d.classList.add('missing'); d.textContent = 'Deleted'; }
      if (r.preview_url) d.querySelector('img').src = r.preview_url;
      q('.viewer-refs').append(d);
    });

    const p = q('.viewer-prompt');
    p.replaceChildren();
    for (const part of data.job.prompt_raw.split(/(@Image \d+)/)) {
      if (!part) continue;
      if (/^@Image \d+$/.test(part)) { const s = document.createElement('span'); s.className = 'mention'; s.textContent = part; p.append(s); }
      else p.append(document.createTextNode(part));
    }

    const s = data.job.settings;
    const style = STYLES.find((x) => x.id === data.job.style_id);
    const size = data.job.kind === 'audio' || this.locked || !media.isConnected ? null : await naturalSize(media);
    const voiceover = MODELS[data.job.model_key]?.family === 'eleven';
    const LYRICS = { describe: 'Written by Suno', lyrics: 'My lyrics', instrumental: 'No vocals' };
    const rows = data.job.kind === 'audio' ? [
      ['Type', voiceover ? 'Voiceover' : 'Song'],
      ['Model', modelLabel(data.job.model_key, billingMode())],
      ...(voiceover ? [['Voice', (s.voice_name || s.voice_id || '').split(' - ')[0]], ['Speed', `${s.speed}x`]]
        : [['Lyrics', LYRICS[s.mode] || s.mode], ...(s.style ? [['Style', s.style]] : []), ...(s.duration && s.duration !== 'auto' ? [['Length', `${s.duration} seconds`]] : [])]),
      ['Cost', tile.provider === 'elevenlabs' ? (tile.cost_usd != null ? `$${tile.cost_usd.toFixed(3)} · ElevenLabs` : 'ElevenLabs') : `${tile.credits_consumed ?? tile.estimated_credits} credits`],
      ['Created', new Date(tile.created_at).toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })],
    ] : [
      ['Model', modelLabel(data.job.model_key, billingMode())],
      ...(data.job.kind === 'image' ? [['Style', style ? style.label : 'None']] : [['Length', `${s.duration} seconds`]]),
      ['Resolution', RES_LABEL[s.resolution] || s.resolution],
      ...(s.quality ? [['Fidelity', s.quality[0].toUpperCase() + s.quality.slice(1)]] : []),
      ['Ratio', s.aspect_ratio === 'auto' ? 'Auto' : s.aspect_ratio],
      ...(s.background ? [['Background', s.background[0].toUpperCase() + s.background.slice(1)]] : []),
      ...(size ? [['Size', size]] : []),
      ['Cost', tile.provider === 'openai' ? (tile.cost_usd != null ? `$${tile.cost_usd.toFixed(3)} · OpenAI` : 'OpenAI')
        : tile.credits_consumed != null ? `${tile.credits_consumed} credits ($${creditsToUsd(tile.credits_consumed).toFixed(2)})` : `${tile.estimated_credits} credits`],
      ['Created', new Date(tile.created_at).toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })],
    ];
    if (this.tile !== tile) return;
    // In-house work: the R$ charged in place of credits or the provider's cost (contract C9). An in-house member never
    // reads credits or a provider's dollars, even on a result that was free or made before Rendr paid for their work.
    if (chargedText(tile)) for (const r of rows) if (r[0] === 'Cost') r[1] = chargedText(tile);
    if (billingMode() === 'in_house') for (const r of rows) if (r[0] === 'Cost') r[1] = inHouseCost(tile);
    const dl = q('.viewer-details');
    for (const [k, v] of rows) {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      dl.append(dt, dd);
    }
  }
}

function naturalSize(media) {
  return new Promise((resolve) => {
    const done = () => {
      const w = media.naturalWidth || media.videoWidth; const h = media.naturalHeight || media.videoHeight;
      resolve(w && h ? `${w}×${h}` : null);
    };
    if ((media.naturalWidth || media.videoWidth)) return done();
    media.addEventListener(media.tagName === 'VIDEO' ? 'loadedmetadata' : 'load', done, { once: true });
    media.addEventListener('error', () => resolve(null), { once: true });
    setTimeout(() => resolve(null), 8000);
  });
}

// The ratio the loader takes while the media loads: the job's own, else square.
function ratioOf(tile) {
  const m = /^(\d{1,3}):(\d{1,3})$/.exec(String(tile.aspect_ratio || ''));
  return m && Number(m[1]) && Number(m[2]) ? `${m[1]} / ${m[2]}` : '1 / 1';
}

// What the stage reads when the file did not load (4.6: ink on grey, never the accent): the words and Try again.
function failView(again) {
  const box = document.createElement('div');
  box.className = 'viewer-fail';
  const line = document.createElement('p');
  line.textContent = 'This file did not load.';
  const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'pill-btn ghost', textContent: 'Try again' });
  btn.addEventListener('click', again);
  box.append(line, btn);
  return box;
}

// Audio in the viewer: a large cover (or a plain panel) and a player.
function audioView(tile) {
  const wrap = document.createElement('div');
  wrap.className = 'audio-view';
  if (tile.thumb_url) wrap.append(Object.assign(document.createElement('img'), { src: tile.thumb_url, alt: '' }));
  wrap.append(Object.assign(document.createElement('audio'), { src: tile.full_url || tile.preview_url, controls: true, autoplay: true }));
  return wrap;
}
