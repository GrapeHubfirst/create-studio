// Home > Fix and the Editor dock item open the same local annotation workspace.
// Media lives in object URLs. Only notes and normalized coordinates are persisted.
import { waitBar } from './wait-bar.js';
import { restoreVideoKey } from './video-recovery.js';

const phoneticLimit = 120; // Same length as the pronunciation dictionary's "How to say it" field.
const template = `
  <svg width="0" height="0" style="position:absolute" aria-hidden="true">
    <symbol id="re-frame" viewBox="0 0 24 24"><path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/><path d="M9 12h6m-3-3v6"/></symbol>
    <symbol id="re-film" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14m10-14v14M3 10h4m-4 4h4m10-4h4m-4 4h4"/></symbol>
    <symbol id="re-wave" viewBox="0 0 24 24"><path d="M3 10v4m4-7v10m5-14v18m5-16v14m4-9v4"/></symbol>
    <symbol id="re-notes" viewBox="0 0 24 24"><path d="M20 14a3 3 0 0 1-3 3H9l-5 4V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3Z"/><path d="M8 8h8m-8 4h5"/></symbol>
    <symbol id="re-play" viewBox="0 0 24 24"><path d="m8 4 12 8-12 8z" fill="currentColor" stroke="none"/></symbol>
    <symbol id="re-pause" viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z" fill="currentColor" stroke="none"/></symbol>
    <symbol id="re-back" viewBox="0 0 24 24"><path d="M5 6v12m13-12-9 6 9 6Z"/></symbol>
    <symbol id="re-next" viewBox="0 0 24 24"><path d="M19 6v12M6 6l9 6-9 6Z"/></symbol>
    <symbol id="re-volume" viewBox="0 0 24 24"><path d="m3 9 4 0 5-4v14l-5-4H3Zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></symbol>
    <symbol id="re-muted" viewBox="0 0 24 24"><path d="M3 9h4l5-4v14l-5-4H3Zm13 1 5 5m0-5-5 5"/></symbol>
    <symbol id="re-submit" viewBox="0 0 24 24"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" stroke-width="2.2"/></symbol>
    <symbol id="re-save" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M9 21h6m-3-4v4"/></symbol>
    <symbol id="re-trash" viewBox="0 0 24 24"><path d="M4 6h16M9 6V3h6v3m-9 0 1 14h10l1-14M10 10v6m4-6v6"/></symbol>
    <symbol id="re-open" viewBox="0 0 24 24"><path d="M3 8V5h6l2 3h10v2M3 10h18l-3 9H3Z"/></symbol>
    <symbol id="re-close" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke-width="2"/></symbol>
  </svg>
  <input type="file" data-re="fileInput" accept="video/*,audio/*,.mp4,.m4v,.mov,.webm,.ogv,.mp3,.wav,.m4a" hidden>
  <div class="re-empty" data-re="importPanel">
    <button type="button" class="hm-ico re-x" aria-label="Close the editor" title="Close"><svg aria-hidden="true"><use href="#re-close"/></svg></button>
    <div class="clean-drop">
      <svg class="re-intro" viewBox="0 0 80 64" aria-hidden="true">
        <rect x="7" y="7" width="66" height="48" rx="10" fill="var(--hm-paper)" stroke="var(--line-2)"/>
        <path d="M18 22v-5h6m32 0h6v5M18 40v5h6m32 0h6v-5"/>
        <path d="M35 23v16l13-8Z" fill="currentColor"/>
      </svg>
      <p>Drop a video or audio file here</p>
      <button type="button" class="pill-btn primary" data-re="chooseVideo"><svg><use href="#re-open"/></svg>Choose file</button>
      <span class="clean-note">Your file stays here until you submit a repair.</span>
    </div>
  </div>
  <div class="re-loading" data-re="loading" role="status" hidden><span>Opening file…</span></div>
  <div class="re-notice" data-re="notice" role="status" aria-live="polite" hidden></div>
  <div data-re="workspace" class="re-work" hidden>
    <div class="re-bar">
      <div class="re-info" translate="no">
        <strong data-re="projectTitle"></strong>
        <span data-re="projectDetails"></span>
      </div>
      <div class="re-actions">
        <button type="button" class="pill-btn ghost" data-re="changeVideo"><svg><use href="#re-open"/></svg>Choose video</button>
        <button type="button" class="pill-btn primary" data-re="submitRepair" disabled><svg aria-hidden="true"><use href="#re-submit"/></svg>Submit Repair</button>
        <button type="button" class="hm-ico re-x" aria-label="Close the editor" title="Close"><svg aria-hidden="true"><use href="#re-close"/></svg></button>
      </div>
    </div>
    <div class="re-player re-card">
      <div data-re="stage" class="re-stage">
        <div data-re="picture" class="re-picture">
          <video data-re="media" playsinline muted></video>
          <div data-re="drawing" class="re-drawing" tabindex="0" role="group" aria-label="Picture" aria-describedby="re-pictureHelp">
            <div data-re="videoMarks" class="re-marks"></div>
            <div data-re="draftBox" class="re-box re-draft" hidden>
              <i data-corner="nw"></i><i data-corner="ne"></i><i data-corner="se"></i><i data-corner="sw"></i>
            </div>
          </div>
        </div>
        <p class="re-hint re-hint-pic" aria-hidden="true"><svg><use href="#re-frame"/></svg><span>Draw a box on the video around what to fix</span></p>
        <span class="hm-sr" id="re-pictureHelp">Drag to draw a box. Press Enter to mark the center.</span>
      </div>
      <div class="re-transport" data-re="transport">
        <button type="button" class="pill-btn" data-re="play" aria-label="Play"><svg><use href="#re-play"/></svg></button>
        <button type="button" class="hm-ico" data-re="stepBack" aria-label="Back one second"><svg><use href="#re-back"/></svg></button>
        <button type="button" class="hm-ico" data-re="stepForward" aria-label="Forward one second"><svg><use href="#re-next"/></svg></button>
        <div class="re-clock" translate="no"><span data-re="currentTime">00:00.0</span> / <span data-re="totalTime"></span></div>
        <button type="button" class="hm-ico" data-re="mute" aria-label="Unmute"><svg><use href="#re-muted"/></svg></button>
        <select data-re="speed" class="field" aria-label="Playback speed">
          <option value="0.5">0.5×</option><option selected value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option>
        </select>
      </div>
    </div>
    <div data-re="timeline" class="re-timeline re-card" role="group" aria-label="Timeline">
      <div class="re-labels" aria-hidden="true">
        <div></div>
        <div class="re-film-label"><svg><use href="#re-film"/></svg><span>Picture</span></div>
        <div><svg><use href="#re-wave"/></svg><span>Audio</span></div>
      </div>
      <div data-re="lanes" class="re-lanes">
        <div data-re="ruler" class="re-ruler" role="slider" tabindex="0" aria-label="Playback position" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" aria-valuetext="00:00">
          <div data-re="ticks" translate="no"></div>
        </div>
        <div data-re="filmLane" class="re-film">
          <canvas data-re="filmstrip" aria-hidden="true"></canvas><div data-re="framePins" class="re-marks"></div>
        </div>
        <div data-re="audioLane" class="re-audio" role="group" tabindex="0" aria-label="Audio" aria-describedby="re-audioHelp">
          <canvas data-re="waveform" aria-hidden="true"></canvas><div data-re="audioMarks" class="re-marks"></div>
          <div data-re="draftRange" class="re-range re-draft" hidden><i data-corner="w"></i><i data-corner="e"></i></div>
          <span data-re="waveStatus" hidden></span>
          <p class="re-hint re-hint-audio" aria-hidden="true"><svg><use href="#re-wave"/></svg><span>Drag across the audio to fix a word or sound</span></p>
        </div>
        <div data-re="playhead" class="re-playhead" aria-hidden="true"></div>
      </div>
      <span class="hm-sr" id="re-audioHelp">Drag to mark audio or press Enter at each end. Use the arrow keys to seek.</span>
    </div>
    <aside class="re-notes re-card" aria-labelledby="re-notesTitle">
      <div class="re-notes-head"><svg><use href="#re-notes"/></svg><h2 id="re-notesTitle">Notes</h2><span data-re="noteCount" translate="no">0</span></div>
      <form data-re="noteEditor" class="re-form" hidden>
        <div class="re-note-top"><label for="re-noteText" data-re="editorTitle"></label><span data-re="editorTime" translate="no"></span></div>
        <textarea id="re-noteText" data-re="noteText" class="field area" rows="3" maxlength="2000" required></textarea>
        <details class="re-advanced" data-re="audioAdvanced" hidden>
          <summary><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg><span>Advanced</span></summary>
          <div class="re-note-top">
            <label for="re-phonetic">Phonetic spelling</label>
            <span>Optional</span>
          </div>
          <input id="re-phonetic" data-re="phoneticSpelling" class="field" type="text" maxlength="${phoneticLimit}"
            placeholder="REN-der" dir="auto" spellcheck="false" autocorrect="off" autocapitalize="off" autocomplete="off" translate="no">
        </details>
        <div class="re-actions">
          <button type="button" class="hm-ico" data-re="deleteNote" aria-label="Delete note" hidden><svg><use href="#re-trash"/></svg></button>
          <button type="button" class="pill-btn" data-re="cancelNote">Cancel</button>
          <button type="submit" class="pill-btn primary" data-re="saveNote" disabled>Save note</button>
        </div>
      </form>
      <div data-re="emptyState" class="re-no-notes">
        <strong>Pick what to fix</strong>
        <div class="re-how re-how-pic"><svg><use href="#re-frame"/></svg><div><b>Something you see</b><span>Draw a box on the video.</span></div></div>
        <div class="re-how re-how-audio"><svg><use href="#re-wave"/></svg><div><b>Something you hear</b><span>Drag across the audio bar.</span></div></div>
        <p>Then write what to fix and click Submit Repair.</p>
      </div>
      <ol data-re="notesList" class="re-list"></ol>
      <div class="re-status"><svg><use href="#re-save"/></svg><span data-re="saveState">Notes stay in this browser.</span></div>
    </aside>
  </div>
  <div class="re-drop" data-re="dropOverlay" hidden>Drop a video or audio file here</div>`;

