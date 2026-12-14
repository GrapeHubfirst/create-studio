import { receiptNumber } from './logs/receipt-number.js';
// The Video Editing tab (PRD create-studio-video-editing §9 "Browser"): editing projects, each with a bin, a
// "What do you want made?" request the person's own Claude carries out, and the finished ads.
import { api, guardGuest } from './api.js';
import { unlockSavedVideo } from './logs/device.js';
import { unlockVideoJob } from './video-recovery.js';
import { getToken } from './auth.js';
import { toast } from './grid.js';
import { downloadToast } from './earn.js';
import { isLocked, lockTile, showUsageBanner } from './usage-tab.js';
import { SENT_TOAST, TELL_AGENT, requestLine, sayRow } from './shared/waiting.js';
import { clipName } from './shared/dashboard.js';
import { ACCEPT, LIMITS, LOOK_PRESETS, EDIT_STYLES, STYLE_ALIASES, AD_UPSCALER, AD_UPSCALE_SIZES } from './shared/edit-spec.js';
import { creditsPerTask, creditsToUsd, upscaleFits } from './shared/models.js';
import { rdText, taskQuote } from './shared/pricing.js';
import { billingMode } from './billing-mode.js';
import { rendrMessage } from './shared/rendr-words.js';
import { quoteAt } from './shared/quotes.js';
import { NOTE_ADDS, planNote, toggleLine } from './shared/edit-note.js';
import { emptyState } from './reveal.js';
import { QuickEditor } from './quick-edit.js';
import { keep } from './shared/i18n-core.js';
import { enhanceStyleGrid, styleCards } from './style-cards.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
// How long ago a request was sent, for the waiting boxes: "just now", "5 min ago", "2 hours ago". Always with "ago": a
// bare "5 min" next to "You can leave this page" read like the time left.
const ago = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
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
const GRADE_PICKS = [['', 'Real camera look on'], ['off', 'Real camera look off']];
// The per-ad switch (web/shared/edit-spec.js switchLooks): Upscale with its size and price. It starts off. `p` is the
// id prefix, so the Make ads form and the Re-edit box each have their own.
const SIZE_LABEL = { '2k': '2K', '4k': '4K' };
const switchesHtml = (p) => `
  <div class="edit-switches">
    <div class="edit-switch-row"><button type="button" class="auto-switch" role="switch" aria-checked="false" id="${p}-upscale"><span class="auto-track"><i></i></span>Upscale</button><select class="field pick edit-upscale-size" id="${p}-upscale-size" aria-label="Upscale size">${AD_UPSCALE_SIZES.map((v) => `<option value="${v}">${SIZE_LABEL[v]}</option>`).join('')}</select><span class="muted" id="${p}-upscale-cost"></span></div>
  </div>`;
// A server's words on an in-house member's screen carry no provider's name (F205, as web/ugc.js does).
const ownWords = (text) => (billingMode() === 'in_house' ? rendrMessage(text) : text);
const num = (n) => String(Math.round(n * 100) / 100);
// The price line beside Upscale, as the Upscale tab quotes: for one ad when its length is known (the Re-edit box),
// else for each second of each ad. An ad KIE Video can't take says why instead.
export function upscaleCost(size, seconds) {
  const inHouse = billingMode() === 'in_house';
  const why = seconds ? upscaleFits(AD_UPSCALER, { kind: 'video', seconds: Math.ceil(seconds), settings: { resolution: size } }) : null;
  if (why) return ownWords(why);
  // In house the price is in Rendr Dollars, never in KIE credits (PRD inhouse-ledger-pricing §9.4), and the ad is
  // quoted as the server will store it.
  const rd = (duration) => rdText(taskQuote({ modelKey: AD_UPSCALER, settings: { resolution: size, duration }, provider: 'kie', basis: 'priced' }).list_rd);
  if (seconds) {
    if (inHouse) return `About ${rd(String(Math.ceil(seconds)))} Rendr Dollars for this ad`;
    const c = creditsPerTask(AD_UPSCALER, { resolution: size, duration: String(Math.ceil(seconds)) });
    return `About ${num(c)} credits ($${creditsToUsd(c).toFixed(2)}) for this ad, on your KIE key`;
  }
  // A second's price is a tenth of a 10 second ad's.
  const perSecond = rdText(taskQuote({ modelKey: AD_UPSCALER, settings: { resolution: size, duration: '10' }, provider: 'kie', basis: 'priced' }).list_rd / 10);
  if (inHouse) return size === '4k' ? `About ${perSecond} Rendr Dollars for each second of each ad. Ads up to 15 seconds` : `About ${perSecond} Rendr Dollars for each second of each ad. Ads up to 60 seconds`;
  const c = creditsPerTask(AD_UPSCALER, { resolution: size, duration: '1' });
  return `About ${num(c)} credits ($${creditsToUsd(c)}) for each second of each ad, on your KIE key. Ads up to 60 seconds`;
}
// The tile's line for each state of an ad's upscale (worker/edits.js upscaleState).
const UPSCALE_LINE = {
  waiting: (size) => `Upscaled to ${size} once it renders`, queued: (size) => `Upscaling to ${size}…`, running: (size) => `Upscaling to ${size}…`,
  success: (size) => `Upscaled to ${size}`, failed: () => 'Upscale failed', refused: () => 'Not upscaled',
};

