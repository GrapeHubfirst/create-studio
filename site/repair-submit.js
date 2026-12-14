import { api, ApiError } from './api.js';
import { repairPacket, maxRepairBytes, editKind, trackingBox } from './shared/repair-packet.js';
import { sourceFingerprint } from './repair-editor.js';
import { pcmFile, suggestedWord } from './shared/repair-audio.js';
import { rdText } from './shared/pricing.js';
import { waitBar } from './wait-bar.js';

const unsupported = 'This file did not load.';
const disconnected = "Repairs aren't connected yet. Nothing was sent.";
const delayed = "We can't check progress right now. No need to submit again.";
const fallback = 'Something went wrong. Try again';
const endpoint = '/api/repairs';
const puttingBack = 'Putting the repair into your video…';
const originalNeeded = 'Choose the original video to finish this repair in your browser.';
const savedResult = 'Your repair is saved. Choose the original video to try again.';
const unchanged = 'The marked area looks unchanged. Check that the box covers the whole object before trying again.';
const motionInfo = 'Only a silent preview of the marked shot and this note go to the repair service. Your original file stays on this device.';
const followScope = 'Draw around the whole object. The box follows it through the shot.';
const insertScope = 'Draw the box where the new object should appear.';
const moveScope = 'Draw around the subject and describe where it should move.';
const sceneScope = 'The edit stays inside the box you drew.';
const lostTrack = 'The tracker lost the subject. Mark a clearer frame and draw a tighter box. Nothing was sent.';
const longShot = 'A single repair cannot cover this shot at its original frame rate. Trim it to the section you want to edit. Nothing was sent.';
const prepareFailed = 'This browser could not prepare the clip. Try opening the original video in Chrome.';
const inMemory = new Map();
const progress = {
  queued: 'Waiting to start',
  starting: 'Preparing clip…',
  rendering: 'Repairing video…',
  speech: 'Repairing audio…',
  finishing: 'Checking the repair…',
};

async function sha256(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, v => v.toString(16).padStart(2, '0')).join('');
}

// The attempt and the local placement coordinates are keyed to the member,
// original and note. No file, filename, download link or prompt is saved here.
function saved(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    if (/^[0-9a-f-]{36}$/.test(v?.id) && Number.isSafeInteger(v.at)) return v;
  } catch { /* private browsing */ }
  return inMemory.get(key);
}
function remember(key, attempt) {
  inMemory.set(key, attempt);
  try { localStorage.setItem(key, JSON.stringify(attempt)); } catch { /* session only */ }
}
function accepted(key, attempt) {
  if (attempt.accepted) return;
  attempt.accepted = true;
  if (saved(key)?.id === attempt.id) remember(key, attempt);
}

// Keep progress visible through transfer, digest verification and decoding at
// the annotated time. Do not expose a private URL in the UI or browser storage.
async function preview(path, job, media, result, signal, download, placing) {
  const {audioFile,name,seconds,segment,original} = media;
  let video = await api('GET',path + '/result',undefined,{signal,binary:true});
  if (signal.aborted) return;
  const invalid = () => new ApiError(422,'repair_result','This file did not load.');
  if (video.type !== (audioFile ? 'audio/wav' : 'video/mp4') ||
      await sha256(await video.arrayBuffer()) !== job.sha256) throw invalid();
  if (signal.aborted) return;
  if (segment) {
    // A verified server file is only a silent patch. Never offer it as the
    // finished video, even if the browser loses the source or encoding fails.
    const interval = segment.fixed ? [0,66] : job.interval;
    if (!original || !Array.isArray(interval) || interval.length !== 2 ||
        !interval.every(Number.isInteger) || interval[0] < 0 ||
        interval[1] <= interval[0] || interval[1] > segment.frames) throw invalid();
    placing(0);
    try {
      const {restoreSegment} = await import('./shared/repair-restore.js');
      video = await restoreSegment(original,video,segment,interval,signal,placing);
    } catch (error) {
      if (error.code === 'repair_unchanged') throw new ApiError(422,'repair_unchanged',unchanged);
      throw new ApiError(422,'repair_assembly',savedResult);
    }
    if (signal.aborted) return;
    if (!video?.size) throw invalid();
  }
  const player = document.createElement(audioFile ? 'audio' : 'video');
  const url = URL.createObjectURL(video);
  player.preload = 'auto';
  player.controls = true;
  player.playsInline = true;
  const release = () => {
    player.pause();
    player.remove();
    URL.revokeObjectURL(url);
  };
  signal.addEventListener('abort',release,{once:true});
  try {
    await new Promise((resolve,reject) => {
      const listeners = new AbortController();
      const options = {signal:listeners.signal};
      const timeout = setTimeout(() => end(invalid()),30000);
      function end(error) {
        clearTimeout(timeout);
        listeners.abort();
        if (error) reject(error);
        else resolve();
      }
      function playable() {
        if (player.readyState >= 2 && !player.seeking) end();
      }
      signal.addEventListener('abort',() => end(),options);
      player.addEventListener('loadedmetadata',() => {
        if (segment?.fixed) player.currentTime = segment.start + segment.mark;
        else if (seconds > 1) player.currentTime = seconds - 1;
      },options);
      player.addEventListener('error',() => end(invalid()),options);
      for (const event of ['loadeddata','canplay','seeked']) player.addEventListener(event,playable,options);
      player.src = url;
    });
  } catch (err) {
    signal.removeEventListener('abort',release);
    release();
    throw err;
  }
  if (signal.aborted) return;
  result.replaceChildren(player);
  download(() => {
    const link = document.createElement('a');
    link.href = url;
    link.download = name.replace(/\.[^.]+$/, '') + (audioFile ? '-repaired.wav' : '-repaired.mp4');
    link.click();
  });
}

