// Plan tab: /api/plans..., /api/plan-requests/:id/dismiss, /api/characters. Shapes recorded from live (clone-probe
// run, mcp-capture/api-probes.json); the rules (steps, stage, plan check, models, estimates, Auto mode) are the live
// app's own shared/plan-spec.js, imported as-is.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fail } from '../http-router.mjs';
import { EXT } from '../store.mjs';
import { pdfText, partUploads, addReference } from './brands.mjs';

const STEP_COLUMN = { plan: 'plan_at', voice: 'voice_done_at', cast: 'cast_done_at', frames: 'frames_done_at', clips: 'clips_done_at', broll: 'broll_done_at' };
const PAGE1 = ['name', 'ad_type', 'brief', 'make', 'places', 'speech', 'hooks', 'angle', 'avatar', 'use_brand_broll', 'brand_id', 'character_ids', 'source_url'];
const AD_TYPES = ['animation', 'authority', 'drama', 'podcast', 'singing', 'talking-head', 'ugc', 'voiceover-broll', 'vsl'];
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export async function plansApi(r, S, areas, { SITE, hasKey }) {
  const spec = await import(pathToFileURL(path.join(SITE, 'shared', 'plan-spec.js')).href);
  const { PLAN_LIMITS, planSteps, planStage, canAsk, staleAfter, checkPlan, stepItems, checkModels, stepEstimate, autoSteps, autoTotal, closestRatio } = spec;
  const d = () => S.db;
  const live = (p) => p && !p.deleted_at;
  const find = (id) => { const p = d().plans.find((x) => x.id === id); return live(p) ? p : fail(404, 'not_found', 'That plan was not found'); };
  const touch = (p) => { p.updated_at = S.now(); S.save(); };
  const openRequest = (p) => d().plan_requests.find((q) => q.plan_id === p.id && q.status === 'open') || null;
  const lastRequest = (p) => d().plan_requests.filter((q) => q.plan_id === p.id && q.status !== 'open').sort((a, b) => (b.closed_at || '').localeCompare(a.closed_at || ''))[0] || null;
  const ref = (id) => d().references.find((x) => x.id === id);
  const project = (p) => (p.project_id ? d().projects.find((x) => x.id === p.project_id) : null);

  function brandOf(p) {
    const b = p.brand_id && d().brands.find((x) => x.id === p.brand_id);
    if (!b) return null;
    return {
      id: b.id, name: b.name,
      files: d().brand_files.filter((f) => f.brand_id === b.id).map((f) => ({ file_id: f.id, name: f.name, chars: f.chars })),
      product_photos: d().brand_photos.filter((x) => x.brand_id === b.id).map((x) => ({ ref_id: x.ref_id, name: x.name, preview_url: x.url })),
      broll: d().brand_broll.filter((x) => x.brand_id === b.id).map((x) => ({ broll_id: x.broll_id, name: x.name, preview_url: x.url })),
    };
  }
  const productOf = (p) => { const x = p.product_ref_id && ref(p.product_ref_id); return x ? { ref_id: x.id, name: x.name, preview_url: x.url } : null; };
  const tilesOf = (p) => (areas.dashboard?.tilesFor ? areas.dashboard.tilesFor(p.project_id, allLabels(p)) : {});
  const allLabels = (p) => ['voice', 'cast', 'frames', 'clips', 'broll'].flatMap((s) => stepItems(p, s));
  const reqOut = (q) => q && { id: q.id, step: q.step, note: q.note, models: q.models, estimate: q.estimate, status: q.status, created_at: q.created_at, ...(q.auto ? { auto: q.auto } : {}) };
  const lastOut = (q) => q && { id: q.id, step: q.step, status: q.status, note: q.note, dismiss_reason: q.dismiss_reason ?? null, done_at: q.done_at ?? null, dismissed_at: q.dismissed_at ?? null };

  function planOut(p) {
    const pr = project(p);
    return {
      id: p.id, name: p.name, kind: p.kind,
      ...(p.kind === 'swipe' ? { script_text: p.script_text ?? null } : {}),
      ad_type: p.ad_type, brief: p.brief, make: p.make, places: p.places, speech: p.speech, hooks: p.hooks,
      angle: p.angle, avatar: p.avatar, use_brand_broll: p.use_brand_broll,
      product: productOf(p), brand: brandOf(p), reference_ad: p.reference_ad, source_url: p.source_url,
      character_ids: p.character_ids, script_name: p.script_name, has_script: Boolean(p.script_at), script_pending: false, script_requested_at: null,
      plan: p.plan, video_model: p.video_model, voice_uploads: p.voice_uploads.map(({ part, name, url, bytes }) => ({ part, name, url, bytes })),
      script_at: p.script_at, plan_at: p.plan_at, voice_done_at: p.voice_done_at, cast_done_at: p.cast_done_at, frames_done_at: p.frames_done_at,
      clips_done_at: p.clips_done_at, broll_done_at: p.broll_done_at,
      project: pr ? { id: pr.id, name: pr.name } : null, project_adopted_at: p.project_adopted_at, reuse: p.reuse,
    };
  }
  const savedChars = () => d().characters.filter((c) => !c.deleted_at);
  const view = (p) => ({
    plan: planOut(p), steps: planSteps(p), stage: planStage(p),
    request: reqOut(openRequest(p)), last_request: lastOut(lastRequest(p)),
    tiles: tilesOf(p),
    characters: savedChars().filter((c) => (p.character_ids || []).includes(c.id)).map(charOut),
  });
  const row = (p) => {
    const tiles = Object.values(tilesOf(p));
    return {
      id: p.id, name: p.name, kind: p.kind, image_ad: p.reference_ad?.kind === 'image', ad_type: p.ad_type,
      steps: planSteps(p), stage: planStage(p), waiting: Boolean(openRequest(p)),
      filmstrip: tiles.filter((t) => t.state === 'success' && t.preview_url).slice(0, 8).map((t) => t.preview_url),
      faces: (p.character_ids || []).length, created_at: p.created_at, updated_at: p.updated_at,
    };
  };
  const charOut = (c) => ({ id: c.id, key: c.key, name: c.name, about: c.about, preview_url: c.url, plan_id: c.plan_id, created_at: c.created_at });

  function newPlan({ name, kind = 'plan' }) {
    const n = String(name ?? '').trim();
    if (!n) fail(400, 'bad_name', 'Give the plan a name');
    if (n.length > PLAN_LIMITS.nameChars) fail(400, 'bad_name', `Keep the name to ${PLAN_LIMITS.nameChars} characters`);
    const t = S.now();
    const p = {
      id: S.uuid(), name: n, kind: kind === 'swipe' ? 'swipe' : 'plan', ad_type: null, brief: '', make: null, places: null, speech: null, hooks: 1,
      angle: '', avatar: '', use_brand_broll: null, product_ref_id: null, brand_id: null, reference_ad: null, source_url: null, character_ids: [],
      script_name: null, script_text: null, plan: null, video_model: null, voice_uploads: [],
      script_at: null, plan_at: null, voice_done_at: null, cast_done_at: null, frames_done_at: null, clips_done_at: null, broll_done_at: null,
      project_id: null, project_adopted_at: null, reuse: {}, created_at: t, updated_at: t, deleted_at: null,
    };
    d().plans.push(p); S.save();
    return p;
  }

  // Page 1 fields, checked as the tab and start_plan send them.
  function applyPage1(p, body) {
    for (const k of PAGE1) {
      if (!(k in body)) continue;
      const v = body[k];
      if (k === 'name') { const n = String(v ?? '').trim(); if (!n || n.length > PLAN_LIMITS.nameChars) fail(400, 'bad_name', `Keep the name to 1 to ${PLAN_LIMITS.nameChars} characters`); p.name = n; }
      else if (k === 'ad_type') { if (v !== null && !AD_TYPES.includes(v)) fail(400, 'bad_type', 'Pick an ad type'); p.ad_type = v; }
      else if (k === 'brief') { const s = String(v ?? ''); if (s.length > PLAN_LIMITS.briefChars) fail(400, 'too_long', `Keep the brief to ${PLAN_LIMITS.briefChars} characters`); p.brief = s; }
      else if (k === 'make') { if (v !== null && !['talking', 'talking_broll'].includes(v)) fail(400, 'bad_make', 'Pick talking or talking with B-roll'); p.make = v; }
      else if (k === 'places') { if (v !== null && !['one', 'many'].includes(v)) fail(400, 'bad_places', 'Pick one place or many'); p.places = v; }
      else if (k === 'speech') { if (v !== null && !['characters', 'voiceover', 'song'].includes(v)) fail(400, 'bad_speech', 'Pick who speaks'); p.speech = v; }
      else if (k === 'hooks') { const h = Number(v); if (!Number.isInteger(h) || h < 1 || h > 10) fail(400, 'bad_hooks', 'Hooks go from 1 to 10'); p.hooks = h; }
      else if (k === 'angle' || k === 'avatar') { const s = String(v ?? ''); if (s.length > PLAN_LIMITS[k + 'Chars']) fail(400, 'too_long', `Keep it to ${PLAN_LIMITS[k + 'Chars']} characters`); p[k] = s; }
      else if (k === 'use_brand_broll') p.use_brand_broll = v === null ? null : Boolean(v);
      else if (k === 'brand_id') { if (v !== null && !d().brands.some((b) => b.id === v)) fail(404, 'not_found', 'That brand was not found'); p.brand_id = v; }
      else if (k === 'character_ids') { const ids = Array.isArray(v) ? v : []; if (ids.some((id) => !savedChars().some((c) => c.id === id))) fail(404, 'not_found', 'That character was not found'); p.character_ids = ids.slice(0, PLAN_LIMITS.characters); }
      else if (k === 'source_url') p.source_url = v ? String(v).slice(0, 500) : null;
    }
  }

  function setScript(p, text, name = null) {
    const t = String(text ?? '').trim();
    if (!t) fail(400, 'empty', 'The script is empty');
    p.script_text = t; p.script_name = name; p.script_at = S.now();
  }

  function ensureProject(p) {
    if (project(p)) return project(p);
    const pr = areas.dashboard.createProject(p.name);
    p.project_id = pr.id;
    return pr;
  }

  // A request for one step: the tab's yes, request_plan_step, start_plan and Auto mode all come here.
  function openStep(p, step, { models = null, note = '', auto = null } = {}) {
    if (openRequest(p)) fail(409, 'busy', 'This plan already has a request waiting for your AI agent');
    if (step === 'plan') {
      if (!p.ad_type && !String(p.brief || '').trim()) fail(400, 'no_type', 'Pick an ad type or describe your ad first');
      if (!p.script_at && !(p.kind === 'swipe' && p.reference_ad)) fail(400, 'no_script', 'Add the script first');
    } else {
      const ok = canAsk(p, step);
      if (!ok.ok) fail(400, 'not_yet', ok.error);
    }
    if (String(note || '').length > PLAN_LIMITS.noteChars) fail(400, 'too_long', `Keep the note to ${PLAN_LIMITS.noteChars} characters`);
    let value = null; let estimate = null;
    if (step !== 'plan') {
      const m = checkModels(step, models, p);
      if (!m.ok) fail(400, 'bad_models', m.error);
      value = m.value;
      const made = new Set(Object.values(tilesOf(p)).filter((t) => t.state === 'success').map((t) => String(t.label).toLowerCase()));
      estimate = stepEstimate(p, step, value, stepItems(p, step).filter((k) => !made.has(k.toLowerCase())));
      ensureProject(p);
      if (step === 'clips' || step === 'broll') p.video_model = value.model_key;
    }
    for (const col of staleAfter(p, step)) p[col] = null;
    p[STEP_COLUMN[step]] = null;
    const q = { id: S.uuid(), plan_id: p.id, step, note: String(note || ''), models: value, estimate, status: 'open', auto, created_at: S.now(), closed_at: null };
    d().plan_requests.push(q);
    touch(p);
    return q;
  }
  function closeRequest(q, status, reason = null) {
    q.status = status; q.closed_at = S.now();
    if (status === 'done') q.done_at = q.closed_at; else { q.dismissed_at = q.closed_at; q.dismiss_reason = reason; }
    S.save();
  }

  // ---- routes ----
  r.get('/api/plans', (ctx) => ctx.json(200, { items: d().plans.filter(live).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(row) }));
  r.post('/api/plans', async (ctx) => { const p = newPlan(await ctx.body()); ctx.json(201, { id: p.id, name: p.name, kind: p.kind }); });
  r.get('/api/plans/:id', (ctx) => ctx.json(200, view(find(ctx.params.id))));
  r.patch('/api/plans/:id', async (ctx) => {
    const p = find(ctx.params.id);
    const body = await ctx.body();
    if ('project_id' in body) setProject(p, body.project_id);
    applyPage1(p, body);
    touch(p);
    ctx.json(200, view(p));
  });
  r.post('/api/plans/:id/delete', (ctx) => {
    const p = find(ctx.params.id);
    p.deleted_at = S.now();
    for (const q of d().plan_requests) if (q.plan_id === p.id && q.status === 'open') closeRequest(q, 'dismissed', 'The plan was deleted');
    S.save();
    ctx.json(200, { id: p.id, status: 'deleted' });
  });

  r.post('/api/plans/:id/script', async (ctx) => {
    const p = find(ctx.params.id);
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0];
    if (type === 'application/json') setScript(p, (await ctx.body()).text);
    else {
      const buf = await ctx.raw();
      const name = decodeURIComponent(ctx.req.headers['x-file-name'] || 'script');
      setScript(p, type === 'application/pdf' || /\.pdf$/i.test(name) ? pdfText(buf) : buf.toString('utf8'), name);
    }
    touch(p);
    ctx.json(200, view(p));
  });

  r.post('/api/plans/:id/product', async (ctx) => {
    const p = find(ctx.params.id);
    if (!hasKey('kie')) fail(422, 'keys_missing', 'Add your KIE key first: click your profile in the top right corner, then API keys');
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0];
    if (!PHOTO_TYPES.includes(type)) fail(400, 'bad_type', 'Upload a PNG, JPG or WEBP photo');
    const x = addReference(S, { buf: await ctx.raw(), type, name: decodeURIComponent(ctx.req.headers['x-file-name'] || 'product'), source: 'product' });
    p.product_ref_id = x.id;
    touch(p);
    ctx.json(200, view(p));
  });
  r.del('/api/plans/:id/product', (ctx) => { const p = find(ctx.params.id); p.product_ref_id = null; touch(p); ctx.json(200, view(p)); });

  // The winning ad a swipe remakes (or any plan's reference ad): an image or a video file.
  function setReference(p, buf, type, name) {
    const isImage = type.startsWith('image/');
    if (!isImage && !type.startsWith('video/')) fail(400, 'bad_type', 'Upload the ad as a video (MP4 or MOV) or an image (PNG, JPG or WEBP)');
    const ext = EXT[type] || (isImage ? 'png' : 'mp4');
    if (isImage) {
      const x = addReference(S, { buf, type, name, source: 'reference_ad' });
      const dim = imageSize(buf);
      p.reference_ad = { name, bytes: buf.length, url: x.url, kind: 'image', ref_id: x.id, ratio: dim ? closestRatio(dim.w, dim.h) : null, source_url: null };
    } else {
      const id = S.uuid();
      p.reference_ad = { name, bytes: buf.length, url: S.putFile('reference-ads', id, ext, buf), kind: 'video', source_url: null };
    }
    touch(p);
  }
  r.post('/api/plans/:id/reference', async (ctx) => {
    const p = find(ctx.params.id);
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0];
    setReference(p, await ctx.raw(), type, decodeURIComponent(ctx.req.headers['x-file-name'] || 'ad'));
    ctx.json(200, view(p));
  });
  partUploads(r, S, '/api/plans/:id/reference', (ctx) => find(ctx.params.id), (ctx, p, up, buf) => { setReference(p, buf, up.type, up.name); return view(p); });
  r.del('/api/plans/:id/reference', (ctx) => { const p = find(ctx.params.id); p.reference_ad = null; touch(p); ctx.json(200, view(p)); });
  r.post('/api/plans/:id/reference/link', async (ctx) => {
    find(ctx.params.id);
    // Live downloads the ad from Meta's Ads Library on its servers; the local clone has no such fetcher yet.
    fail(422, 'link_failed', "That link couldn't be read here. Download the ad and drop the file instead");
  });

  // The user's own voiceover for one voice part.
  function addVoice(p, buf, type, name, part) {
    if (!type.startsWith('audio/')) fail(400, 'bad_type', 'Upload the voiceover as an audio file');
    const id = S.uuid();
    p.voice_uploads = p.voice_uploads.filter((v) => v.part !== part);
    p.voice_uploads.push({ part, name, bytes: buf.length, url: S.putFile('voice', id, EXT[type] || 'mp3', buf) });
    touch(p);
  }
  r.post('/api/plans/:id/voice', async (ctx) => {
    const p = find(ctx.params.id);
    addVoice(p, await ctx.raw(), String(ctx.req.headers['content-type'] || '').split(';')[0], decodeURIComponent(ctx.req.headers['x-file-name'] || 'voiceover'), String(ctx.req.headers['x-part'] || 'VO'));
    ctx.json(200, view(p));
  });
  partUploads(r, S, '/api/plans/:id/voice', (ctx) => find(ctx.params.id), (ctx, p, up, buf) => { addVoice(p, buf, up.type, up.name, up.part || 'VO'); return view(p); });

  r.post('/api/plans/:id/requests', async (ctx) => {
    const p = find(ctx.params.id);
    const { step, models, note } = await ctx.body();
    const q = openStep(p, step, { models, note });
    ctx.json(200, { request: reqOut(q) });
  });
  r.post('/api/plan-requests/:id/dismiss', async (ctx) => {
    const q = d().plan_requests.find((x) => x.id === ctx.params.id) || fail(404, 'not_found', 'That request was not found');
    if (q.status !== 'open') fail(409, 'closed', 'That request is already closed');
    const { reason } = await ctx.body();
    closeRequest(q, 'dismissed', String(reason || 'Cancelled').slice(0, 400));
    ctx.json(200, { id: q.id, status: 'dismissed' });
  });

  // Auto mode: one yes for every step still to make; the run opens the first step and finish_plan_step opens the next.
  r.post('/api/plans/:id/auto', async (ctx) => {
    const p = find(ctx.params.id);
    const { models } = await ctx.body();
    const steps = autoSteps(p);
    if (!steps.length) fail(400, 'nothing', 'Every step of this plan is made');
    const checked = {}; const estimates = {};
    for (const s of steps) {
      const m = checkModels(s, (models || {})[s] || (s === 'broll' ? (models || {}).clips : null), p);
      if (!m.ok) fail(400, 'bad_models', m.error);
      checked[s] = m.value; estimates[s] = stepEstimate(p, s, m.value);
    }
    const total = autoTotal(estimates, checked);
    openStep(p, steps[0], { models: checked[steps[0]], auto: { steps, models: checked, total } });
    ctx.json(200, view(p));
  });
  r.post('/api/plans/:id/skip', async (ctx) => {
    const p = find(ctx.params.id);
    const { step } = await ctx.body();
    if (step !== 'broll') fail(400, 'bad_step', 'Only the B-roll can be skipped');
    if (!p.clips_done_at) fail(400, 'not_yet', 'Finish the clips first');
    p.broll_done_at = S.now();
    touch(p);
    ctx.json(200, view(p));
  });

  // Save character: a finished character sheet from this plan, kept for later plans.
  r.post('/api/plans/:id/characters', async (ctx) => {
    const p = find(ctx.params.id);
    const { key } = await ctx.body();
    ctx.json(200, saveCharacter(p, key));
  });
  r.get('/api/characters', (ctx) => ctx.json(200, { items: savedChars().map(charOut) }));
  r.post('/api/characters/:id/delete', (ctx) => {
    const c = savedChars().find((x) => x.id === ctx.params.id) || fail(404, 'not_found', 'That character was not found');
    c.deleted_at = S.now();
    for (const p of d().plans) p.character_ids = (p.character_ids || []).filter((x) => x !== c.id);
    S.save();
    ctx.json(200, { id: c.id, deleted: true });
  });

  function saveCharacter(p, key) {
    const c = (p.plan?.characters || []).find((x) => x.key === key) || fail(404, 'not_found', `This plan has no character ${key}`);
    if (!p.cast_done_at) fail(400, 'not_yet', "Save a character once the plan's character sheets are done");
    const t = tilesOf(p)[key] || Object.values(tilesOf(p)).find((x) => String(x.label).toLowerCase() === String(key).toLowerCase());
    if (!t || t.state !== 'success') fail(400, 'not_made', `${key} has no finished character sheet yet`);
    if (savedChars().length >= PLAN_LIMITS.savedCharacters) fail(400, 'limit', `You can save up to ${PLAN_LIMITS.savedCharacters} characters`);
    const ch = { id: S.uuid(), key, name: c.name, about: c.about, url: t.url || t.preview_url, plan_id: p.id, task_id: t.id, created_at: S.now(), deleted_at: null };
    d().characters.push(ch); S.save();
    return charOut(ch);
  }

  function setProject(p, projectId) {
    if (p.cast_done_at || p.voice_done_at || p.frames_done_at || p.clips_done_at) fail(400, 'too_late', 'A plan can change its project only before a paid step is done');
    if (projectId === null) { p.project_id = null; p.project_adopted_at = null; return; }
    const pr = areas.dashboard.findProject(projectId);
    if (d().plans.some((x) => live(x) && x.id !== p.id && x.project_id === pr.id)) fail(409, 'taken', 'Another plan already uses that project');
    p.project_id = pr.id; p.project_adopted_at = S.now();
  }

  return { find, view, row, newPlan, applyPage1, setScript, openStep, closeRequest, openRequest, setProject, saveCharacter, checkPlan, stepItems, planSteps, planStage, STEP_COLUMN, setReference, charOut, savedChars, tilesOf, planOut };
}

// Width and height of a PNG, JPEG, GIF or WEBP, for the swipe ratio (no dependencies).
export function imageSize(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 10 && b.toString('ascii', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.length > 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const f = b.toString('ascii', 12, 16);
    if (f === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (f === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    if (f === 'VP8L') { const n = b.readUInt32LE(21); return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) }; }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}
