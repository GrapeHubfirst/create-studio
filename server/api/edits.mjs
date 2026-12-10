// Video Editing: /api/edits..., /api/edit-assets/..., /api/edit-requests/..., /api/edit-outputs/...
// Shapes recorded from live (clone-probe run). Renders go through server/render/render.mjs (ffmpeg + libass) after
// live's own checkSpec (site/shared/edit-spec.js); transcripts through server/render/stt.mjs (faster-whisper).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { createStt, transcriptLines } from '../render/stt.mjs';
import { createRenderer } from '../render/render.mjs';
import { fail } from '../http-router.mjs';
import { EXT } from '../store.mjs';
import { partUploads, pdfText } from './brands.mjs';

const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/;
const NAME_RULE = 'Names are 1 to 24 letters, numbers, spaces, - or _, starting with a letter or number';
const KEEP_DAYS = 30;

export function probeDuration(file) {
  return new Promise((resolve) => execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { timeout: 20000 }, (e, out) => resolve(e ? null : Math.round(Number(out) * 100) / 100 || null)));
}

export async function editsApi(r, S, areas, { SITE } = {}) {
  const d = () => S.db;
  const spec = await import(pathToFileURL(path.join(SITE, 'shared', 'edit-spec.js')).href);
  const QE = await import(pathToFileURL(path.join(SITE, 'shared', 'quick-edit.js')).href);
  const stt = createStt({ tmpDir: path.join(S.FILES, 'tmp') });
  const renderer = createRenderer({ S, stt });
  const find = (id) => d().edits.find((e) => e.id === id && !e.deleted_at) || fail(404, 'not_found', 'That project was not found');
  const assetsOf = (e) => d().edit_assets.filter((a) => a.edit_id === e.id && !a.removed_at);
  // A new version (fix_ad_captions, adjust_ad) takes its ad's place; the older ones stay stored behind it.
  const outputsOf = (e) => d().edit_outputs.filter((o) => o.edit_id === e.id && !o.hidden_at && !o.superseded_by);
  const openReq = (e) => d().edit_requests.find((q) => q.edit_id === e.id && q.status === 'open') || null;
  const lastReq = (e) => d().edit_requests.filter((q) => q.edit_id === e.id && q.status !== 'open').sort((a, b) => (b.closed_at || '').localeCompare(a.closed_at || ''))[0] || null;
  const touch = (e) => { e.last_at = S.now(); S.save(); };
  const expired = (a) => Date.now() - Date.parse(a.created_at) > KEEP_DAYS * 86400000;

  const assetOut = (a) => ({
    id: a.id, name: a.name, kind: a.kind, source: a.source, mime: a.mime, bytes: a.bytes, filename: a.filename, duration_s: a.duration_s ?? null,
    expired: expired(a), transcribed: Boolean(a.transcript), has_text: Boolean(a.text), text_failed: Boolean(a.text_failed),
    preview_url: expired(a) ? null : a.url, created_at: a.created_at,
  });
  const openReeditOf = (o) => d().edit_requests.find((q) => q.output_id === o.id && q.kind === 'reedit' && q.status === 'open') || null;
  const outputOut = (o) => {
    const ok = o.state === 'success';
    const q = openReeditOf(o);
    return { id: o.id, name: o.name, version: o.version, state: o.state, preview_url: ok ? o.url : null, poster_url: ok ? o.poster_url : null,
      download_url: ok ? `${o.url}?d=1&n=${encodeURIComponent(`${o.name}${o.version > 1 ? ` v${o.version}` : ''}.mp4`)}` : null,
      duration_s: o.duration_s ?? null, notes: Array.isArray(o.notes) ? (o.notes.length ? o.notes.join(String.fromCharCode(10)) : null) : (o.notes ?? null), fail_msg: o.fail_msg ?? null, created_at: o.created_at, reedit: q ? { id: q.id, note: q.note } : null };
  };
  const reqOut = (q) => q && { id: q.id, note: q.note, looks: q.looks, created_at: q.created_at, ...(q.kind === 'reedit' ? { kind: 'reedit', output_id: q.output_id } : {}) };
  const lastOut = (q) => q && { id: q.id, kind: q.kind, status: q.status, note: q.note, reason: q.reason ?? null, closed_at: q.closed_at };
  const planOf = (e) => { if (!e.plan_id) return null; const p = d().plans.find((x) => x.id === e.plan_id); return p ? { id: p.id, name: p.name, ad_type: p.ad_type } : null; };
  const view = (e) => ({ edit: { id: e.id, name: e.name, plan: planOf(e) }, assets: assetsOf(e).map(assetOut), request: reqOut(openReq(e)), last_request: lastOut(lastReq(e)), outputs: outputsOf(e).map(outputOut) });
  const row = (e) => {
    const outs = outputsOf(e);
    const cover = outs.find((o) => o.state === 'success') || null;
    return { id: e.id, name: e.name, created_at: e.created_at, last_at: e.last_at, bin_count: assetsOf(e).length, ad_count: outs.filter((o) => o.state === 'success').length, rendering_count: outs.filter((o) => ['queued', 'rendering'].includes(o.state)).length, waiting_count: openReq(e) ? 1 : 0, cover_url: cover?.poster_url || null };
  };

  function create(name, planId = null) {
    const n = String(name ?? '').trim();
    if (!n || n.length > 80) fail(400, 'bad_name', 'The project name must be 1 to 80 characters');
    if (d().edits.some((e) => !e.deleted_at && e.name.toLowerCase() === n.toLowerCase())) fail(409, 'exists', 'You already have a project with that name');
    const t = S.now();
    const e = { id: S.uuid(), name: n, plan_id: planId, created_at: t, last_at: t, deleted_at: null };
    d().edits.push(e); S.save();
    return e;
  }
  // A bin name from a file name: its stem made to fit the rule, then " 2", " 3" when taken.
  function binName(e, filename) {
    let base = String(filename || 'file').replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9 _-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24) || 'file';
    if (!/^[A-Za-z0-9]/.test(base)) base = ('f' + base).slice(0, 24);
    const taken = new Set(assetsOf(e).map((a) => a.name.toLowerCase()));
    let n = base; let i = 2;
    while (taken.has(n.toLowerCase())) n = `${base.slice(0, 24 - String(i).length - 1)} ${i++}`;
    return n;
  }
  const kindOf = (mime, filename) => (mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : mime.startsWith('image/') ? 'image' : /\.(pdf|txt|md)$/i.test(filename) || ['application/pdf', 'text/plain', 'text/markdown'].includes(mime) ? 'script' : null);

  function addAsset(e, { buf, mime, filename, source = 'upload', task_id = null, url = null }) {
    const kind = kindOf(mime, filename) || fail(400, 'bad_type', 'Add a video, audio, image or script file');
    const id = S.uuid();
    const a = {
      id, edit_id: e.id, name: binName(e, filename), kind, source, mime, bytes: buf ? buf.length : null, filename, task_id,
      url: url || S.putFile('edits', id, EXT[mime] || filename.split('.').pop(), buf), duration_s: null, created_at: S.now(), removed_at: null,
      text: kind === 'script' ? (/\.pdf$/i.test(filename) || mime === 'application/pdf' ? pdfText(buf) : buf.toString('utf8')) : null,
    };
    if (kind === 'script' && !a.text) a.text_failed = true;
    d().edit_assets.push(a); touch(e);
    if (kind === 'video' || kind === 'audio') {
      const p = S.filePath(a.url);
      if (p) probeDuration(p).then((s) => { a.duration_s = s; S.save(); });
      queueTranscript(a);
    }
    return a;
  }

  r.get('/api/edits', (ctx) => ctx.json(200, { items: d().edits.filter((e) => !e.deleted_at).sort((a, b) => b.last_at.localeCompare(a.last_at)).map(row) }));
  r.post('/api/edits', async (ctx) => {
    const { name, plan_id } = await ctx.body();
    const e = create(name, plan_id || null);
    ctx.json(201, { id: e.id, name: e.name });
  });
  r.get('/api/edits/:id', (ctx) => ctx.json(200, view(find(ctx.params.id))));
  r.post('/api/edits/:id/rename', async (ctx) => {
    const e = find(ctx.params.id);
    const n = String((await ctx.body()).name ?? '').trim();
    if (!n || n.length > 80) fail(422, 'invalid', 'The project name must be 1 to 80 characters');
    e.name = n; touch(e);
    ctx.json(200, { id: e.id, name: e.name });
  });
  r.post('/api/edits/:id/delete', (ctx) => { const e = find(ctx.params.id); e.deleted_at = S.now(); S.save(); ctx.json(200, { id: e.id, status: 'deleted' }); });
  r.post('/api/edits/:id/restore', (ctx) => {
    const e = d().edits.find((x) => x.id === ctx.params.id) || fail(404, 'not_found', 'That project was not found');
    e.deleted_at = null; S.save();
    ctx.json(200, { id: e.id, status: 'active' });
  });

  r.post('/api/edits/:id/assets', async (ctx) => {
    const e = find(ctx.params.id);
    const a = addAsset(e, { buf: await ctx.raw(), mime: String(ctx.req.headers['content-type'] || '').split(';')[0], filename: decodeURIComponent(ctx.req.headers['x-file-name'] || 'file') });
    ctx.json(201, { asset: assetOut(a) });
  });
  partUploads(r, S, '/api/edits/:id', (ctx) => find(ctx.params.id), (ctx, e, up, buf) => ({ asset: assetOut(addAsset(e, { buf, mime: up.type, filename: up.name })) }));

  // Finished Create Studio clips into the bin (Open in editor, Add from Library, add_clips_to_bin).
  function addClips(e, ids) {
    let added = 0;
    for (const id of ids || []) {
      const t = d().tasks.find((x) => x.id === id);
      if (!t || t.state !== 'success' || !t.url) continue;
      if (Date.now() - Date.parse(t.created_at) > KEEP_DAYS * 86400000 && !t.kept) continue;
      if (assetsOf(e).some((a) => a.task_id === t.id)) continue;
      const tl = areas.dashboard.tile(t);
      const fname = `${t.label ? (t.redo_n ? `${t.label} r${t.redo_n}` : t.label) : t.kind}.${t.url.split('.').pop()}`;
      const p = S.filePath(t.url);
      const a = addAsset(e, { buf: null, mime: tl.content_type || t.content_type || (t.kind === 'video' ? 'video/mp4' : t.kind === 'audio' ? 'audio/mpeg' : 'image/png'), filename: fname, source: 'clip', task_id: t.id, url: t.url });
      if (p) a.bytes = fs.statSync(p).size;
      added += 1;
    }
    S.save();
    return added;
  }
  r.post('/api/edits/:id/clips', async (ctx) => {
    const e = find(ctx.params.id);
    const { task_ids } = await ctx.body();
    ctx.json(200, { added: addClips(e, task_ids) });
  });

  r.post('/api/edit-assets/:id/rename', async (ctx) => {
    const a = d().edit_assets.find((x) => x.id === ctx.params.id && !x.removed_at) || fail(404, 'not_found', 'That file was not found');
    const n = String((await ctx.body()).name ?? '').trim();
    if (!ASSET_NAME.test(n)) fail(422, 'invalid', NAME_RULE);
    const e = find(a.edit_id);
    if (assetsOf(e).some((x) => x.id !== a.id && x.name.toLowerCase() === n.toLowerCase())) fail(422, 'invalid', 'Another file in this bin has that name');
    a.name = n; touch(e);
    ctx.json(200, { asset: assetOut(a) });
  });
  r.post('/api/edit-assets/:id/remove', (ctx) => {
    const a = d().edit_assets.find((x) => x.id === ctx.params.id && !x.removed_at) || fail(404, 'not_found', 'That file was not found');
    a.removed_at = S.now(); S.save();
    ctx.json(200, { id: a.id, status: 'removed' });
  });

  // Make ads and Re-edit leave a request for the AI agent (MCP show_edit_request / render_ads / dismiss_edit_request).
  function openMake(e, note = '', looks = null) {
    if (openReq(e)) fail(409, 'busy', 'This project already has a request waiting for your AI agent');
    if (!assetsOf(e).some((a) => a.kind === 'video' && !expired(a))) fail(422, 'no_video', 'Add at least one video clip to the bin first');
    const q = { id: S.uuid(), edit_id: e.id, kind: 'make', note: String(note || '').slice(0, 4000), looks: looks && typeof looks === 'object' ? looks : null, output_id: null, status: 'open', created_at: S.now(), closed_at: null };
    d().edit_requests.push(q); touch(e);
    return q;
  }
  function openReedit(o, note) {
    const e = find(o.edit_id);
    if (openReq(e)) fail(409, 'busy', 'This project already has a request waiting for your AI agent');
    if (!String(note || '').trim()) fail(422, 'empty', 'Say what to change');
    const q = { id: S.uuid(), edit_id: e.id, kind: 'reedit', note: String(note).slice(0, 4000), looks: null, output_id: o.id, status: 'open', created_at: S.now(), closed_at: null };
    d().edit_requests.push(q); touch(e);
    return q;
  }
  r.post('/api/edits/:id/requests', async (ctx) => {
    const e = find(ctx.params.id);
    const { note, looks } = await ctx.body();
    const q = openMake(e, note, looks);
    ctx.json(200, { request: { id: q.id, note: q.note, looks: q.looks, status: q.status, created_at: q.created_at } });
  });
  r.post('/api/edit-requests/:id/dismiss', async (ctx) => {
    const q = d().edit_requests.find((x) => x.id === ctx.params.id) || fail(404, 'not_found', 'That request was not found');
    if (q.status !== 'open') fail(409, 'closed', 'That request is already closed');
    const { reason } = await ctx.body();
    closeReq(q, 'dismissed', String(reason || 'Cancelled').slice(0, 400));
    ctx.json(200, { id: q.id, status: 'dismissed' });
  });
  function closeReq(q, status, reason = null) { q.status = status; q.reason = reason; q.closed_at = S.now(); S.save(); }

  const findOutput = (id) => d().edit_outputs.find((o) => o.id === id && !o.hidden_at) || fail(404, 'not_found', 'That ad was not found');
  r.post('/api/edit-outputs/:id/hide', (ctx) => { const o = findOutput(ctx.params.id); o.hidden_at = S.now(); S.save(); ctx.json(200, { id: o.id, status: 'hidden' }); });
  r.post('/api/edit-outputs/:id/reedit', async (ctx) => {
    const q = openReedit(findOutput(ctx.params.id), (await ctx.body()).note);
    ctx.json(200, { request: { id: q.id, note: q.note, status: q.status, created_at: q.created_at } });
  });

  // ---- transcripts: every video and audio file in a bin is transcribed once, in the background (as live does) ----
  const transcribing = new Set();
  function queueTranscript(a) {
    if (a.transcript || a.transcript_failed || transcribing.has(a.id) || !['video', 'audio'].includes(a.kind)) return;
    const file = S.filePath(a.url); if (!file) return;
    transcribing.add(a.id);
    stt.transcribe(file).then((res) => { if (res.ok) a.transcript = { words: res.words, duration: res.duration }; else a.transcript_failed = res.error; S.save(); })
      .finally(() => transcribing.delete(a.id));
  }
  for (const a of d().edit_assets) if (!a.removed_at && !expired(a)) queueTranscript(a);
  function transcripts(e) {
    const ready = []; const pending = []; const unavailable = [];
    for (const a of assetsOf(e).filter((x) => ['video', 'audio'].includes(x.kind))) {
      if (expired(a)) unavailable.push(a.name);
      else if (a.transcript) ready.push({ name: a.name, transcript: transcriptLines(a.transcript.words) || '' });
      else if (a.transcript_failed) unavailable.push(a.name);
      else { pending.push(a.name); queueTranscript(a); }
    }
    return { ready, pending, unavailable, note: pending.length ? 'Transcribing the pending clips takes about a minute. Call get_transcripts again shortly.' : 'Every clip is transcribed.' };
  }
  async function planTranscript(p) {
    const ra = p.reference_ad || fail(404, 'not_found', 'That plan has no reference ad');
    if (ra.kind !== 'video') fail(422, 'not_video', "The plan's reference ad is an image, so there is nothing to hear");
    if (!ra.transcript && !ra.transcribing) {
      ra.transcribing = true; S.save();
      stt.transcribe(S.filePath(ra.url)).then((res) => { ra.transcript = res.ok ? { words: res.words, duration: res.duration } : null; ra.transcribing = false; S.save(); });
    }
    return ra.transcript ? { ready: [{ name: ra.name, transcript: transcriptLines(ra.transcript.words) || '' }], pending: [], unavailable: [], note: 'Every clip is transcribed.' }
      : { ready: [], pending: [ra.name], unavailable: [], note: 'Transcribing the reference ad takes about a minute. Call get_transcripts again shortly.' };
  }

  // ---- renders: one at a time, in order; unfinished ones start again after a restart ----
  const queue = []; let busy = false;
  const enqueue = (job) => { queue.push(job); pump(); };
  async function pump() {
    if (busy) return;
    const job = queue.shift(); if (!job) return;
    busy = true;
    try { await job(); } catch (e) { console.error('[render]', e); } finally { busy = false; pump(); }
  }
  // Render work folders keep only what a later adjust (quick editor) reads: the picture (video.mp4) and the sound
  // stems. The finished ad, poster, strip and stems are already copied to files/adout/; the pieces, cards, subtitles
  // and other scraps go (about 15 MB an ad). A failed render's folder goes whole.
  const RENDER_DIR = path.join(S.FILES, 'render');
  function tidy(o) {
    try {
      const dir = path.join(RENDER_DIR, o.id);
      if (!fs.existsSync(dir)) return;
      if (o.state !== 'success' || !o.work) { fs.rmSync(dir, { recursive: true, force: true }); return; }
      const keep = new Set([o.work.video, ...Object.values(o.work.stems || {})].filter(Boolean).map((f) => path.resolve(f)));
      for (const f of fs.readdirSync(dir)) { const full = path.resolve(dir, f); if (!keep.has(full)) fs.rmSync(full, { recursive: true, force: true }); }
    } catch (err) { console.error('[tidy]', err.message); }
  }
  // Finished files are copied out of the work folder to files/adout/, served at /dl/adout/<name>.
  const place = (src, name) => { const dir = path.join(S.FILES, 'adout'); fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(src, path.join(dir, name)); return `/dl/adout/${name}`; };
  function finishOutput(o, res, layers) {
    o.url = place(res.file, `${o.id}.mp4`);
    const wd = path.dirname(res.file);
    o.poster_url = place(path.join(wd, 'poster.jpg'), `${o.id}-poster.jpg`);
    o.strip_url = place(path.join(wd, 'strip.jpg'), `${o.id}-strip.jpg`);
    o.stems = Object.fromEntries(Object.entries(res.stems).map(([k, f]) => [k, place(f, `${o.id}-${k}.wav`)]));
    fs.writeFileSync(path.join(S.FILES, 'adout', `${o.id}-timeline.json`), JSON.stringify(layers));
    o.timeline_url = `/dl/adout/${o.id}-timeline.json`;
    o.work = { video: res.video, stems: res.stems, duration: res.duration };
    o.duration_s = Math.round(res.duration * 100) / 100;
    o.state = 'success'; o.finished_at = S.now();
    if (o.replaces) { const prev = d().edit_outputs.find((x) => x.id === o.replaces); if (prev) prev.superseded_by = o.id; }
    const e = d().edits.find((x) => x.id === o.edit_id); if (e) e.last_at = S.now();
    S.save();
    tidy(o);
  }
  function runRender(o) {
    return async () => {
      const e = d().edits.find((x) => x.id === o.edit_id);
      o.state = 'rendering'; S.save();
      try {
        const res = await renderer.render({ id: o.id, ad: o.spec.ad, shared: o.spec.shared, bin: assetsOf(e) });
        o.notes = res.notes;
        finishOutput(o, res, res.layers);
      } catch (err) { o.state = 'failed'; o.fail_msg = String(err.message || err).slice(0, 500); o.finished_at = S.now(); S.save(); tidy(o); }
    };
  }
  function runAdjust(o, prev, ops) {
    return async () => {
      o.state = 'rendering'; S.save();
      try {
        const res = await renderer.adjust({ id: o.id, prev: prev.work, ops });
        // the layers follow the cuts: every time moves to where it lands on the shorter ad; what falls inside a cut goes
        const prevLayers = JSON.parse(fs.readFileSync(path.join(S.FILES, 'adout', `${prev.id}-timeline.json`), 'utf8'));
        const cuts = ops.filter((x) => x.type === 'cut');
        const move = (list) => (list || []).map((it) => ({ ...it, s: QE.afterCuts(it.s, cuts), e: QE.afterCuts(it.e, cuts) })).filter((it) => it.e - it.s > 0.04);
        const layers = { ...prevLayers, ...res.meta, duration_s: res.duration, clips: move(prevLayers.clips), sounds: move(prevLayers.sounds), captions: move(prevLayers.captions), texts: move(prevLayers.texts), overlays: move(prevLayers.overlays), music: move(prevLayers.music) };
        o.notes = prev.notes || [];
        finishOutput(o, res, layers);
      } catch (err) { o.state = 'failed'; o.fail_msg = String(err.message || err).slice(0, 500); o.finished_at = S.now(); S.save(); tidy(o); }
    };
  }
  for (const o of d().edit_outputs) if (['queued', 'rendering'].includes(o.state) && o.spec && !o.adjust_of) enqueue(runRender(o));
  // Once at start: tidy every finished render's folder, and drop folders no ad points to (never while one is queued).
  setTimeout(() => {
    if (!fs.existsSync(RENDER_DIR)) return;
    const byId = new Map(d().edit_outputs.map((o) => [o.id, o]));
    for (const id of fs.readdirSync(RENDER_DIR)) {
      const o = byId.get(id);
      if (o && ['queued', 'rendering'].includes(o.state)) continue;
      if (!o) { fs.rmSync(path.join(RENDER_DIR, id), { recursive: true, force: true }); continue; }
      tidy(o);
    }
  }, 5000);

  const newOutput = (fields) => { const o = { id: S.uuid(), state: 'queued', notes: [], created_at: S.now(), hidden_at: null, superseded_by: null, ...fields }; d().edit_outputs.push(o); S.save(); return o; };

  // render_ads: the spec is checked by live's checkSpec against the bin, the request closes, and each ad renders.
  function renderAds(request_id, specIn) {
    const q = d().edit_requests.find((x) => x.id === request_id) || fail(404, 'not_found', 'That request was not found');
    if (q.status !== 'open') fail(409, 'closed', 'That request is already closed');
    const e = find(q.edit_id);
    const bin = assetsOf(e).filter((a) => !expired(a) && a.kind !== 'script').map((a) => ({ name: a.name, kind: a.kind }));
    let checked;
    try { checked = spec.checkSpec(specIn, bin, { reedit: q.kind === 'reedit' }); } catch (err) { fail(422, 'invalid', err.message); }
    const prev = q.kind === 'reedit' ? d().edit_outputs.find((x) => x.id === q.output_id) : null;
    const made = checked.ads.map((ad) => newOutput({ edit_id: e.id, request_id: q.id, name: ad.name, version: prev ? (prev.version || 1) + 1 : 1, replaces: prev?.id || null, spec: { ad, shared: checked.shared } }));
    closeReq(q, 'done');
    // live answers {request_id, ads} with every ad still queued, before any render starts
    const answer = { request_id: q.id, ads: made.map((o) => ({ id: o.id, name: o.name, version: o.version, state: 'queued' })) };
    for (const o of made) enqueue(runRender(o));
    return answer;
  }
  function fixCaptions(output_id, { caption_fix, script, part_scripts } = {}) {
    const prev = findOutput(output_id);
    if (prev.state !== 'success') fail(409, 'not_done', 'That ad is not finished');
    const s2 = structuredClone(prev.spec);
    if (caption_fix) s2.shared.caption_fix = { ...(s2.shared.caption_fix || {}), ...caption_fix };
    if (script != null) { if (!s2.ad.master) fail(422, 'invalid', 'script is for an ad with a voiceover or a song; send part_scripts for talking parts'); s2.ad.master.script = String(script); }
    if (part_scripts) {
      if (!Array.isArray(part_scripts) || part_scripts.length !== s2.ad.parts.length) fail(422, 'invalid', `part_scripts needs one entry per part (${s2.ad.parts.length}), null to keep a part's`);
      part_scripts.forEach((ps, i) => { if (ps != null) s2.ad.parts[i].script = String(ps); });
    }
    const o = newOutput({ edit_id: prev.edit_id, request_id: prev.request_id, name: prev.name, version: (prev.version || 1) + 1, replaces: prev.id, spec: s2 });
    enqueue(runRender(o));
    return o;
  }
  function adjustAd(output_id, changes) {
    const prev = findOutput(output_id);
    if (prev.state !== 'success' || !prev.work) fail(409, 'not_done', 'That ad is not finished');
    const list = Array.isArray(changes) ? changes : [];
    if (!list.length) fail(422, 'invalid', 'Send at least one change');
    if (list.length > QE.MAX_CHANGES) fail(422, 'invalid', `Send at most ${QE.MAX_CHANGES} changes at once`);
    const dur = prev.duration_s;
    const ops = list.map((c, i) => {
      if (c?.type === 'volume') {
        const target = c.target || 'all';
        if (!['all', 'main', 'music', 'sounds'].includes(target)) fail(422, 'invalid', `changes[${i}].target must be all, main, music or sounds`);
        if (target !== 'all' && !prev.stems?.[target]) fail(422, 'invalid', `This ad has no ${target} track`);
        if (!(Number.isFinite(c.db) && c.db >= -40 && c.db <= 20)) fail(422, 'invalid', `changes[${i}].db must be -40 to 20`);
        if ((c.from_s != null || c.to_s != null) && !(c.from_s >= 0 && c.to_s > c.from_s && c.to_s <= dur + 0.05)) fail(422, 'invalid', `changes[${i}]: from_s and to_s must be seconds on the ad, to_s after from_s`);
        return { type: 'volume', target, db: c.db, ...(c.from_s != null ? { from_s: c.from_s, to_s: c.to_s } : {}) };
      }
      if (c?.type === 'cut') {
        if (!(c.from_s >= 0 && c.to_s > c.from_s + QE.MIN_CUT_S && c.to_s <= dur + 0.05)) fail(422, 'invalid', `changes[${i}]: a cut needs from_s and to_s on the ad, to_s after from_s`);
        return { type: 'cut', from_s: c.from_s, to_s: Math.min(dur, c.to_s) };
      }
      fail(422, 'invalid', `changes[${i}].type must be "volume" or "cut"`);
    });
    const cuts = QE.mergeCuts(ops.filter((x) => x.type === 'cut'), dur);
    if (QE.keptSeconds(cuts, dur) < QE.MIN_KEEP_S) fail(422, 'invalid', 'Those cuts would leave less than half a second of the ad.');
    const final = [...ops.filter((x) => x.type === 'volume'), ...cuts.map((c) => ({ type: 'cut', ...c }))];
    const o = newOutput({ edit_id: prev.edit_id, request_id: prev.request_id, name: prev.name, version: (prev.version || 1) + 1, replaces: prev.id, spec: prev.spec, adjust_of: prev.id, ops: final });
    enqueue(runAdjust(o, prev, final));
    return o;
  }

  // The quick editor: the ad's video, its stems, and its layers and thumbnail strip.
  r.get('/api/edit-outputs/:id/editor', (ctx) => {
    const o = findOutput(ctx.params.id);
    if (o.state !== 'success') fail(409, 'not_done', 'That ad is not finished');
    ctx.json(200, { id: o.id, label: `${o.name}${o.version > 1 ? ` v${o.version}` : ''}`, video_url: o.url, duration_s: o.duration_s, stems: o.stems || {}, timeline_url: `${o.timeline_url}?v=1`, strip_url: `${o.strip_url}?v=1`, layers_pending: false, layers_eta_s: 0 });
  });
  r.post('/api/edit-outputs/:id/adjust', async (ctx) => {
    const { ops } = await ctx.body();
    ctx.json(200, { output: outputOut(adjustAd(ctx.params.id, ops)) });
  });

  return { find, view, row, create, addAsset, addClips, assetsOf, outputsOf, openReq, openMake, openReedit, closeReq, assetOut, outputOut, findOutput, expired, transcripts, planTranscript, renderAds, fixCaptions, adjustAd, stt };
}