// On reload the browser can resume status checks using the attempt ID.
// A picture repair must be reunited with its exact source before playback.
const receipts = new Map();
const sessionKey = person => 'rendr.repair.running.v1:' + person;
function pending(person) {
  try {
    const records = JSON.parse(sessionStorage.getItem(sessionKey(person)) || '[]');
    return records.filter(r => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(r?.id) &&
      Number.isSafeInteger(r.at) && r.at <= Date.now() && Date.now() - r.at < 86400000);
  } catch { return []; }
}
function savePending(person, id, record) {
  if (!person) return;
  try {
    const list = pending(person).filter(r => r.id !== id);
    if (record) list.push({id,...record});
    if (list.length) sessionStorage.setItem(sessionKey(person),JSON.stringify(list));
    else sessionStorage.removeItem(sessionKey(person));
  } catch { /* The open tab still tracks repairs if storage is unavailable. */ }
}

export function resumeRepairs(person) {
  if (!person) return;
  for (const job of pending(person)) {
    if (receipts.has(job.id)) continue;
    const audioFile = job.audioFile === true;
    const segment = job.segment;
    const media = {audioFile,segment, seconds:segment ? segment.start + segment.mark : 0,
      name:audioFile ? 'audio.wav' : 'video.mp4'};
    trackRepair(job, null, media, '', person, job.small || Boolean(document.querySelector('dialog[open]')));
  }
}