async function sha256(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('');
}

// A new video can reuse all file metadata or the same Home task. Check the bytes too.
// Hash fixed-size chunks in order so a large video never needs a second full copy in memory.
async function chunkHashes(file, signal) {
  const hashes = [], chunkSize = 4 * 1024 * 1024;
  for (let start = 0; start < file.size; start += chunkSize) {
    signal?.throwIfAborted();
    hashes.push(await sha256(await file.slice(start,start+chunkSize).arrayBuffer()));
    signal?.throwIfAborted();
  }
  return hashes;
}

// Reattach only the exact source after a reload, including files with different
// names or timestamps. No media or filename goes into browser storage.
const fingerprint = (person,hashes) => sha256(new TextEncoder().encode(JSON.stringify([person,hashes])));
export async function sourceFingerprint(person,file,signal) {
  return fingerprint(person,await chunkHashes(file,signal));
}

export async function draftKey(person, file, source, signal, onFingerprint) {
  if (!person || !globalThis.crypto?.subtle) return null;
  const identity = source ? [source.task_id, source.kind] : [file.name, file.size, file.lastModified];
  const video = !source || source.kind === 'video';
  if (video) {
    identity.push(source?.job_id ?? null);
    const hashes = await chunkHashes(file,signal).catch(e => { if (!signal?.aborted) throw e; });
    if (!hashes) return null;
    for (const hash of hashes) identity.push(hash);
    if (onFingerprint) onFingerprint(await fingerprint(person,hashes));
  }
  const key = new TextEncoder().encode(JSON.stringify([person, ...identity]));
  // The old video keys cannot prove which take the annotations were written for.
  return (video ? 'rendr.editor.v2:' : 'rendr.editor.v1:') + (await sha256(key));
}