function unlockLink(url, style) {
  const link = el('a', 'pill-btn edit-unlock', 'Unlock edit');
  link.classList.add(...style.split(' '));
  return Object.assign(link, { href: url, target: '_blank', rel: 'noopener' });
}

export class EditTab {
  // billing: () => the account's {plan, billing} (pricing tiers §9.7); offer: () => opens the offer screen.
  constructor(root, { billing = () => null, offer = () => {} } = {}) {
    this.root = root;
    this.billing = billing;
    this.offer = offer;
    this.offered = false; // the offer opens by itself once per visit when out of ads
    // Quick edit's Add music picks a song from this project's bin, or uploads one into it the way the bin does.
    const songs = () => (this.view?.assets || []).filter((a) => a.kind === 'audio' && !a.expired && a.preview_url);
    this.quick = new QuickEditor({
      toast,
      onSaved: (result) => this.revealOutput(this.edit, result).catch(() => {}),
      songs: {
        list: async () => { await this.refresh().catch(() => {}); return songs(); },
        upload: async (file, onProgress) => {
          if (file.size > LIMITS.uploadBytes) throw new Error(`${file.name} is over ${LIMITS.uploadCapText}`);
          // A video or photo is turned away before it is uploaded, so it never lands in the project (F117).
          if (!/^audio\//.test(file.type) && !/\.(mp3|wav|m4a|aac)$/i.test(file.name)) throw new Error('That file is not a song. Pick an MP3, WAV or M4A.');
          const r = await this.send(file, this.edit, onProgress);
          await this.refresh().catch(() => {});
          if (r?.asset?.kind && r.asset.kind !== 'audio') throw new Error('That file is not a song. Pick an MP3, WAV or M4A.');
          return r?.asset || songs().at(-1);
        },
      },
    });
    this.hiddenAssets = new Set(); // clips removed a moment ago, while Undo is still on screen
    this.edit = null;          // the open project's id
    this.view = null;          // its last loaded view
    this.sig = null;
    this.clipEdits = new Map();
    this.autoUnlocks = new Map();
    this.build();
    setInterval(() => this.tick(), 5000);
    window.addEventListener('rendr-video-key-restored', () => {
      this.autoUnlocks.clear();
      if (this.view && !this.root.hidden) this.autoUnlockOutputs(this.view.outputs);
    });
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
          <div class="dash-head"><button class="pill-btn ghost" id="edit-back">← All projects</button><h2 id="edit-title" translate="no"></h2><span class="quota-meter muted" data-quota-meter hidden></span></div>
          <div class="dash-tools"><button class="pill-btn ghost" id="edit-rename">Rename</button><button class="pill-btn ghost danger" id="edit-delete">Delete project</button></div>
        </div>
        <div class="edit-layout">
          <section class="edit-bin" id="edit-bin-drop">
            <div class="edit-head"><strong>Your clips</strong><span class="muted" id="edit-bin-count"></span></div>
            <div class="bin-grid" id="edit-bin"></div>
            <div class="edit-uploads" id="edit-uploads"></div>
            <div class="edit-actions">
              <button class="pill-btn ghost" id="edit-add-clips">+ Add from Rendr</button>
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
            <details class="up-more" id="edit-more"><summary>More choices (all optional)</summary>
            <div class="note-chips" id="edit-adds" aria-label="Add to your request">${NOTE_ADDS.map(([label, line]) => `<button type="button" class="note-chip" aria-pressed="false" data-line="${line}">${label}</button>`).join('')}</div>
            <div class="edit-head edit-hook-head"><strong>Your hook text</strong><span class="muted">Optional. Leave it empty and your AI agent writes one. One line goes on every ad, or write one line per ad.</span></div>
            <textarea class="field area" id="edit-hook-text" rows="2" maxlength="${(LIMITS.hookChars + 1) * 10}" placeholder="For example: THIS VIDEO WAS BANNED FROM THE INTERNET"></textarea>
            <div class="edit-picks">
              <select class="field pick" id="edit-captions" aria-label="Captions">${CAPTION_PICKS.map(([v, l]) => `<option value="${v}">Captions: ${l}</option>`).join('')}</select>
              <select class="field pick" id="edit-hook" aria-label="Hook text look">${HOOK_PICKS.map(([v, l]) => `<option value="${v}">Hook text: ${l}</option>`).join('')}</select>
              <select class="field pick" id="edit-grade" aria-label="Real camera look">${GRADE_PICKS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
            </div>
            </details>
            <div class="edit-go"><button class="pill-btn primary" id="edit-make">Make ads</button><span class="muted" id="edit-claude">Your AI agent builds your ads. If it does not start, go to your AI chat and type or paste: ${TELL_AGENT}</span></div>
            <div class="edit-status" id="edit-status" hidden></div>
          </section>
        </div>
        <div class="edit-head edit-ads-head"><strong>Finished ads</strong><span class="muted" id="edit-ads-count"></span></div>
        <div class="fin-grid" id="edit-ads"></div>
        <div class="empty-note" id="edit-ads-empty" hidden>Your ads show up here as they finish.</div>
      </div>
      <div class="modal-backdrop" id="edit-pick-modal" hidden>
        <div class="modal edit-picker">
          <strong>Add from Rendr</strong>
          <select class="field" id="edit-pick-from"></select>
          <div class="pick-grid" id="edit-pick-grid"></div>
          <button class="pill-btn ghost" id="edit-pick-more" hidden>Load more</button>
          <div class="modal-actions"><button class="pill-btn ghost" id="edit-pick-cancel">Cancel</button><button class="pill-btn primary" id="edit-pick-add">Add</button></div>
          <div class="msg" id="edit-pick-msg"></div>
        </div>
      </div>
      <div class="modal-backdrop" id="edit-reedit-modal" hidden>
        <form class="modal" id="edit-reedit-form">
          <strong>Re-edit <span id="edit-reedit-name" translate="no"></span></strong>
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
    // The cards as posters with their example clips once there are any (web/style-cards.js); Use this style picks one.
    enhanceStyleGrid($('edit-styles'), { onUse: (id) => this.setStyle(id) });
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
    // The switches go in after the picks and after the Re-edit note.
    $('edit-grade').parentElement.insertAdjacentHTML('afterend', switchesHtml('edit'));
    $('edit-reedit-note').insertAdjacentHTML('afterend', switchesHtml('edit-reedit'));
    for (const p of ['edit', 'edit-reedit']) {
      for (const k of ['upscale']) $(`${p}-${k}`).addEventListener('click', (e) => { const b = e.currentTarget; b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true')); this.syncSwitches(p); });
      $(`${p}-upscale-size`).addEventListener('change', () => this.syncSwitches(p));
    }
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
    if (ads && ads.used >= ads.limit && !ads.packs_left && !this.offered && this.billing()?.plan === 'starter') { this.offered = true; this.offer(); }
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
      emptyState($('edit-empty'), 'No editing projects yet. Make one, put your clips in it, and say what you want made.', quoteAt(Math.floor(Math.random() * 1000)));
    }
    $('edit-grid').replaceChildren(...items.map((p) => this.card(p)));
  }

  card(p) {
    const card = el('button', 'project-card');
    const cover = el('div', 'cover');
    if (p.cover_url) cover.append(Object.assign(document.createElement('img'), { src: p.cover_url, alt: '', loading: 'lazy' }));
    if (p.waiting_count) { const b = el('span', 'tile-badge badge-regen'); b.innerHTML = '<i></i>'; b.append('Waiting for your AI agent'); cover.append(b); }
    const info = el('div', 'info');
    const parts = [`${p.bin_count} ${p.bin_count === 1 ? 'clip' : 'clips'}`, `${p.ad_count} ${p.ad_count === 1 ? 'ad' : 'ads'}`];
    if (p.rendering_count) parts.push(`${p.rendering_count} rendering`);
    info.append(keep(el('span', 'name', p.name)), el('span', 'sub', parts.join(' · ')), el('span', 'sub', new Date(p.last_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })));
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
    } catch (err) { toast(err.message, null, null, { error: true }); }
  }

  // ---- One project ----

  async openProject(id) {
    this.edit = id; this.view = null; this.sig = null;
    $('edit-list').hidden = true; $('edit-project').hidden = false;
    $('edit-title').textContent = '';
    $('edit-note').value = '';
    $('edit-hook-text').value = '';
    this.setSwitches('edit', {});
    this.setStyle(null);
    history.replaceState(null, '', `#edit/${id}`);
    try { await this.refresh(true); } catch (e) { toast(e.message, null, null, { error: true }); this.openList(); }
  }

  async refresh(fillForm = false) {
    if (!this.edit) return;
    const v = await api('GET', `/api/edits/${this.edit}`);
    if (v.edit.id !== this.edit) return;
    const sig = JSON.stringify([v.assets.map((a) => [a.id, a.name, a.transcribed, a.has_text, a.text_failed]), v.request, v.last_request?.id, v.outputs.map((o) => [o.id, o.state, o.reedit?.id, o.unlock_url])]);
    const changed = sig !== this.sig;
    this.view = v; this.sig = sig;
    this.autoUnlockOutputs(v.outputs);
    $('edit-title').textContent = v.edit.name;
    if (fillForm && v.request) {
      $('edit-note').value = v.request.note;
      $('edit-captions').value = v.request.looks?.captions ?? '';
      $('edit-hook').value = v.request.looks?.hook_look ?? '';
      $('edit-hook-text').value = (v.request.looks?.hook_text ?? []).join('\n');
      $('edit-grade').value = v.request.looks?.grade === false ? 'off' : '';
      this.setSwitches('edit', v.request.looks || {});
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

  autoUnlockOutputs(outputs) {
    const pending = new Set(outputs.filter((o) => !o.expired).map((o) => o.unlock_url).filter(Boolean));
    for (const url of this.autoUnlocks.keys()) {
      if (!pending.has(url)) this.autoUnlocks.delete(url);
    }
    for (const url of pending) {
      if (this.autoUnlocks.has(url)) continue;
      this.autoUnlocks.set(url, 'checking');
      unlockSavedVideo(url).catch(() => false).then((unlocked) => {
        if (!this.autoUnlocks.has(url)) return;
        this.autoUnlocks.set(url, unlocked ? 'unlocked' : 'manual');
        if (!this.view?.outputs.some((o) => o.unlock_url === url)) return;
        this.renderBin();
        this.renderAds();
      });
    }
  }

  unlockManually(output) {
    return output?.unlock_url && !output.expired && this.autoUnlocks.get(output.unlock_url) === 'manual';
  }

  renderBin() {
    const assets = this.view.assets.filter((a) => !this.hiddenAssets.has(a.id));
    const { outputs } = this.view;
    const byClip = new Map();
    for (const o of outputs) {
      if (o.clip_source && o.state !== 'failed' && !o.expired && !byClip.has(o.clip_source)) byClip.set(o.clip_source, o);
    }
    $('edit-bin-count').textContent = `${assets.length} of ${LIMITS.binItems}`;
    $('edit-bin').replaceChildren(...assets.map((a) => {
      const item = el('div', `bin-item kind-${a.kind}${a.expired ? ' expired' : ''}`);
      item.dataset.assetId = a.id;
      const thumb = el('div', 'bin-thumb');
      if (a.expired) thumb.append(el('span', 'bin-icon', '×'));
      else if (a.kind === 'video' && a.preview_url) thumb.append(videoThumb(a.preview_url));
      else if (a.kind === 'image' && a.preview_url) thumb.append(Object.assign(document.createElement('img'), { src: a.preview_url, alt: '', loading: 'lazy' }));
      else thumb.append(el('span', 'bin-icon', KIND_ICON[a.kind] || '•'));
      const name = keep(el('button', 'bin-name', a.name));
      name.title = [a.filename, a.expired ? 'deleted after 30 days' : '', a.kind === 'video' && a.transcribed ? 'transcribed' : '', a.kind === 'script' && !a.has_text ? (a.text_failed ? 'This PDF could not be read. Paste your script as text or upload it as a TXT file' : 'reading the text…') : ''].filter(Boolean).join(' · ') || 'Rename';
      name.addEventListener('click', () => this.renameAsset(a));
      const x = el('button', 'bin-x', '×');
      x.title = 'Remove from this project';
      x.addEventListener('click', () => this.removeAsset(a));
      item.append(thumb, name, x);
      if (a.kind === 'video' && a.preview_url && !a.expired) item.append(this.clipAction(a, byClip.get(a.id)));
      return item;
    }));
  }

  clipAction(asset, output) {
    if (this.unlockManually(output)) return unlockLink(output.unlock_url, 'primary bin-edit');
    const ready = output?.state === 'success' && output.preview_url;
    const busy = this.clipEdits.get(asset.id)?.sending || (output && !ready);
    const button = el('button', 'pill-btn ghost bin-edit', ready ? 'Quick edit' : busy ? 'Preparing clip…' : 'Edit clip');
    button.disabled = Boolean(busy);
    button.addEventListener('click', () => ready ? this.quick.open(output) : this.startClipEdit(asset, button));
    return button;
  }

  async startClipEdit(asset, button) {
    const project = this.edit;
    const attempt = this.clipEdits.get(asset.id) || { id: crypto.randomUUID() };
    if (attempt.sending) return;
    this.clipEdits.set(asset.id, attempt);
    attempt.sending = button.disabled = true;
    button.textContent = 'Preparing clip…';
    try {
      const result = await api('POST', `/api/edits/${project}/clips/${asset.id}/edit`, { output_id: attempt.id });
      this.clipEdits.delete(asset.id);
      await this.revealOutput(project, result);
    } catch (error) {
      if (error.status >= 400 && error.status < 500) this.clipEdits.delete(asset.id);
      if (this.edit === project) {
        if (error.code === 'ads_used_up') this.offer(); else toast(error.message);
      }
    } finally {
      attempt.sending = false;
      if (this.edit === project) {
        const action = $('edit-bin').querySelector(`[data-asset-id="${asset.id}"] button.bin-edit`);
        if (action && this.clipEdits.get(asset.id) === attempt) {
          action.disabled = false;
          action.textContent = 'Edit clip';
        } else if (button.isConnected) {
          button.disabled = false;
          button.textContent = 'Edit clip';
        }
      }
    }
  }

  async revealOutput(project, result) {
    if (!project || this.edit !== project) return;
    await this.refresh();
    if (result.unlock_url) await unlockVideoJob(result.unlock_url).catch(() => false);
    if (this.edit !== project) return;
    const tile = $('edit-ads').querySelector(`[data-output-id="${result.id}"]`);
    tile?.scrollIntoView({ block: 'nearest' });
    tile?.querySelector('.edit-unlock')?.focus({ preventScroll: true });
  }

  renderStatus() {
    const { request, last_request: last } = this.view;
    const s = $('edit-status');
    $('edit-make').textContent = request ? 'Update request' : 'Make ads';
    // The line beside the button says what the waiting box now says in full, so it steps aside while a request waits.
    $('edit-claude').hidden = Boolean(request);
    if (request) {
      s.hidden = false;
      s.innerHTML = '';
      // The one line every waiting box has: their AI is listening and this starts by itself, or what to type in the
      // AI chat (web/shared/waiting.js, D-86).
      s.append(el('strong', '', `Waiting for your AI agent · ${ago(request.created_at)}`), el('span', 'muted', requestLine(request.id)));
      const cancel = el('button', 'pill-btn ghost', 'Cancel request');
      cancel.addEventListener('click', async () => {
        try { await api('POST', `/api/edit-requests/${request.id}/dismiss`, { reason: 'Cancelled' }); await this.refresh(); } catch (e) { toast(e.message, null, null, { error: true }); }
      });
      s.append(sayRow(request.id, cancel));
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
    tile.dataset.outputId = o.id;
    const media = el('div', 'fin-media');
    if (o.state === 'success' && o.poster_url) media.append(Object.assign(document.createElement('img'), { src: o.poster_url, alt: '', loading: 'lazy' }));
    else if (o.state === 'queued' || o.state === 'rendering') media.append(el('span', 'fin-wait', this.unlockManually(o) ? 'Unlock edit' : o.state === 'queued' ? 'Waiting to render…' : 'Rendering…'));
    else if (o.state === 'failed') media.append(el('span', 'fin-fail', ownWords(o.fail_msg || 'The render failed')));
    else if (o.expired) media.append(el('span', 'fin-wait', 'Deleted after 30 days'));
    if (o.reedit) { const b = el('span', 'tile-badge badge-regen'); b.innerHTML = '<i></i>'; b.append('Re-edit waiting for your AI agent'); media.append(b); }
    // Made after an in-house tab that didn't go through: locked until it is paid (web/usage-tab.js, D-213).
    const locked = o.state === 'success' && isLocked(o);
    if (o.state === 'success' && o.preview_url) media.addEventListener('click', () => (locked ? showUsageBanner() : this.play(o)));
    const info = el('div', 'fin-info');
    info.append(el('span', 'name', o.label), el('span', 'sub', o.duration_s ? `${Math.round(o.duration_s)} s` : ''));
    // The Upscale switch: where this ad's upscale is. A finished one is in the Upscale tab, with its Download.
    const up = o.upscale && o.state !== 'failed' ? o.upscale : null;
    let upLine = null;
    if (up) {
      upLine = el('div', 'fin-upscale');
      upLine.dataset.state = up.state;
      upLine.append(el('span', '', (UPSCALE_LINE[up.state] || UPSCALE_LINE.queued)(SIZE_LABEL[up.resolution] || up.resolution)));
      if (up.message) upLine.append(el('span', 'muted', ownWords(up.message)));
    }
    if (o.generation_number) info.append(receiptNumber(o.generation_number));
    const actions = el('div', 'fin-actions');
    if (this.unlockManually(o)) actions.append(unlockLink(o.unlock_url, 'primary'));
    if (o.download_url) {
      const d = Object.assign(el('a', 'pill-btn ghost', 'Download'), { href: o.download_url });
      d.addEventListener('click', (e) => { e.preventDefault(); downloadToast(d.href); });
      actions.append(d);
      if (locked) lockTile(media, d);
    }
    if (up?.state === 'success') actions.append(Object.assign(el('a', 'pill-btn ghost', 'Open in Upscale'), { href: '#upscale' }));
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
        if (!confirm(`Hide ${o.label}? It leaves this project and you cannot bring it back.`)) return;
        try { await api('POST', `/api/edit-outputs/${o.id}/hide`); await this.refresh(); } catch (e) { toast(e.message, null, null, { error: true }); }
      });
      actions.append(h);
    }
    tile.append(media, info, ...(upLine ? [upLine] : []), actions);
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
    for (const c of styleCards($('edit-styles'))) c.setAttribute('aria-checked', String(c.dataset.style === id));
  }

  // The Upscale switch of a form ('edit' or 'edit-reedit') from looks {upscale}, and what it sends.
  setSwitches(p, looks) {
    $(`${p}-upscale`).setAttribute('aria-checked', String(Boolean(looks.upscale)));
    if (looks.upscale) $(`${p}-upscale-size`).value = looks.upscale;
    this.syncSwitches(p);
  }

  switchLooks(p) {
    const on = (k) => $(`${p}-${k}`).getAttribute('aria-checked') === 'true';
    return { upscale: on('upscale') ? $(`${p}-upscale-size`).value : null };
  }

  // The size menu shows only while Upscale is on; the price always shows, so the cost is known before it is turned on.
  syncSwitches(p) {
    const on = $(`${p}-upscale`).getAttribute('aria-checked') === 'true';
    $(`${p}-upscale-size`).hidden = !on;
    const seconds = p === 'edit-reedit' ? this.reeditOf?.duration_s : null;
    $(`${p}-upscale-cost`).textContent = upscaleCost($(`${p}-upscale-size`).value, seconds);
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
    if ($('edit-hook-text').value.trim()) looks.hook_text = $('edit-hook-text').value;
    if ($('edit-grade').value === 'off') looks.grade = false;
    if (this.style) looks.concept = this.style;
    const sw = this.switchLooks('edit');
    if (sw.upscale) looks.upscale = sw.upscale;
    try {
      await api('POST', `/api/edits/${this.edit}/requests`, { note, looks });
      toast(SENT_TOAST);
      await this.refresh();
    } catch (e) {
      // Out of ads (a Starter's monthly ads and any pack ads): the offer opens at the click instead of a toast. So does it
      // for a Pro the server offers Scale to (billing.upgrades); anyone else reads the refusal.
      if (e.code === 'ads_used_up' && (this.billing()?.plan === 'starter' || this.billing()?.billing?.upgrades?.length)) this.offer(); else toast(e.message, null, null, { error: true });
    }
  }

  async rename() {
    if (!this.view) return;
    const name = prompt('Project name', this.view?.edit.name || '');
    if (!name || name.trim() === this.view?.edit.name) return;
    try { await api('POST', `/api/edits/${this.edit}/rename`, { name }); await this.refresh(); } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  // The x waits out its Undo toast, so Undo needs no route: the clip is only removed once Undo is gone (F119).
  removeAsset(a) {
    this.hiddenAssets.add(a.id);
    this.renderBin();
    let undone = false;
    let timer;
    toast(`${a.name} removed`, 'Undo', () => {
      undone = true; clearTimeout(timer);
      this.hiddenAssets.delete(a.id);
      this.renderBin();
    }, { onShow: () => {
      timer = setTimeout(async () => {
        if (undone) return;
        try { await api('POST', `/api/edit-assets/${a.id}/remove`); } catch (e) { toast(e.message, null, null, { error: true }); }
        this.hiddenAssets.delete(a.id);
        this.refresh().catch(() => {});
      }, 6500);
    } });
  }

  async renameAsset(a) {
    const name = prompt('Clip name (letters, numbers, spaces, - or _; up to 24)', a.name);
    if (!name || name.trim() === a.name) return;
    try { await api('POST', `/api/edit-assets/${a.id}/rename`, { name }); await this.refresh(); } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  async remove() {
    if (!this.view) return;
    const { id, name } = this.view.edit;
    if (!confirm(`Delete "${name}"? Its finished ads stay downloadable until they are deleted after 30 days.`)) return;
    try { await api('POST', `/api/edits/${id}/delete`); } catch (e) { toast(e.message, null, null, { error: true }); return; }
    this.openList();
    toast('Project deleted', 'Undo', async () => {
      try { await api('POST', `/api/edits/${id}/restore`); this.loadList(true); } catch (e) { toast(e.message, null, null, { error: true }); }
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
      const name = keep(el('span', '', f.name));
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
          if (f.size > LIMITS.uploadBytes) throw new Error(`Too big. The limit is ${LIMITS.uploadCapText}`);
          await this.send(f, editId, (p) => { bar.style.width = `${Math.round(p * 100)}%`; });
          row.remove();
          this.refresh().catch(() => {});
        } catch (e) { name.textContent = `${f.name}: ${e.message}`; row.classList.add('failed'); const dismiss = el('button', 'link-btn', 'Dismiss'); dismiss.type = 'button'; dismiss.addEventListener('click', () => row.remove()); row.append(dismiss); }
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
    guardGuest();
    const token = await getToken();
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open(method, url);
      x.setRequestHeader('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
      x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = () => {
        let data = {}; try { data = JSON.parse(x.responseText); } catch {}
        if (x.status >= 200 && x.status < 300) resolve(data); else reject(new Error(data.message || 'The upload did not work. Try again'));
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
      if (label) b.append(keep(el('span', 'pick-label', label)));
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
      toast(`Added ${r.added}${r.skipped ? `, ${r.skipped} already here` : ''}`);
      await this.refresh();
    } catch (e) { $('edit-pick-msg').textContent = e.message; }
  }

  // ---- Re-edit ----

  openReedit(o) {
    this.reeditOf = o;
    $('edit-reedit-name').textContent = o.label;
    $('edit-reedit-note').value = o.reedit?.note || '';
    // The new version starts with the Upscale switch this ad was made with.
    this.setSwitches('edit-reedit', o.switches || {});
    $('edit-reedit-msg').textContent = '';
    $('edit-reedit-modal').hidden = false;
    $('edit-reedit-note').focus();
  }

  async sendReedit() {
    try {
      await api('POST', `/api/edit-outputs/${this.reeditOf.id}/reedit`, { note: $('edit-reedit-note').value, looks: this.switchLooks('edit-reedit') });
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