function trackRepair(attempt, initial, media, label, person, small = false, dialog = document.createElement('dialog')) {
  const {id, at} = attempt;
  const path = endpoint + '/' + id;
  receipts.get(id)?.();
  const controller = new AbortController();
  const {signal} = controller;
  let timer, busy = false, done = false, misses = 0, ready = false, awaitingFile = false;
  dialog.className = 're-submit re-review re-live';
  dialog.removeAttribute('aria-labelledby');
  dialog.setAttribute('aria-label', 'Repair submitted');
  const card = document.createElement('section');
  card.className = 're-receipt';
  card.innerHTML = [
    '<header><strong>Repair submitted</strong><span translate="no"></span></header>',
    '<div class="re-step"><p role="status" aria-live="polite"></p><time translate="no"></time></div>',
    '<div class="re-meter" role="progressbar"><i></i><i></i><i></i><i></i><i></i></div>',
    '<div class="re-result"></div>',
    '<footer><button type="button" class="pill-btn ghost">Hide</button>',
    '<button type="button" class="pill-btn ghost re-expand">Show</button>',
    '<button type="button" class="pill-btn primary" hidden></button></footer>',
  ].join('');
  const [close, expand, action] = card.querySelectorAll('button');
  const title = card.querySelector('strong'), line = card.querySelector('p');
  const meter = card.querySelector('.re-meter'), clock = card.querySelector('time');
  const result = card.querySelector('.re-result');
  card.querySelector('header span').textContent = label;
  function tick() {
    const s = Math.floor(Math.max(0, Date.now() - at) / 1000);
    clock.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2,'0');
  }
  tick();
  const elapsed = setInterval(tick,1000);
  function stop() {
    clearInterval(elapsed);
    clearTimeout(timer);
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('online',read);
    done = true;
  }
  function remove() {
    stop();
    controller.abort();
    receipts.delete(id);
    savePending(person,id);
    const parent = card.parentNode;
    if (dialog.open) dialog.close();
    dialog.remove();
    card.remove();
    if (parent?.classList.contains('re-receipts') && !parent.childElementCount) parent.remove();
  }
  function controls() {
    close.hidden = small && !done;
    close.textContent = done ? (small ? 'Dismiss' : 'Close') : 'Hide';
    expand.hidden = !small || (done && !ready);
    expand.textContent = ready ? (media.audioFile ? 'Review audio' : 'Review video') : 'Show';
    action.hidden = ready ? small : !misses && !awaitingFile;
    result.hidden = small;
  }
  function display(minimized) {
    small = minimized;
    controls();
    if (small) {
      if (dialog.open) dialog.close();
      dialog.remove();
      let stack = document.querySelector('.re-receipts');
      if (!stack) {
        stack = document.createElement('div');
        stack.className = 're-receipts';
        const editor = document.getElementById('page-editor');
        if (editor && !editor.hidden) editor.prepend(stack);
        else document.body.append(stack);
      }
      stack.append(card);
    } else {
      const stack = card.parentNode;
      dialog.replaceChildren(card);
      if (stack && !stack.childElementCount) stack.remove();
      if (!dialog.open) {
        document.body.append(dialog);
        dialog.showModal();
      } else close.focus({preventScroll:true});
    }
    savePending(person,id,{at,small,audioFile:media.audioFile,segment:media.segment});
  }
  close.onclick = () => done ? remove() : display(true);
  expand.onclick = () => display(false);
  dialog.oncancel = e => { e.preventDefault(); close.click(); };
  dialog.onkeydown = e => e.stopPropagation();
  receipts.set(id,remove);

  // These are actual server phases, not a percent inferred from elapsed time.
  // The last segment stays active until the browser can play the verified file.
  function stage(state) {
    const i = {queued:0,starting:1,rendering:2,speech:2,finishing:3,opening:4,placing:4}[state];
    const text = state === 'opening' ? 'Opening file…' : state === 'placing' ? puttingBack : progress[state];
    if (line.dataset.state !== state) line.textContent = text;
    line.dataset.state = state;
    meter.setAttribute('aria-label',text);
    meter.dataset.stage = state;
    Array.from(meter.children).forEach((segment,index) => {
      segment.className = index < i ? 'past' : index === i ? 'current' : '';
    });
    action.hidden = true;
  }
  function finish(heading, detail) {
    stop();
    misses = 0;
    title.textContent = heading;
    dialog.setAttribute('aria-label',heading);
    line.textContent = detail;
    meter.hidden = clock.hidden = true;
    controls();
  }
  function schedule(delay = 8000) {
    clearTimeout(timer);
    if (!done && !signal.aborted && !document.hidden) timer = setTimeout(read,delay);
  }
  function requestOriginal(detail) {
    awaitingFile = true;
    delete line.dataset.state;
    line.textContent = detail;
    meter.hidden = clock.hidden = true;
    action.hidden = false;
    action.textContent = 'Choose video';
    action.onclick = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'video/*';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file || signal.aborted) return;
        action.disabled = true;
        line.textContent = 'Checking the repair…';
        const hash = await sourceFingerprint(person,file,signal).catch(() => null);
        if (signal.aborted) return;
        action.disabled = false;
        if (!hash || hash !== media.segment.hash) {
          line.textContent = 'That video does not match. Choose the original file.';
          return;
        }
        media.original = file;
        media.name = file.name;
        awaitingFile = false;
        meter.hidden = clock.hidden = false;
        read();
      };
      input.click();
    };
  }
  async function read() {
    if (busy || done || awaitingFile || signal.aborted || document.hidden) return;
    clearTimeout(timer);
    busy = true;
    action.hidden = true;
    if (misses) line.textContent = 'Checking the repair…';
    try {
      const job = await api('GET',path,undefined,{signal});
      if (signal.aborted) return;
      if (Object.hasOwn(progress,job.state)) {
        misses = 0;
        stage(job.state);
        schedule();
      } else if (job.state === 'ready') {
        if (media.segment && !media.original) return requestOriginal(originalNeeded);
        stage('opening');
        await preview(path,job,media,result,signal,saveCopy => {
          ready = true;
          action.onclick = saveCopy;
          action.textContent = 'Download';
          card.querySelector('header span').textContent = label;
          finish('Your repair is ready','Download your copy within one day.');
        },fraction => {
          stage('placing');
          card.querySelector('header span').textContent = Math.min(99,Math.floor(100*fraction)) + '%';
        });
      } else if (job.state === 'failed' || job.state === 'uncertain') {
        finish('Did not finish', job.state === 'uncertain' ?
          'The affected frames were unclear. Adjust the box or time and try again.' : fallback);
      } else throw new Error(fallback);
    } catch (err) {
      if (signal.aborted) return;
      if (err.status === 410) return finish('Did not finish','This link has expired');
      if (err.code === 'repair_unchanged') {
        card.querySelector('header span').textContent = label;
        savePending(person,id);
        return finish('Did not finish',unchanged);
      }
      if (err.code === 'repair_assembly') return requestOriginal(savedResult);
      if (err.code === 'repair_result') return finish('Did not finish','This file did not load.');
      // An interrupted status read is not a failed upload. Only retry GETs,
      // with a bounded backoff, never send the original request again.
      delete line.dataset.state;
      line.textContent = delayed;
      action.textContent = 'Check again';
      action.onclick = read;
      action.hidden = false;
      misses++;
      if (!err.status || err.status >= 500 || [404,408,429].includes(err.status)) {
        schedule(Math.min(60000,8000 * 2 ** Math.min(misses-1,3)));
      }
    } finally { busy = false; }
  }
  function visibility() {
    if (document.hidden) clearTimeout(timer);
    else read();
  }
  document.addEventListener('visibilitychange',visibility,{signal});
  window.addEventListener('online',read,{signal});
  stage(initial?.state || 'queued');
  display(small);
  if (initial) schedule();
  else read();
}

