// Full-screen view of one result: the image or video large on the left, and a panel with the prompt,
// its reference images, the details, Recreate and Download. Arrow keys move through the grid; Esc closes.
import { api } from './api.js';
import { icon } from './icons.js';
import { MODELS, creditsToUsd } from './shared/models.js';
import { STYLES } from './shared/styles.js';
import { mark } from './marks.js';
import { toast, DOWNLOADED } from './grid.js';
import { shortDate } from './shared/uploads.js';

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
        <section class="viewer-card">
          <div class="viewer-label"><span>Prompt</span><button class="pill-btn ghost copy">Copy</button></div>
          <div class="viewer-refs"></div>
          <div class="viewer-prompt"></div>
        </section>
        <section class="viewer-card"><div class="viewer-label"><span>Details</span></div><dl class="viewer-details"></dl></section>
        <div class="viewer-actions">
          <a class="pill-btn ghost download" download>${icon('download')} Download</a>
          <button class="pill-btn primary recreate">${icon('recreate')} ${actionLabel}</button>
        </div>
      </aside>`;
    document.body.append(this.el);
    const q = (s) => this.el.querySelector(s);
    this.mediaEl = q('.viewer-media');
    q('.viewer-close').addEventListener('click', () => this.close());
    q('.prev').addEventListener('click', () => this.step(-1));
    q('.next').addEventListener('click', () => this.step(1));
    this.mediaEl.addEventListener('click', (e) => { if (e.target === this.mediaEl) this.close(); });
    q('.recreate').addEventListener('click', () => { const t = this.tile; this.close(); this.onRecreate(t); });
    q('.recreate').hidden = viewOnly;
    q('.download').addEventListener('click', () => { if (this.tile?.type === 'upload') return; if (!viewOnly) mark('downloaded', this.tile?.id); toast(DOWNLOADED); });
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
    q('.recreate').hidden = this.viewOnly || upload || Boolean(tile.imported);
    q('.copy').hidden = upload;
    q('.viewer-label span').textContent = upload ? (tile.kind === 'video' ? 'Video' : 'Photo') : 'Prompt';
    q('.viewer-details').closest('.viewer-card').hidden = upload;
    const items = this.list?.() || [];
    const i = items.findIndex((t) => t.id === tile.id);
    q('.prev').disabled = i <= 0;
    q('.next').disabled = i === -1 || i >= items.length - 1;

    const media = tile.kind === 'audio' ? audioView(tile) : tile.kind === 'video'
      ? Object.assign(document.createElement('video'), { src: tile.full_url || tile.preview_url, controls: true, autoplay: true, loop: true, playsInline: true })
      : Object.assign(document.createElement('img'), { src: tile.full_url || tile.preview_url, alt: 'Result' });
    this.mediaEl.replaceChildren(media);
    q('.viewer-model').innerHTML = `<strong>${MODELS[tile.model_key]?.label || tile.model_key}</strong><span>${this.email || ''}</span>`;
    q('.download').href = tile.download_url;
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
    const size = data.job.kind === 'audio' ? null : await naturalSize(media);
    const voiceover = MODELS[data.job.model_key]?.family === 'eleven';
    const LYRICS = { describe: 'Written by Suno', lyrics: 'My lyrics', instrumental: 'No vocals' };
    const rows = data.job.kind === 'audio' ? [
      ['Type', voiceover ? 'Voiceover' : 'Song'],
      ['Model', MODELS[data.job.model_key]?.label || data.job.model_key],
      ...(voiceover ? [['Voice', (s.voice_name || s.voice_id || '').split(' - ')[0]], ['Speed', `${s.speed}x`]]
        : [['Lyrics', LYRICS[s.mode] || s.mode], ...(s.style ? [['Style', s.style]] : []), ...(s.duration && s.duration !== 'auto' ? [['Length', `${s.duration} seconds`]] : [])]),
      ['Cost', tile.provider === 'elevenlabs' ? (tile.cost_usd != null ? `$${tile.cost_usd.toFixed(3)} · ElevenLabs` : 'ElevenLabs') : `${tile.credits_consumed ?? tile.estimated_credits} credits`],
      ['Created', new Date(tile.created_at).toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })],
    ] : [
      ['Model', MODELS[data.job.model_key]?.label || data.job.model_key],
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

// Audio in the viewer: a large cover (or a plain panel) and a player.
function audioView(tile) {
  const wrap = document.createElement('div');
  wrap.className = 'audio-view';
  if (tile.thumb_url) wrap.append(Object.assign(document.createElement('img'), { src: tile.thumb_url, alt: '' }));
  wrap.append(Object.assign(document.createElement('audio'), { src: tile.full_url || tile.preview_url, controls: true, autoplay: true }));
  return wrap;
}