export function mediaURL(value) {
  const url = new URL(value, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/dl/')) throw new Error('invalid_url');
  return url;
}

const limit = (value, min, max) => Math.min(max, Math.max(min, value));
const percent = (value) => `${value * 100}%`;
const precise = (seconds) => Number(seconds.toFixed(6));
const byTime = (a, b) => (a.at ?? a.start) - (b.at ?? b.start) || a.number - b.number;

function clock(seconds, fraction = false) {
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6);
  const total = Math.floor(tenths / 10);
  const hours = Math.floor(total / 3600);
  const minutes = String(Math.floor(total / 60) % 60).padStart(2, '0');
  const secs = String(total % 60).padStart(2, '0');
  return `${hours ? hours + ':' : ''}${minutes}:${secs}${fraction ? '.' + (tenths % 10) : ''}`;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', `#re-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}
function element(tag, className, text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}
function setIcon(button, name) {
  button.querySelector('use').setAttribute('href', `#re-${name}`);
}
export function validNote(note, clip) {
  if (
    !note ||
    typeof note.id !== 'string' ||
    !note.id ||
    note.number < 1 ||
    (clip.kind === 'image' && note.kind !== 'picture') ||
    (clip.kind === 'audio' && note.kind !== 'audio') ||
    typeof note.text !== 'string' ||
    !note.text.trim() ||
    note.text.length > 2000 ||
    !Number.isSafeInteger(note.number)
  )
    return false;
  const validTime = (t) => Number.isFinite(t) && t >= 0 && t <= clip.duration + 0.001;
  if (note.kind === 'audio') {
    const spelling = note.phoneticSpelling;
    return validTime(note.start) && validTime(note.end) && note.end > note.start &&
      (spelling === undefined || (typeof spelling === 'string' && spelling.length <= phoneticLimit && !/[\r\n]/.test(spelling)));
  }
  if (note.kind !== 'picture' || !validTime(note.at) || !note.box) return false;
  const { x, y, w, h } = note.box;
  return [x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1.000001 && y + h <= 1.000001;
}
// Waits are canceled when a different file is selected, including while sampling thumbnails.
function waitForMedia(player, event, signal, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const finish = (fn, arg) => {
      clearTimeout(timer);
      player.removeEventListener(event, ready);
      player.removeEventListener('error', failed);
      signal.removeEventListener('abort', canceled);
      fn(arg);
    };
    const ready = () => finish(resolve);
    const failed = () => finish(reject, new Error('unreadable_video'));
    const canceled = () => finish(reject, new DOMException('file_changed', 'AbortError'));
    const timer = setTimeout(failed, timeout);
    player.addEventListener(event, ready, { once: true });
    player.addEventListener('error', failed, { once: true });
    signal.addEventListener('abort', canceled, { once: true });
    if (signal.aborted) canceled();
  });
}

function releasePlayer(player) {
  player.pause?.();
  player.removeAttribute('src');
  player.load?.();
}

export function repairRequest(clip, notes) {
  return {
    schemaVersion: 1,
    kind: clip.kind,
    file: clip.source ? null : clip.file,
    source: {
      filename: clip.file.name,
      bytes: clip.file.size,
      durationSeconds: precise(clip.duration),
      width: clip.width,
      height: clip.height,
      ...(clip.source ? { taskId: clip.source.task_id, jobId: clip.source.job_id } : {}),
    },
    coordinates: 'Normalized to the visible video frame, origin at top left',
    annotations: [...notes].sort(byTime).map((n) => {
      const base = { id: n.id, number: n.number, type: n.kind, note: n.text };
      if (n.kind === 'audio') {
        const phoneticSpelling = n.phoneticSpelling?.trim();
        return { ...base, startSeconds: precise(n.start), endSeconds: precise(n.end), ...(phoneticSpelling && { phoneticSpelling }) };
      }
      const { x, y, w, h } = n.box;
      return {
        ...base,
        timeSeconds: precise(n.at),
        box: { x: precise(x), y: precise(y), width: precise(w), height: precise(h) },
      };
    }),
  };
}