export async function submitRepair(request, { file, fileHash, key, signal, checked, preferredNote, person }) {
  let access = await api('GET', endpoint, undefined, { signal });
  if (signal.aborted) return;
  if (access.enabled !== true) throw new ApiError(404, 'repair_unavailable', disconnected);
  const audioFile = request.kind === 'audio';
  const speechHint = 'Mark one spoken word with surrounding speech and enter its correct spelling.';
  const notes = request.annotations.filter(n => n.type === 'picture' || n.type === 'audio');
  const paused = 'Audio repairs are paused. You can still save audio notes.';
  if (!access.audio && notes.length && notes.every(n => n.type === 'audio')) {
    throw new ApiError(409, 'speech_paused', paused);
  }
  if (!notes.length || (!audioFile && request.kind !== 'video') || !file || !file.size ||
      (audioFile && file.size > maxRepairBytes)) {
    throw new ApiError(422, 'repair_media', audioFile ? 'Choose an audio file up to 40 MB and 5 minutes long.' : unsupported);
  }
  const sourceKey = key || crypto.randomUUID();
  const keys = await Promise.all(notes.map(n => sha256(new TextEncoder().encode(JSON.stringify(
    n.type === 'picture' ? [sourceKey,n.id,n.note,n.timeSeconds,n.box] :
      [sourceKey,n.id,n.note,n.startSeconds,n.endSeconds,n.phoneticSpelling]
  )))));
  if (signal.aborted) return;
  const dialog = document.createElement('dialog');
  // Keep a single modal outside the tab that gets hidden after acceptance.
  // The same element stays in the browser's top layer from upload to playback.
  dialog.className = 're-submit re-review';
  dialog.setAttribute('aria-labelledby', 're-confirm-title');
  dialog.innerHTML = [
    '<header><h2 id="re-confirm-title">Submit Repair</h2><span></span></header>',
    '<label><span class="re-type"></span><select translate="no"></select></label>',
    '<p class="re-subject" translate="no"></p>',
    '<label class="re-word" hidden>Word<input required autocomplete="off" translate="no" maxlength="64" dir="ltr"></label>',
    '<p class="re-spelling" hidden>Phonetic spelling<bdi translate="no"></bdi></p>',
    '<p class="re-explain">Your video and this note go to our private repair service. Your copy and the result are kept private for up to one day.</p>',
    '<div class="re-result"></div><p role="status" aria-live="polite"></p>',
    '<footer><button type="button" class="pill-btn ghost">Close</button>',
    '<button type="button" class="pill-btn primary">Submit Repair</button></footer>',
  ].join('');
  const find = s => dialog.querySelector(s);
  const select = find('select'), primary = find('.primary'), close = find('.ghost');
  const info = find('.re-explain'), status = find('[role="status"]'), result = find('.re-result');
  const title = find('h2'), badge = find('header span'), word = find('input');
  const words = notes.map(n => suggestedWord(n.note));
  word.oninput = () => { words[select.selectedIndex] = word.value; };
  let pcm;
  notes.forEach((n, i) => {
    const seconds = n.timeSeconds ?? n.startSeconds;
    const at = Math.floor(seconds);
    select.add(new Option((n.type === 'audio' ? 'A' : 'V') + n.number + '  ·  ' + Math.floor(at / 60) + ':' +
      String(at % 60).padStart(2, '0') + '.' + String(Math.floor(seconds * 100) % 100).padStart(2, '0'), String(i)));
  });
  const storageKey = i => 'rendr.repair.v1:' + keys[i];
  const last = notes.map((n, i) => n.type === 'audio' && !access.audio ? -1 : saved(storageKey(i))?.at || 0);
  const preferred = notes.findIndex(n => n.id === preferredNote);
  select.selectedIndex = preferred >= 0 ? preferred : last.indexOf(Math.max(...last));
  const stopped = new AbortController();
  let timer, bar, viewing, resume, sequence = 0;
  const dismiss = () => dialog.close();
  function clear() {
    clearTimeout(timer);
    timer = null;
    bar?.stop();
    bar = null;
    viewing?.abort();
    result.replaceChildren();
  }
  function showAction(text, action) {
    primary.textContent = text;
    primary.onclick = action;
    primary.hidden = false;
    primary.disabled = false;
  }
  function wait(text, ms, startedAt) {
    status.textContent = text;
    primary.hidden = true;
    if (!bar) {
      // The same dots as every loading screen in Rendr (theme.css .ved-dots), so it is clear the fix is being made.
      const dots = document.createElement('div');
      dots.className = 'ved-dots re-dots';
      dots.setAttribute('aria-hidden', 'true');
      dots.innerHTML = '<i></i><i></i><i></i><i></i><i></i>';
      result.append(dots);
      bar = waitBar({ ms, startedAt, label: text });
      result.append(bar.el);
    }
    bar.el.setAttribute('aria-label', text);
  }

  async function show({ send = false, refresh = false, fresh = false, retry = null, price = 0, message = '' } = {}) {
    const seq = ++sequence;
    const current = () => seq === sequence && dialog.open;
    clear();
    resume?.();
    resume = null;
    close.textContent = 'Close';
    const index = select.selectedIndex;
    const note = notes[index], slot = storageKey(index), speech = note.type === 'audio';
    const media = {audioFile, name:file.name, seconds:note.timeSeconds ?? note.startSeconds, original:file};
    let attempt = fresh || retry ? null : saved(slot);
    media.segment = attempt?.segment;
    const options = { signal: stopped.signal };
    info.textContent = speech ? 'Your video and this note go to our private repair service. Your copy and the result are kept private for up to one day.' :
      'Only a short, silent section around your mark and this note go to the repair service. Your original file stays on this device.';
    const kind = speech ? '' : editKind(note.note);
    if (kind) {
      info.textContent = motionInfo;
      const scope = document.createElement('span');
      scope.textContent = kind==='insert' ? insertScope : kind==='scene' ? sceneScope : kind==='move' ? moveScope : followScope;
      info.append(' ',scope);
    }
    title.textContent = 'Submit Repair';
    find('.re-type').textContent = speech ? 'Audio note' : 'Picture note';
    find('.re-subject').textContent = note.note;
    word.value = words[index];
    function fields(visible) {
      info.hidden = !visible;
      find('.re-word').hidden = !visible || !speech;
      find('.re-spelling').hidden = !visible || !speech || !note.phoneticSpelling;
      find('bdi').textContent = note.phoneticSpelling || '';
    }
    primary.hidden = badge.hidden = true;
    select.disabled = false;
    fields(!send && !attempt);
    status.textContent = message;
    try {
      if (refresh) {
        wait('Checking the repair…', 4500);
        const quote = await api('GET', endpoint, undefined, options);
        if (!current()) return;
        clear();
        status.textContent = message;
        access = quote;
      }
      if (!send && !attempt) {
        if (speech && !access.audio) {
          fields(false);
          status.textContent = paused;
          return;
        }
        if (!access.ready || !(Number.isFinite(access.rd) && access.rd >= 0)) {
          status.textContent = 'Try again in a minute';
          showAction('Retry', () => show({ refresh:true, fresh, retry }));
          return;
        }
        const rd = access.rd;
        badge.hidden = false;
        badge.textContent = rd ? rdText(rd) : access.included ?
          `${access.left} of ${access.included} free repairs left this month` : 'Free repair';
        showAction(rd ? 'Confirm' : 'Submit Repair', () => {
          if (speech && (!/^[A-Za-z][A-Za-z'-]{0,63}$/.test(word.value.trim()) ||
              note.startSeconds < .7 || note.endSeconds - note.startSeconds < .399999 ||
              note.endSeconds - note.startSeconds > 4 || note.endSeconds + .73 > request.source.durationSeconds)) {
            status.textContent = speechHint;
            word.focus();
            return;
          }
          show({ send:true, fresh, retry, price:rd });
        });
        if (rd) {
          const amount = document.createElement('bdi');
          amount.translate = false;
          amount.textContent = rdText(rd);
          primary.append(' ', amount);
        }
        return;
      }
      let job;
      if (send) {
        select.disabled = true;
        wait('Preparing clip…', 6000);
        if (audioFile && !pcm) {
          try {
            if (request.source.durationSeconds > 300) throw new RangeError();
            pcm = pcmFile(await new OfflineAudioContext(2,1,32000).decodeAudioData(await file.arrayBuffer()));
          } catch { throw new ApiError(422,'repair_speech','Choose an audio file up to 40 MB and 5 minutes long.'); }
          if (!current()) return;
        }
        // Do not fall back to sending the original if local preparation fails.
        let upload = pcm || file, dimensions = request.source;
        let item = speech ? { ...note, word:words[index].trim() } : note;
        if (!speech) {
          try {
            const fixed = !!kind;
            const [{extractSegment},{checkRestoration}] = await Promise.all([
              import('./shared/repair-segment.js'),import('./shared/repair-restore.js'),
            ]);
            await checkRestoration(file,stopped.signal);
            const clip = await extractSegment(file,note,stopped.signal,fixed);
            if (!current()) return;
            const {width,height,start,frames,mark,rifeRate,shotStart} = clip;
            upload = clip.file;
            dimensions = {width,height,rifeRate,motion:clip.motion};
            item = {...note,timeSeconds:clip.proxyMark ?? mark,box:trackingBox(note.box,width,height)};
            const hash = fileHash || await sourceFingerprint(person,file,stopped.signal);
            media.segment = {width,height,start,frames,mark,fixed,box:note.box,hash,rifeRate,shotStart,shot:clip.shot,placement:clip.placement};
          } catch (e) {
            if (e?.code==='repair_tracking') throw new ApiError(422,'repair_prepare',lostTrack);
            if (e?.code==='repair_duration') throw new ApiError(422,'repair_prepare',longShot);
            throw new ApiError(422,'repair_prepare',prepareFailed);
          }
          if (!current()) return;
          clear();
          wait('Uploading the selected section…', 8000);
        }
        attempt = retry || { id: crypto.randomUUID(), at: Date.now() };
        if (media.segment) attempt.segment = media.segment;
        remember(slot,attempt);
        const packet = repairPacket(upload,dimensions,item,attempt.at,price);
        job = await api('POST',endpoint + '/' + attempt.id,packet,{...options,contentType:packet.type});
        if (!current()) return;
        if (Object.hasOwn(progress,job.state)) {
          accepted(slot,attempt);
          const label = select.options[index].text;
          clear();
          trackRepair(attempt,job,media,label,person,false,dialog);
          complete(true);
          return;
        }
        clear();
        select.disabled = false;
      }
      const path = endpoint + '/' + attempt.id;
      if (!job) wait('Checking the repair…', 4500);
      async function check() {
        job ||= await api('GET', path, undefined, options);
        if (!current()) return;
        accepted(slot,attempt);
        if (bar && !timer) clear();
        const label = progress[job.state];
        // A reopened note takes over status checks. Keep the session record
        // and return the job to the compact view on Hide or a note change.
        receipts.get(attempt.id)?.();
        if (label) {
          const active = job;
          if (!resume) savePending(person,attempt.id,{at:attempt.at,small:false,audioFile,segment:media.segment});
          resume = () => trackRepair(attempt,active,media,select.options[index].text,person,true);
          close.textContent = 'Hide';
          wait(label, 290000, attempt.at);
          job = null;
          timer = setTimeout(() => check().catch(failed), 8000);
          return;
        }
        if (resume) savePending(person,attempt.id);
        resume = null;
        close.textContent = 'Close';
        clear();
        if (job.state === 'failed' || job.state === 'uncertain') {
          status.textContent = job.state === 'uncertain' ? (speech ? speechHint :
            'The affected frames were unclear. Adjust the box or time and try again.') : fallback;
          showAction('Try again', () => show({fresh:true,refresh:true}));
          return;
        }
        if (job.state !== 'ready') throw new Error(fallback);
        title.textContent = audioFile ? 'Review audio' : 'Review video';
        wait('Opening file…', 5000);
        viewing = new AbortController();
        await preview(path,job,media,result,viewing.signal,save => {
          bar.stop();
          status.textContent = 'Download your copy within one day.';
          showAction('Download',save);
        },() => { status.textContent = puttingBack; });
      }
      await check();
    } catch (err) { failed(err); }

    function failed(err) {
      if (!current()) return;
      clear();
      select.disabled = false;
      status.textContent = err.status === 404 ? 'Try again in a moment.' : err.message || fallback;
      if (err.code === 'repair_prepare') {
        title.textContent = 'The edit could not be started';
        status.textContent = err.message || prepareFailed;
        return;
      }
      if (err.code === 'repair_unchanged') {
        title.textContent = 'Did not finish';
        status.textContent = unchanged;
        showAction('Try again', () => show({fresh:true,refresh:true}));
        return;
      }
      if (err.code === 'repair_assembly') {
        status.textContent = savedResult;
        showAction('Try again', () => show());
        return;
      }
      if (attempt?.accepted && err.status !== 410) {
        status.textContent = delayed;
        showAction('Check again', () => show());
        return;
      }
      if (err.code === 'repair_media') {
        badge.hidden = true;
        title.textContent = 'The edit could not be started';
        status.textContent = unsupported;
        return;
      }
      if (err.code === 'repair_price_changed') {
        // Never resubmit a free click at a new price.
        show({ fresh:true, refresh:true, message:err.message });
      } else if (err.status === 404 && err.code === 'repair_not_found' && !speech && !send &&
          attempt && !attempt.segment && !attempt.accepted) {
        // Earlier versions remembered rejected uploads. Reopen confirmation
        // without sending anything and keep the id if the POST could be in flight.
        show(Date.now() - attempt.at < 3600000 ? {retry:attempt,refresh:true} : {fresh:true,refresh:true});
      } else if (err.status === 404 && attempt && Date.now() - attempt.at < (speech ? 120000 : 3600000)) {
        // The first POST may still be in flight. A second click must use the
        // same attempt, even if the user closed and reopened the dialog.
        showAction('Try again', () => show({retry:attempt, refresh:true}));
      } else if ([402,403,404,409,410,422].includes(err.status)) {
        showAction('Try again', () => show({fresh:true, refresh:true}));
      } else {
        // An interrupted upload may already have a job. Look it up first.
        showAction('Retry', () => show({refresh:true, fresh:!attempt, retry:attempt ? null : retry}));
      }
    }
  }
  document.body.append(dialog);
  select.onchange = () => show({refresh:true});
  close.onclick = dismiss;
  dialog.onkeydown = e => e.stopPropagation();
  signal.addEventListener('abort', dismiss, { once: true });
  let resolve;
  const closed = new Promise(done => { resolve = done; });
  const onClose = () => complete(false);
  function complete(sent) {
    dialog.removeEventListener('close',onClose);
    stopped.abort();
    signal.removeEventListener('abort', dismiss);
    if (!sent) {
      clear();
      dialog.remove();
      resume?.();
    }
    resolve({sent});
  }
  dialog.addEventListener('close',onClose);
  dialog.showModal();
  checked?.();
  await show();
  return closed;
}