// leave: back to the tab the member came from (Christian, 2026-12-11: after Submit Repair, or the X, the chat or tab they were
// working in comes back). sent is true after a repair was sent.
export function mountRepairEditor(root, { user, guest, openTrial, leave }) {
  root.innerHTML = template;
  for (const x of root.querySelectorAll('.re-x')) x.addEventListener('click', () => { pause(); leave?.({ sent: false }); });
  const ui = Object.fromEntries([...root.querySelectorAll('[data-re]')].map((el) => [el.dataset.re, el]));
  let video = ui.media;
  let clip = null;
  let notes = [];
  let videoBoxes = [];
  let draft = null;
  let gesture = null;
  let rangeStart = null;
  let pendingLoad = null;
  let animation = 0;
  let soundWanted = true;
  let noticeTimer = 0;
  const visible = () => root.isConnected && root.getClientRects().length > 0;
  const still = () => clip?.kind === 'image';
  const position = () => (still() ? 0 : video.currentTime);
  const pause = () => video.pause?.();

  function showNotice(message, keep = false) {
    clearTimeout(noticeTimer);
    ui.notice.textContent = message;
    ui.notice.hidden = false;
    if (keep) return;
    noticeTimer = setTimeout(() => {
      ui.notice.hidden = true;
    }, 4300);
  }
  function noteTime(note) {
    if (still()) return '';
    return note.kind === 'picture' ? clock(note.at, true) : `${clock(note.start, true)} – ${clock(note.end, true)}`;
  }

  function restoreNotes() {
    if (!clip.key) return [];
    try {
      const value = JSON.parse(localStorage.getItem(clip.key) || '[]');
      return Array.isArray(value) ? value.filter((note) => validNote(note, clip)) : [];
    } catch {
      return [];
    }
  }
  function persistNotes() {
    if (clip.key) {
      try {
        if (notes.length) localStorage.setItem(clip.key, JSON.stringify(notes));
        else localStorage.removeItem(clip.key);
        ui.saveState.textContent = 'Saved in this browser';
        return;
      } catch {
        /* Keep notes in memory if the browser cannot save them. */
      }
    }
    ui.saveState.textContent = 'Session only';
    showNotice('These notes will disappear if you switch files or leave this page.');
  }
  function allowNewDraft() {
    if (!draft) return true;
    const old = notes.find((n) => n.id === draft.id);
    const moved = old && (old.box !== draft.box || old.start !== draft.start || old.end !== draft.end);
    const spellingChanged = draft.kind === 'audio' && ui.phoneticSpelling.value !== (draft.phoneticSpelling || '');
    if (!moved && !spellingChanged && ui.noteText.value === draft.text) {
      closeEditor(false);
      return true;
    }
    showNotice('Save or cancel the open note first.');
    if (spellingChanged) ui.audioAdvanced.open = true;
    (spellingChanged ? ui.phoneticSpelling : ui.noteText).focus();
    return false;
  }

  // A Home tile is a signed media link. The existing playback worker handles trusted devices.
  // Only a deliberate Fix on a locked file may ask for the recovery code.
  async function readTile(source, signal) {
    if (!source.task_id || !['video', 'image', 'audio'].includes(source.kind)) throw new Error('invalid_tile');
    const url = mediaURL(source.url);
    const get = () => fetch(url, { signal, cache: 'no-store', redirect: 'error', headers: { 'X-Rendr-Key-Challenge': '1' } });
    let response = await get();
    if (response.status === 423 && !signal.aborted && visible() && (await restoreVideoKey())) response = await get();
    if (!response.ok) throw new Error('unavailable');
    const blob = await response.blob();
    const name = url.pathname.split('/').pop();
    return new File([blob], name, { type: blob.type });
  }

  async function importFile(local, source = null) {
    if (guest) return openTrial();
    if (!allowNewDraft()) return;
    const localAudio = local && (local.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|flac|oga|opus)$/i.test(local.name));
    if (local && !localAudio && !local.type.startsWith('video/') && !/\.(mp4|m4v|mov|webm|og[gv]|mkv|avi)$/i.test(local.name)) {
      showNotice('Drop a video or audio file here');
      return;
    }
    pendingLoad?.abort();
    pause();
    const controller = new AbortController();
    const { signal } = controller;
    pendingLoad = controller;
    const kind = source?.kind || (localAudio ? 'audio' : 'video');
    const image = kind === 'image';
    const player = document.createElement(image ? 'img' : kind === 'audio' ? 'audio' : 'video');
    const bar = waitBar({ ms: 3500 });
    ui.loading.append(bar.el);
    ui.loading.hidden = false;
    // Hide the previous take immediately, but keep it intact until the new file can play.
    ui.notice.hidden = ui.importPanel.hidden = ui.workspace.hidden = true;
    let installed = false,
      url;
    try {
      const file = local || (await readTile(source, signal));
      if (signal.aborted) return;
      const profile = await user();
      if (signal.aborted) return;
      url = URL.createObjectURL(file);
      if (!image) {
        player.playsInline = true;
        player.preload = 'auto';
        player.muted = true;
      } else player.alt = '';
      const ready = waitForMedia(player, image ? 'load' : 'loadeddata', signal, 26000);
      player.src = url;
      let fileHash;
      const [, key] = await Promise.all([ready, draftKey(profile?.id, file, source, signal,h => { fileHash = h; }).catch(() => null)]);
      if (signal.aborted || !visible() || !allowNewDraft()) return;
      const width = player.videoWidth || player.naturalWidth || 0;
      const height = player.videoHeight || player.naturalHeight || 0;
      const duration = image ? 0 : player.duration;
      if ((!image && (!Number.isFinite(duration) || duration <= 0)) || (kind !== 'audio' && !(width && height))) {
        throw new Error('unplayable');
      }
      resetGesture();
      clearKeyboardRange();
      clip?.controller.abort();
      cancelAnimationFrame(animation);
      animation = 0;
      video.replaceWith(player);
      releasePlayer(video);
      if (clip) URL.revokeObjectURL(clip.url);
      video = player;
      installed = true;
      clip = {
        file,
        url,
        controller,
        duration,
        width,
        height,
        kind,
        key,
        person: profile?.id,
        fileHash,
        source: source && { task_id: source.task_id, job_id: source.job_id },
        peaks: null,
        thumbs: [],
        thumbCount: 0,
      };
      notes = restoreNotes();
      root.dataset.kind = kind;
      ui.projectTitle.textContent = file.name;
      ui.projectTitle.title = file.name;
      ui.projectDetails.textContent = [width && `${width} × ${height}`, duration && clock(duration)]
        .filter(Boolean)
        .join('  ·  ');
      ui.saveState.textContent = !key ? 'Session only' : notes.length ? 'Saved in this browser' : 'Notes stay in this browser.';
      ui.stage.hidden = kind === 'audio';
      ui.timeline.hidden = ui.transport.hidden = image;
      renderNotes();
      ui.workspace.hidden = false;
      if (!image) {
        ui.ruler.setAttribute('aria-valuemax', String(duration));
        ui.totalTime.textContent = clock(duration);
        video.playbackRate = Number(ui.speed.value);
        video.muted = kind === 'video' && !soundWanted;
        bindPlayback(clip);
        updateSound();
        updateTransport();
        makeWaveform(clip);
        if (kind === 'video') makeFilmstrip(clip);
      }
      fitLayout();
    } catch {
      if (!signal.aborted)
        showNotice(
          source
            ? 'Could not open this file. Reopen it from Home or choose a video.'
            : 'This video cannot play here. Try an MP4 or WebM.',
        );
    } finally {
      bar.stop();
      bar.el.remove();
      if (!installed) {
        controller.abort();
        releasePlayer(player);
        if (url) URL.revokeObjectURL(url);
      }
      if (pendingLoad === controller) {
        pendingLoad = null;
        ui.loading.hidden = true;
        ui.workspace.hidden = !clip;
        ui.importPanel.hidden = Boolean(clip);
      }
    }
  }
  function chooseFile() {
    if (guest) return openTrial();
    if (allowNewDraft()) ui.fileInput.click();
  }
  ui.chooseVideo.addEventListener('click', chooseFile);
  ui.changeVideo.addEventListener('click', chooseFile);
  ui.fileInput.addEventListener('change', () => {
    const [file] = ui.fileInput.files;
    ui.fileInput.value = '';
    if (file) importFile(file);
  });
  function containsFiles(evt) {
    return Array.from(evt.dataTransfer?.types || []).includes('Files');
  }
  root.addEventListener('dragover', (evt) => {
    if (!containsFiles(evt)) return;
    evt.preventDefault();
    evt.stopPropagation();
    ui.dropOverlay.hidden = false;
  });
  root.addEventListener('dragleave', (evt) => {
    if (!root.contains(evt.relatedTarget)) ui.dropOverlay.hidden = true;
  });
  root.addEventListener('drop', (evt) => {
    if (!containsFiles(evt)) return;
    evt.preventDefault();
    evt.stopPropagation();
    ui.dropOverlay.hidden = true;
    if (evt.dataTransfer.files.length !== 1) {
      showNotice('Open one video at a time.');
      return;
    }
    importFile(evt.dataTransfer.files[0]);
  });
  function updateSound() {
    const label = video.muted ? 'Unmute' : 'Mute';
    ui.mute.setAttribute('aria-label', label);
    ui.mute.title = label;
    setIcon(ui.mute, video.muted ? 'muted' : 'volume');
  }
  function drawClock() {
    if (!clip) return;
    const t = limit(position(), 0, clip.duration);
    ui.lanes.style.setProperty('--progress', percent(clip.duration ? t / clip.duration : 0));
    const label = clock(t, true);
    if (!still() && ui.currentTime.textContent !== label) {
      ui.currentTime.textContent = label;
      ui.ruler.setAttribute('aria-valuenow', String(precise(t)));
      ui.ruler.setAttribute('aria-valuetext', label);
    }
    for (const { note, button } of videoBoxes) {
      button.hidden = Math.abs(note.at - t) > 0.045 || draft?.id === note.id;
    }
    if (rangeStart !== null) drawRange(ui.draftRange, Math.min(rangeStart, t), Math.max(rangeStart, t));
  }
  function updateTransport() {
    const playing = !video.paused && !video.ended;
    root.toggleAttribute('data-playing', playing); // the pick-what-to-fix hints step aside while it plays
    setIcon(ui.play, playing ? 'pause' : 'play');
    ui.play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    ui.play.title = playing ? 'Pause' : 'Play';
    drawClock();
  }
  function animateHead() {
    drawClock();
    animation = !video.paused && !video.ended ? requestAnimationFrame(animateHead) : 0;
  }
  function bindPlayback(owner) {
    const opts = { signal: owner.controller.signal };
    video.addEventListener(
      'play',
      () => {
        updateTransport();
        if (!animation) animation = requestAnimationFrame(animateHead);
      },
      opts,
    );
    video.addEventListener('pause', updateTransport, opts);
    video.addEventListener('ended', updateTransport, opts);
    video.addEventListener('timeupdate', drawClock, opts);
    video.addEventListener('seeked', drawClock, opts);
    video.addEventListener('volumechange', updateSound, opts);
    video.addEventListener('error', () => showNotice('Playback stopped. Try another file.'), opts);
  }
  async function startPlayback() {
    if (!clip || still() || draft || !visible()) return;
    const player = video;
    if (player.ended || player.currentTime >= clip.duration) player.currentTime = 0;
    try {
      await player.play();
    } catch (error) {
      if (error.name !== 'AbortError' && player === video) showNotice('Playback stopped. Try another file.');
    }
  }
  function togglePlayback() {
    if (!clip || still() || !allowNewDraft()) return;
    clearKeyboardRange();
    if (video.paused) startPlayback();
    else video.pause();
  }
  function seek(time) {
    if (!clip || still()) return;
    video.currentTime = limit(time, 0, clip.duration);
    drawClock();
  }
  function step(delta) {
    if (clip && !still() && allowNewDraft()) {
      video.pause();
      seek(video.currentTime + delta);
    }
  }
  ui.play.addEventListener('click', togglePlayback);
  ui.mute.addEventListener('click', () => {
    video.muted = !video.muted;
    soundWanted = !video.muted;
    updateSound();
  });
  ui.speed.addEventListener('change', () => {
    video.playbackRate = Number(ui.speed.value);
  });
  ui.stepBack.addEventListener('click', () => step(-1));
  ui.stepForward.addEventListener('click', () => step(1));

  function canvasContext(canvas) {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return null;
    const scale = Math.min(window.devicePixelRatio || 1, 2.5);
    const pw = Math.round(width * scale),
      ph = Math.round(height * scale);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(pw / width, 0, 0, ph / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
  }
  function paintWave() {
    const surface = canvasContext(ui.waveform);
    if (!surface || !clip) return;
    const { ctx, width, height } = surface;
    ctx.fillStyle = '#bdbdbf';
    ctx.fillRect(0, (height - 1) / 2, width, 1);
    if (!clip.peaks) return;
    ctx.fillStyle = '#606064';
    const bars = Math.ceil(width / 3),
      spacing = width / bars;
    for (let i = 0; i < bars; i++) {
      const start = Math.floor((i * clip.peaks.length) / bars),
        end = Math.max(start + 1, Math.floor(((i + 1) * clip.peaks.length) / bars));
      let peak = 0;
      for (let p = start; p < end; p++) peak = Math.max(peak, clip.peaks[p]);
      const length = peak * (height - 6);
      ctx.fillRect(i * spacing, (height - length) / 2, Math.max(1, spacing - 1), length);
    }
  }
  async function makeWaveform(owner) {
    ui.waveStatus.textContent = 'Reading audio…';
    ui.waveStatus.hidden = false;
    const bar = waitBar({ ms: 1500 });
    ui.waveStatus.append(bar.el);
    try {
      // decodeAudioData requires the entire file in memory. Long recordings keep timed ranges
      // and seeking even if decoding the whole soundtrack would exhaust a phone's memory.
      if (owner.file.size > 192 * 1024 * 1024 || owner.duration > 1800) throw new Error('too_large');
      const Decoder = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const decoder = new Decoder(1, 128, 12000);
      const bytes = await owner.file.arrayBuffer();
      if (owner !== clip) return;
      const audio = await decoder.decodeAudioData(bytes);
      if (owner !== clip) return;
      const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
      const count = 2048,
        peaks = new Float32Array(count);
      const frames = owner.duration * audio.sampleRate;
      const stride = Math.max(1, Math.floor((audio.length * channels.length) / 6500000));
      for (let bin = 0; bin < count; bin++) {
        const first = Math.min(audio.length, Math.floor((bin * frames) / count));
        const end = Math.min(audio.length, Math.max(first + 1, Math.floor(((bin + 1) * frames) / count)));
        let max = 0,
          squares = 0,
          n = 0;
        for (const channel of channels)
          for (let j = first; j < end; j += stride) {
            const value = Math.abs(channel[j]);
            max = Math.max(max, value);
            squares += value * value;
            n++;
          }
        peaks[bin] = 0.42 * max + 0.58 * Math.sqrt(squares / Math.max(1, n));
      }
      const ordered = peaks.slice().sort();
      const reference = Math.max(ordered[Math.floor(count * 0.985)], ordered[count - 1] * 0.25, 0.001);
      owner.peaks = peaks.map((p) => Math.pow(Math.min(1, p / reference), 0.84));
      ui.waveStatus.textContent = 'Silent audio';
      ui.waveStatus.hidden = ordered[count - 1] > 0;
    } catch {
      if (owner !== clip) return;
      ui.waveStatus.textContent = 'Waveform unavailable. Drag to mark a range.';
      ui.waveStatus.hidden = false;
    } finally {
      bar.stop();
      bar.el.remove();
    }
    paintWave();
  }
  function cover(ctx, image, sourceW, sourceH, x, y, width, height) {
    const ratio = Math.max(width / sourceW, height / sourceH);
    const w = width / ratio,
      h = height / ratio;
    ctx.drawImage(image, (sourceW - w) / 2, (sourceH - h) * 0.4, w, h, x, y, width, height);
  }
  function paintFilm() {
    const surface = canvasContext(ui.filmstrip);
    if (!surface || !clip?.thumbCount) return;
    const { ctx, width, height } = surface,
      tile = width / clip.thumbCount;
    clip.thumbs.forEach((thumb, i) => {
      cover(ctx, thumb, thumb.width, thumb.height, i * tile, 0, tile, height);
      ctx.fillStyle = '#ffffff65';
      ctx.fillRect(i * tile, 0, 1, height);
    });
  }
  async function makeFilmstrip(owner) {
    const sampler = document.createElement('video');
    sampler.muted = true;
    sampler.playsInline = true;
    sampler.preload = 'auto';
    owner.thumbCount = Math.min(18, Math.max(4, Math.ceil(owner.duration * 2)));
    const signal = owner.controller.signal;
    try {
      const loaded = waitForMedia(sampler, 'loadeddata', signal);
      sampler.src = owner.url;
      await loaded;
      for (let i = 0; i < owner.thumbCount; i++) {
        if (signal.aborted) return;
        const t = (owner.duration * (i + 0.5)) / owner.thumbCount;
        const ready = waitForMedia(sampler, 'seeked', signal, 7000);
        sampler.currentTime = t;
        await ready;
        const thumb = document.createElement('canvas');
        thumb.width = 140;
        thumb.height = 78;
        cover(thumb.getContext('2d'), sampler, sampler.videoWidth, sampler.videoHeight, 0, 0, thumb.width, thumb.height);
        owner.thumbs.push(thumb);
        if (owner === clip) paintFilm();
      }
    } catch {
      /* Seeking and the audio timeline also work without thumbnails. */
    } finally {
      releasePlayer(sampler);
    }
  }
  function paintRuler() {
    ui.ticks.replaceChildren();
    if (!clip || still()) return;
    const width = ui.lanes.clientWidth,
      duration = clip.duration;
    const ideal = duration / Math.max(2, width / 84);
    const unit =
      [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 180, 300, 600, 900, 1800, 3600, 7200].find((v) => v >= ideal) ||
      Math.ceil(ideal / 3600) * 3600;
    ui.ruler.style.setProperty('--minor', percent(unit / 5 / duration));
    function tick(t, extra = '') {
      const mark = element('span', 're-tick');
      if (extra) mark.classList.add(extra);
      mark.style.left = percent(t / duration);
      mark.append(element('span', '', clock(t, unit < 1)));
      ui.ticks.append(mark);
    }
    tick(0, 'first');
    for (let t = unit; t < duration; t += unit) if (((duration - t) / duration) * width > 54) tick(t);
    tick(duration, 'last');
  }

  function fitLayout() {
    if (!clip || !visible()) return;
    if (clip.width) {
      const scale = Math.min(ui.stage.clientWidth / clip.width, ui.stage.clientHeight / clip.height);
      ui.picture.style.width = `${clip.width * scale}px`;
      ui.picture.style.height = `${clip.height * scale}px`;
    }
    if (!still()) {
      paintRuler();
      paintFilm();
      paintWave();
    }
  }
  const resize = new ResizeObserver(() => {
    if (!visible()) {
      pendingLoad?.abort();
      pause();
      resetGesture();
      clearKeyboardRange();
      ui.dropOverlay.hidden = true;
    } else fitLayout();
  });
  for (const el of [root, ui.stage, ui.lanes]) resize.observe(el);
  window.addEventListener('pagehide', (e) => {
    pause();
    if (e.persisted) return;
    pendingLoad?.abort();
    clip?.controller.abort();
    if (clip) URL.revokeObjectURL(clip.url);
    resize.disconnect();
  });
  function setBox(node, box) {
    node.style.left = percent(box.x);
    node.style.top = percent(box.y);
    node.style.width = percent(box.w);
    node.style.height = percent(box.h);
  }
  function drawRange(node, start, end) {
    node.style.left = percent(start / clip.duration);
    node.style.width = percent((end - start) / clip.duration);
    node.hidden = false;
  }
  function clearKeyboardRange() {
    rangeStart = null;
    if (draft?.kind !== 'audio') ui.draftRange.hidden = true;
  }
  function newNote(kind, fields) {
    const nextNumber = notes.reduce((highest, n) => Math.max(highest, n.number), 0) + 1;
    return {
      id: window.crypto?.randomUUID?.() || `note-${Date.now()}-${Math.random()}`,
      number: nextNumber,
      kind,
      text: '',
      ...fields,
    };
  }
  function noteButton(className, note, label) {
    const button = element('button', className);
    button.type = 'button';
    button.dataset.noteId = note.id;
    // The row already has text. Its time and the member's own words stay separate from translated labels.
    if (className !== 're-row') {
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-describedby', 're-copy-' + note.number);
    }
    button.title = noteTime(note);
    button.addEventListener('click', (event) => {
      if (className === 're-row' || event.detail === 0) revisit(note);
    });
    return button;
  }
  function syncSubmit() {
    ui.submitRepair.disabled = Boolean(clip?.submitting) ||
      (draft ? !ui.noteText.value.trim() : notes.length === 0);
  }
  function renderNotes() {
    ui.noteCount.textContent = String(notes.length);
    syncSubmit();
    ui.submitRepair.classList.toggle('primary', !draft);
    ui.emptyState.hidden = notes.length > 0 || Boolean(draft);
    ui.notesList.replaceChildren();
    ui.videoMarks.replaceChildren();
    ui.audioMarks.replaceChildren();
    ui.framePins.replaceChildren();
    videoBoxes = [];
    const ordered = [...notes].sort(byTime);
    for (const note of ordered) {
      const picture = note.kind === 'picture',
        name = picture ? 'Picture' : 'Audio';
      const row = noteButton('re-row', note, picture ? 'Picture note' : 'Audio note');
      if (draft?.id === note.id) row.classList.add('active');
      const top = element('span', 're-note-top');
      const kind = element('span', 're-kind');
      kind.append(icon(picture ? 'frame' : 'wave'), element('span', '', name), String(note.number).padStart(2, '0'));
      top.append(kind, element('span', 're-at', noteTime(note)));
      const copy = element('span', 're-copy', note.text);
      copy.id = 're-copy-' + note.number;
      copy.setAttribute('translate', 'no');
      row.append(top, copy);
      if (!picture && note.phoneticSpelling) {
        const pronunciation = element('span', 're-said');
        const value = element('bdi', '', note.phoneticSpelling);
        value.setAttribute('translate', 'no');
        pronunciation.append(element('span', '', 'Said as'), ' ', value);
        row.append(pronunciation);
      }
      const li = element('li');
      li.append(row);
      ui.notesList.append(li);
      const mark = noteButton(picture ? 're-box' : 're-range', note, picture ? 'Picture note' : 'Audio note');
      mark.append(element('span', 're-tag', `${picture ? 'V' : 'A'}${note.number}`));
      if (picture) {
        setBox(mark, note.box);
        ui.videoMarks.append(mark);
        videoBoxes.push({ note, button: mark });
        if (still()) continue;
        const pin = noteButton('re-pin', note, 'Picture note');
        pin.style.setProperty('--at', percent(note.at / clip.duration));
        ui.framePins.append(pin);
      } else {
        drawRange(mark, note.start, note.end);
        mark.hidden = draft?.id === note.id;
        ui.audioMarks.append(mark);
      }
    }
    drawClock();
  }
  function openEditor(note, existing = false) {
    pause();
    clearKeyboardRange();
    draft = { ...note, existing };
    const picture = note.kind === 'picture';
    ui.draftBox.hidden = !picture;
    ui.draftRange.hidden = picture;
    if (picture) setBox(ui.draftBox, note.box);
    else drawRange(ui.draftRange, note.start, note.end);
    ui.editorTitle.textContent = picture ? 'Picture note' : 'Audio note';
    ui.editorTime.textContent = noteTime(note);
    ui.noteText.value = note.text;
    ui.audioAdvanced.hidden = picture;
    ui.phoneticSpelling.value = picture ? '' : note.phoneticSpelling || '';
    ui.audioAdvanced.open = Boolean(ui.phoneticSpelling.value);
    ui.noteText.placeholder = 'What needs to change?';
    ui.deleteNote.hidden = !existing;
    ui.saveNote.disabled = !note.text.trim();
    ui.noteEditor.hidden = false;
    renderNotes();
    ui.noteText.focus({ preventScroll: true });
    ui.noteEditor.scrollIntoView({ block: 'nearest' });
  }
  function closeEditor(restoreFocus = true) {
    const target = draft?.kind === 'audio' ? ui.audioLane : ui.drawing;
    draft = null;
    ui.noteEditor.hidden = true;
    ui.noteText.value = '';
    ui.phoneticSpelling.value = '';
    ui.audioAdvanced.open = false;
    ui.editorTime.textContent = '';
    ui.draftBox.hidden = ui.draftRange.hidden = true;
    renderNotes();
    if (restoreFocus) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    }
  }
  function revisit(note) {
    if (draft?.id === note.id) {
      ui.noteText.focus();
      return;
    }
    if (!allowNewDraft()) return;
    pause();
    seek(note.at ?? note.start);
    const anchor = note.kind === 'picture' ? ui.picture : ui.audioLane;
    const rect = anchor.getBoundingClientRect();
    if (rect.bottom < 24 || rect.top >= window.innerHeight - 24) anchor.scrollIntoView({ block: 'center' });
    openEditor(note, true);
  }
  ui.cancelNote.addEventListener('click', () => closeEditor());
  ui.noteText.addEventListener('input', () => {
    ui.saveNote.disabled = !ui.noteText.value.trim();
    syncSubmit();
  });
  function saveDraft(restoreFocus) {
    if (!draft || gesture || !ui.noteText.value.trim()) return false;
    const { existing, ...saved } = draft;
    saved.text = ui.noteText.value.trim();
    const spelling = ui.phoneticSpelling.value.trim();
    if (saved.kind === 'audio' && spelling) saved.phoneticSpelling = spelling;
    else delete saved.phoneticSpelling;
    notes = existing ? notes.map((n) => (n.id === saved.id ? saved : n)) : [...notes, saved];
    clip.preferredNote = saved.id;
    persistNotes();
    closeEditor(restoreFocus);
    return true;
  }
  ui.noteEditor.addEventListener('submit', (evt) => {
    evt.preventDefault();
    saveDraft(true);
  });
  ui.deleteNote.addEventListener('click', () => {
    if (!draft?.existing) return;
    notes = notes.filter((n) => n.id !== draft.id);
    persistNotes();
    closeEditor();
  });
  function point(event, surface) {
    const r = surface.getBoundingClientRect();
    return { x: limit((event.clientX - r.left) / r.width, 0, 1), y: limit((event.clientY - r.top) / r.height, 0, 1) };
  }
  function rectangle(a, b) {
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  }
  function resetGesture() {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    if (g.surface.hasPointerCapture(g.pointer)) g.surface.releasePointerCapture(g.pointer);
    if (!draft) ui.draftBox.hidden = ui.draftRange.hidden = true;
  }
  function beginGesture(event, mode) {
    if (!clip || gesture || event.button !== 0 || !event.isPrimary) return;
    const adjust = draft && event.target.closest('.re-draft');
    if (!adjust && !allowNewDraft()) return;
    event.preventDefault();
    clearKeyboardRange();
    const surface = event.currentTarget;
    const start = point(event, surface);
    const hitId = event.target.closest('[data-note-id]')?.dataset.noteId;
    const original = adjust ? { ...draft } : null;
    const corner = adjust && event.target.dataset.corner;
    gesture = {
      mode,
      surface,
      hitId,
      corner,
      original,
      pointer: event.pointerId,
      start,
      time: position(),
      clientX: event.clientX,
      clientY: event.clientY,
      wasPlaying: !still() && !video.paused,
      moved: false,
    };
    pause();
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    if (mode === 'seek' && !hitId) seek(start.x * clip.duration);
  }
  function updateGesture(event) {
    const g = gesture;
    if (!g || event.pointerId !== g.pointer) return;
    const now = point(event, g.surface);
    if (g.original) {
      const { corner, original, start } = g;
      const dx = now.x - start.x;
      if (g.mode === 'picture') {
        const b = original.box;
        let x = b.x,
          y = b.y,
          right = b.x + b.w,
          bottom = b.y + b.h;
        const dy = now.y - start.y;
        if (!corner) {
          x = limit(b.x + dx, 0, 1 - b.w);
          y = limit(b.y + dy, 0, 1 - b.h);
          right = x + b.w;
          bottom = y + b.h;
        } else {
          const minW = Math.min(b.w, 3 / ui.picture.clientWidth);
          const minH = Math.min(b.h, 3 / ui.picture.clientHeight);
          if (corner.includes('w')) x = limit(x + dx, 0, right - minW);
          else right = limit(right + dx, x + minW, 1);
          if (corner.includes('n')) y = limit(y + dy, 0, bottom - minH);
          else bottom = limit(bottom + dy, y + minH, 1);
        }
        draft.box = { x, y, w: right - x, h: bottom - y };
        setBox(ui.draftBox, draft.box);
      } else {
        const dt = dx * clip.duration;
        const min = Math.min(original.end - original.start, (3 * clip.duration) / ui.audioLane.clientWidth);
        if (corner === 'w') draft.start = limit(original.start + dt, 0, original.end - min);
        else if (corner === 'e') draft.end = limit(original.end + dt, original.start + min, clip.duration);
        else {
          const shift = limit(dt, -original.start, clip.duration - original.end);
          draft.start = original.start + shift;
          draft.end = original.end + shift;
        }
        drawRange(ui.draftRange, draft.start, draft.end);
        ui.editorTime.textContent = noteTime(draft);
      }
      return;
    }
    const x = Math.abs(event.clientX - g.clientX),
      y = Math.abs(event.clientY - g.clientY);
    if (g.mode === 'seek') {
      if (x >= 4) g.moved = true;
      if (!g.hitId || g.moved) seek(now.x * clip.duration);
      return;
    }
    if (!g.moved && (g.mode === 'picture' ? Math.max(x, y) < 4 : x < 5)) return;
    g.moved = true;
    if (g.mode === 'picture') {
      setBox(ui.draftBox, rectangle(g.start, now));
      ui.draftBox.hidden = false;
    } else drawRange(ui.draftRange, Math.min(g.start.x, now.x) * clip.duration, Math.max(g.start.x, now.x) * clip.duration);
  }
  function finishGesture(event) {
    const g = gesture;
    if (!g || g.pointer !== event.pointerId) return;
    updateGesture(event);
    const end = point(event, g.surface);
    resetGesture();
    if (g.original) {
      if (g.mode === 'audio') seek(draft.start);
      return;
    }
    if (!g.moved && g.hitId) {
      const hit = notes.find((n) => n.id === g.hitId);
      if (hit) {
        revisit(hit);
        return;
      }
    }
    if (g.mode === 'seek') {
      if (g.wasPlaying) startPlayback();
      return;
    }
    if (!g.moved) {
      if (g.mode === 'audio') {
        seek(end.x * clip.duration);
        if (g.wasPlaying) startPlayback();
      } else if (!g.wasPlaying) startPlayback();
      return;
    }
    if (g.mode === 'picture') {
      const box = rectangle(g.start, end);
      if (box.w * ui.picture.clientWidth < 3 || box.h * ui.picture.clientHeight < 3) {
        showNotice('Drag a box with both width and height.');
        return;
      }
      openEditor(newNote('picture', { at: g.time, box }));
    } else {
      const start = Math.min(g.start.x, end.x) * clip.duration,
        finish = Math.max(g.start.x, end.x) * clip.duration;
      if (finish <= start) return;
      seek(start);
      openEditor(newNote('audio', { start, end: finish }));
    }
  }
  function cancelGesture() {
    if (!gesture) return;
    const resume = gesture.wasPlaying;
    if (gesture.original && draft) {
      draft = gesture.original;
      if (draft.kind === 'picture') setBox(ui.draftBox, draft.box);
      else drawRange(ui.draftRange, draft.start, draft.end);
      ui.editorTime.textContent = noteTime(draft);
    }
    resetGesture();
    if (resume) startPlayback();
  }
  for (const [surface, mode] of [
    [ui.drawing, 'picture'],
    [ui.ruler, 'seek'],
    [ui.filmLane, 'seek'],
    [ui.audioLane, 'audio'],
  ]) {
    surface.addEventListener('pointerdown', (evt) => beginGesture(evt, mode));
    surface.addEventListener('pointermove', updateGesture);
    surface.addEventListener('pointerup', finishGesture);
    surface.addEventListener('pointercancel', cancelGesture);
    surface.addEventListener('lostpointercapture', (evt) => {
      if (gesture?.pointer === evt.pointerId) cancelGesture();
    });
  }
  ui.noteEditor.addEventListener('keydown', (evt) => {
    if (evt.target !== ui.noteText && evt.target !== ui.phoneticSpelling) return;
    if (!evt.isComposing && evt.key === 'Enter' && (evt.ctrlKey || evt.metaKey)) {
      evt.preventDefault();
      ui.noteEditor.requestSubmit();
    }
  });
  root.addEventListener('keydown', (evt) => {
    if (evt.isComposing || evt.defaultPrevented) return;
    if (evt.key === 'Escape') {
      evt.stopPropagation();
      if (gesture) {
        cancelGesture();
        return;
      }
      if (draft) {
        evt.preventDefault();
        closeEditor();
      } else {
        cancelGesture();
        clearKeyboardRange();
      }
      return;
    }
    if (
      !clip ||
      draft ||
      evt.altKey ||
      evt.ctrlKey ||
      evt.metaKey ||
      evt.target.closest('input,textarea,select,button,a,[contenteditable="true"]')
    )
      return;
    if (evt.key === 'Enter' && evt.target === ui.drawing) {
      evt.preventDefault();
      pause();
      openEditor(newNote('picture', { at: position(), box: { x: 0.33, y: 0.33, w: 0.34, h: 0.34 } }));
    } else if (evt.key === 'Enter' && evt.target === ui.audioLane) {
      evt.preventDefault();
      pause();
      if (rangeStart === null) {
        rangeStart = video.currentTime;
        drawClock();
        showNotice('Move the playhead, then press Enter to finish the audio range.');
      } else if (Math.abs(rangeStart - video.currentTime) > 0.001) {
        const start = Math.min(rangeStart, video.currentTime),
          end = Math.max(rangeStart, video.currentTime);
        seek(start);
        openEditor(newNote('audio', { start, end }));
      }
    } else if (evt.code === 'Space') {
      evt.preventDefault();
      togglePlayback();
    } else if (evt.key === 'ArrowLeft' || evt.key === 'ArrowRight') {
      evt.preventDefault();
      step((evt.key === 'ArrowLeft' ? -1 : 1) * (evt.shiftKey ? 0.1 : 1));
    } else if ((evt.key === 'Home' || evt.key === 'End') && (evt.target === ui.ruler || evt.target === ui.audioLane)) {
      evt.preventDefault();
      pause();
      seek(evt.key === 'Home' ? 0 : clip.duration);
    }
  });
  ui.submitRepair.addEventListener('click', async () => {
    if (!clip || clip.submitting || pendingLoad) return;
    // The instructions say to type a correction and click Submit Repair. Save
    // that draft locally first. Only the confirmation dialog can send a file.
    if (draft && !saveDraft(false)) return;
    if (!notes.length) return;
    const submit = window.csRepair?.submit;
    if (typeof submit !== 'function') return showNotice("Repairs aren't connected yet. Nothing was sent.");
    const owner = clip;
    showNotice('Checking the repair…', true);
    const bar = waitBar({ ms: 4500, label: 'Checking the repair…' });
    ui.notice.append(bar.el);
    const checked = () => {
      bar.stop();
      if (bar.el.parentNode === ui.notice) {
        bar.el.remove();
        ui.notice.hidden = true;
      }
    };
    owner.submitting = true;
    ui.submitRepair.disabled = true;
    try {
      pause();
      const out = await submit(repairRequest(owner, notes), {
        file: owner.file, fileHash: owner.fileHash, key: owner.key || (owner.sessionKey ||= crypto.randomUUID()), signal: owner.controller.signal,
        preferredNote: owner.preferredNote, person: owner.person,
        checked: () => { owner.preferredNote = null; checked(); },
      });
      if (out?.sent && owner === clip && visible()) leave?.({ sent: true });
    } catch (err) {
      if (owner === clip) {
        showNotice(err?.code && err.message ? err.message : 'Something went wrong. Try again', true);
        const dismiss = element('button', 'hm-ico');
        dismiss.type = 'button';
        dismiss.setAttribute('aria-label', 'Dismiss');
        dismiss.append(icon('close'));
        dismiss.onclick = () => { ui.notice.hidden = true; };
        ui.notice.append(dismiss);
      }
    } finally {
      checked();
      owner.submitting = false;
      if (owner === clip) syncSubmit();
    }
  });

  return { open: (source) => importFile(null, source) };
}
