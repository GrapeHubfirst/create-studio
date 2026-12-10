// Phase 2: making clips. POST /api/generate (the Image, Video and Audio tabs), POST /api/tasks/:id/submit and /retry,
// GET /api/jobs/:id, the account's keys and balance, and the server-side poller.
//
// Everything about a request is the live app's own shared code: validateGenerate (shared/validate.js), credits and
// model routing (shared/models.js), the prompt sent (shared/mentions.js buildPromptSent). Providers, keys and failover
// are the clone's provider layer (server/keystore.mjs, server/router.mjs, server/providers/*), used as-is.
//
// As on live, a clip made in a tab is created "queued" and the browser's grid submits it (POST /submit); a clip the
// AI agent makes (create_batch, regenerate) is submitted by the server at once. Results are downloaded into files/out
// so they keep working after the provider's links expire; images also get a WEBP thumbnail (ffmpeg), as live has.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { fail } from '../http-router.mjs';
import { EXT } from '../store.mjs';

const KEY_NAMES = { kie: 'KIE', openai: 'OpenAI', elevenlabs: 'ElevenLabs' };
const missingKey = (p) => `Add your ${KEY_NAMES[p] || p} key first: click your profile in the top right corner, then API keys`;
const POLL_MS = 5000;
const GIVE_UP_MS = 45 * 60 * 1000;

export async function generateApi(r, S, areas, { SITE, ROOT, PORT, keys }) {
  const imp = (p) => import(pathToFileURL(p).href);
  const M = await imp(path.join(SITE, 'shared', 'models.js'));
  const { validateGenerate } = await imp(path.join(SITE, 'shared', 'validate.js'));
  const { buildPromptSent } = await imp(path.join(SITE, 'shared', 'mentions.js'));
  const { KeyStore, PROVIDERS } = await imp(path.join(ROOT, 'server', 'keystore.mjs'));
  const { createRouter } = await imp(path.join(ROOT, 'server', 'router.mjs'));
  const { providers, routesFor } = await imp(path.join(ROOT, 'server', 'providers', 'registry.mjs'));
  const ks = new KeyStore({ keysPath: path.join(ROOT, 'keys.json'), healthPath: path.join(ROOT, 'keys-health.json') });
  // The router reads two shapes from `models`: routesFor wants the registry by key (models[key].provider) and the
  // adapters' build() wants the builders (models.buildKieRequest). One object carries both; the names never overlap.
  const routerModels = { ...M, ...M.MODELS };
  const router = createRouter({ providers, models: routerModels, store: ks, log: (m) => console.log(m) });
  const d = () => S.db;
  d().jobs ||= [];
  const APP_LABEL = 'API keys window';

  // The server's `keys` object (read by /api/me and the tabs) mirrors the key store: the first ready account.
  function syncKeys() {
    const k = keys();
    for (const p of PROVIDERS) k[p] = (ks.ready(p)[0] || (ks.accounts[p] || []).find((a) => !a.disabled))?.key || '';
  }
  syncKeys();
  const has = (p) => ks.has(p) || (ks.accounts[p] || []).some((a) => !a.disabled);

  // ---- keys and balance ----
  async function checkKey(p, key) {
    try {
      if (p === 'kie') { const j = await (await fetch('https://api.kie.ai/api/v1/chat/credit', { headers: { Authorization: `Bearer ${key}` } })).json(); if (j.code !== 200) return j.msg || 'KIE did not accept it'; }
      if (p === 'openai') { const res = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } }); if (!res.ok) return (await res.json().catch(() => ({}))).error?.message || 'OpenAI did not accept it'; }
      if (p === 'elevenlabs') { const res = await fetch('https://api.elevenlabs.io/v1/user', { headers: { 'xi-api-key': key } }); if (!res.ok) return 'ElevenLabs did not accept it'; }
    } catch { return `${KEY_NAMES[p]} could not be reached. Check your internet and try again`; }
    return null;
  }
  const accountView = async () => (await (await fetch(`http://127.0.0.1:${PORT}/api/me`)).json()).account;
  r.put('/api/account/keys', async (ctx) => {
    const body = await ctx.body();
    const given = Object.entries(body).filter(([p, v]) => PROVIDERS.includes(p) && typeof v === 'string' && v.trim());
    if (!given.length) fail(422, 'invalid', 'Paste a key first');
    for (const [p, v] of given) {
      if (p === 'openai' && !/^sk-/.test(v.trim())) fail(422, 'invalid', 'That does not look like an OpenAI key');
      const bad = await checkKey(p, v.trim());
      if (bad) fail(422, 'invalid', `That ${KEY_NAMES[p]} key didn't work: ${bad}`);
    }
    for (const [p, v] of given) {
      for (const a of [...(ks.accounts[p] || [])]) if (a.label === APP_LABEL || a.label === 'default') ks.remove(p, a.id);
      ks.add(p, v.trim(), APP_LABEL);
    }
    syncKeys(); balanceCache = null;
    ctx.json(200, await accountView());
  });
  r.del('/api/account/keys/:p', async (ctx) => {
    const p = ctx.params.p;
    if (!PROVIDERS.includes(p)) fail(404, 'not_found', 'No such key');
    for (const a of [...(ks.accounts[p] || [])]) if (a.label === APP_LABEL || a.label === 'default') ks.remove(p, a.id);
    syncKeys(); balanceCache = null;
    ctx.json(200, await accountView());
  });
  let balanceCache = null;
  async function balance() {
    if (balanceCache && Date.now() - balanceCache.at < 20000) return balanceCache.v;
    let credits = null;
    const acct = ks.ready('kie')[0];
    if (acct) { try { const j = await (await fetch('https://api.kie.ai/api/v1/chat/credit', { headers: { Authorization: `Bearer ${acct.key}` } })).json(); if (j.code === 200) credits = Number(j.data); } catch {} }
    const v = { credits, credits_usd: credits == null ? null : Math.round(credits * M.CREDIT_USD * 100) / 100, openai_month_usd: 0, kie_key_saved: has('kie') };
    balanceCache = { at: Date.now(), v };
    return v;
  }
  r.get('/api/balance', async (ctx) => ctx.json(200, await balance()));

  // ---- references: KIE fetches them by link, so a local file gets a 24-hour public link from KIE's file upload ----
  async function publicUrl(refId) {
    const ref = d().references.find((x) => x.id === refId) || fail(404, 'not_found', 'That reference image was not found');
    if (ref.public_url && ref.public_until > Date.now()) return ref.public_url;
    const file = S.filePath(ref.url) || fail(410, 'gone', 'That reference image has expired');
    const acct = ks.ready('kie')[0] || fail(422, 'keys_missing', missingKey('kie'));
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(file)], { type: ref.type || 'image/png' }), path.basename(file));
    form.append('uploadPath', 'create-studio-clone');
    form.append('fileName', path.basename(file));
    let j = null;
    for (const host of ['https://kieai.redpandaai.co', 'https://api.kie.ai']) {
      try { j = await (await fetch(`${host}/api/file-stream-upload`, { method: 'POST', headers: { Authorization: `Bearer ${acct.key}` }, body: form })).json(); if (j?.data?.downloadUrl) break; } catch {}
    }
    if (!j?.data?.downloadUrl) fail(502, 'upload_failed', `A reference image couldn't be sent to KIE: ${j?.msg || 'no answer'}`);
    ref.public_url = j.data.downloadUrl; ref.public_until = Date.now() + 20 * 3600000; S.save();
    return ref.public_url;
  }

  // ---- jobs and tasks ----
  const refOut = (id) => { const x = id && d().references.find((r2) => r2.id === id); return x ? { id: x.id, mime: x.type, bytes: x.bytes ?? (S.filePath(x.url) ? fs.statSync(S.filePath(x.url)).size : null), expired: false, preview_url: x.url } : null; };
  const jobOut = (job) => ({ job: { id: job.id, kind: job.kind, model_key: job.model_key, settings: job.settings, prompt_raw: job.prompt_raw, style_id: job.style_id ?? null, batch_size: job.batch_size, created_at: job.created_at }, refs: (job.reference_ids || []).map(refOut).filter(Boolean), start_ref: refOut(job.start_ref_id), end_ref: refOut(job.end_ref_id) });
  r.get('/api/jobs/:id', (ctx) => ctx.json(200, jobOut(d().jobs.find((j) => j.id === ctx.params.id) || fail(404, 'not_found', 'No such job'))));

  // One job and its tasks. `project`/`label` file it on the Dashboard (create_batch); `redo_of` makes a redo.
  function createJob(req, { project = null, label = null, redo_of = null, source = 'app', submit = false } = {}) {
    const hasOpenAI = has('openai');
    const modelKey = M.routeModel ? M.routeModel(req.model_key, hasOpenAI) : req.model_key;
    const check = validateGenerate({ ...req, model_key: modelKey });
    if (!check.ok) fail(422, 'invalid', check.errors[0].msg);
    const provider = M.providerOf(modelKey);
    if (!has(provider)) fail(422, 'keys_missing', missingKey(provider));
    for (const id of [...(req.reference_ids || []), req.start_ref_id, req.end_ref_id].filter(Boolean)) if (!d().references.some((x) => x.id === id)) fail(404, 'not_found', 'A reference image was not found');
    const refs = (req.reference_ids || []).length;
    const est = Math.round(M.creditsPerTask(modelKey, req.settings, refs, req.prompt_raw) * 100) / 100;
    const job = { id: S.uuid(), kind: req.kind, model_key: modelKey, settings: req.settings, prompt_raw: req.prompt_raw, prompt_sent: buildPromptSent(req.prompt_raw, req.style_id), style_id: req.style_id ?? null, batch_size: req.batch_size || 1, reference_ids: req.reference_ids || [], start_ref_id: req.start_ref_id || null, end_ref_id: req.end_ref_id || null, created_at: S.now() };
    d().jobs.push(job);
    const p = project ? areas.dashboard.createProject(project) : null;
    const redoN = redo_of ? d().tasks.filter((t) => t.project_id === redo_of.project_id && String(t.label).toLowerCase() === String(redo_of.label).toLowerCase() && t.redo_n).reduce((m, t) => Math.max(m, t.redo_n), 0) + 1 : null;
    const tasks = Array.from({ length: job.batch_size }, () => areas.dashboard.addTask({
      job_id: job.id, kind: job.kind, model_key: modelKey, provider, settings: req.settings, prompt_raw: req.prompt_raw, style_id: job.style_id,
      reference_ids: job.reference_ids, start_ref_id: job.start_ref_id, end_ref_id: job.end_ref_id, aspect_ratio: req.settings?.aspect_ratio ?? null,
      estimated_credits: est, project_id: redo_of ? redo_of.project_id : p?.id ?? null, label: redo_of ? redo_of.label : label, redo_n: redoN, redo_of: redo_of?.id ?? null, source,
    }));
    S.save();
    return { job, tasks, project: p };
  }

  async function submitTask(t) {
    if (t.state !== 'queued') return t;
    t.state = 'submitting'; S.save();
    const job = d().jobs.find((j) => j.id === t.job_id);
    try {
      const refUrls = []; let startUrl = null; let endUrl = null; let noKieLinks = false;
      try {
        for (const id of job.reference_ids || []) refUrls.push(await publicUrl(id));
        startUrl = job.start_ref_id ? await publicUrl(job.start_ref_id) : null;
        endUrl = job.end_ref_id ? await publicUrl(job.end_ref_id) : null;
      } catch (e) {
        // Google reads the photos from disk; only KIE needs the links, so drop KIE for this clip instead of failing it.
        if (routesFor(t.model_key, routerModels)[0]?.provider !== 'flow') throw e;
        noKieLinks = true;
      }
      const localFile = (id) => S.filePath(d().references.find((x) => x.id === id)?.url || '') || null;
      const refFiles = (job.reference_ids || []).map(localFile).filter(Boolean);
      const startFile = job.start_ref_id ? localFile(job.start_ref_id) : null;
      const draftOf = t.settings?.draft_of ? d().tasks.find((x) => x.id === t.settings.draft_of)?.provider_task_id : null;
      const out = await router.dispatch({ modelKey: t.model_key, settings: t.settings, prompt: job.prompt_sent, refs: refUrls, refFiles, startFile, startUrl, endUrl, draftTaskId: draftOf, voiceId: t.settings?.voice_id, skip: [...(t.skip_providers || []), ...(noKieLinks ? ['kie'] : [])] });
      t.route_provider = out.route.provider; t.provider = out.route.provider;
      t.unlimited = !!out.route.unlimited; t.account_id = out.account?.id; t.submitted_at = S.now();
      const res = out.result;
      if (res.state === 'success') await finish(t, res);
      else { t.provider_task_id = res.providerTaskId; t.state = 'submitted'; S.save(); }
    } catch (e) {
      t.state = 'failed'; t.fail_msg = friendly(e); t.finished_at = S.now(); S.save();
    }
    return t;
  }
  const friendly = (e) => {
    const m = String(e?.message || e);
    if (/no usable route/.test(m)) { const tried = e.tried || []; const last = tried.find((x) => x.error)?.error || tried.map((x) => `${x.provider}: ${x.outcome}`).join(', '); return `The model didn't take it: ${last}`; }
    return m.slice(0, 400);
  };

  // A finished result: downloaded into files/out (and files/thumb for an image), with a twin for a second result.
  async function finish(t, res, index = 0) {
    let buf; let mime = res.mime || null;
    if (res.bytes) buf = res.bytes;
    else if (res.b64) { buf = Buffer.from(res.b64, 'base64'); mime ||= 'image/png'; }
    else {
      const url = (res.urls || [])[index] || res.url;
      if (!url) throw new Error('The model finished without a result');
      const dl = await fetch(url);
      if (!dl.ok) throw new Error(`The result couldn't be downloaded (${dl.status})`);
      buf = Buffer.from(await dl.arrayBuffer());
      mime = String(dl.headers.get('content-type') || '').split(';')[0] || null;
      if (!mime || mime === 'application/octet-stream' || mime === 'binary/octet-stream') mime = guessMime(url, t.kind);
    }
    const ext = EXT[mime] || (t.kind === 'video' ? 'mp4' : t.kind === 'audio' ? 'mp3' : 'png');
    t.url = S.putFile('out', t.id, ext, buf);
    t.content_type = mime;
    if (t.kind === 'image') t.thumb_url = await thumb(t.id, S.filePath(t.url));
    t.state = 'success'; t.finished_at = S.now();
    // A route flagged unlimited (the shared panels) costs nothing, whatever the estimate said.
    t.credits_consumed = t.unlimited ? 0 : t.estimated_credits; t.fail_msg = null;
    S.save();
    // A song comes back as two takes: the second becomes its twin (result_index 1), as on live.
    if (index === 0 && (res.urls || []).length > 1 && t.kind === 'audio') {
      const twin = areas.dashboard.addTask({ ...t, id: S.uuid(), result_index: 1, twin_of: t.id, url: null, thumb_url: null, state: 'submitted', credits_consumed: 0, estimated_credits: 0, created_at: S.now() });
      await finish(twin, res, 1).catch((e) => { twin.state = 'failed'; twin.fail_msg = String(e.message); S.save(); });
    }
  }
  const guessMime = (url, kind) => { const e = String(url).split('?')[0].split('.').pop().toLowerCase(); return Object.entries(EXT).find(([, x]) => x === e)?.[0] || (kind === 'video' ? 'video/mp4' : kind === 'audio' ? 'audio/mpeg' : 'image/png'); };
  const thumb = (id, file) => new Promise((resolve) => {
    const out = path.join(S.FILES, 'thumb', `${id}.webp`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    execFile('ffmpeg', ['-y', '-i', file, '-vf', 'scale=w=min(768\\,iw):h=-2', '-q:v', '80', out], { timeout: 60000 }, (e) => resolve(e || !fs.existsSync(out) ? null : `/dl/thumb/${id}.webp`));
  });

  // KIE's recordInfo gives resultJson as a JSON string ({"resultUrls":[...]}); the adapter passes it through, so the
  // links are read out of it here (the adapter itself is left as it is).
  function normalize(res) {
    const flat = [];
    for (const u of [...(res?.urls || []), res?.url].filter(Boolean)) {
      if (typeof u === 'string' && u.trim().startsWith('{')) { try { const j = JSON.parse(u); flat.push(...(j.resultUrls || j.result_urls || [])); continue; } catch {} }
      flat.push(u);
    }
    const urls = [...new Set(flat)];
    return { ...res, urls, url: urls[0] || null };
  }
  // Clips that failed only because of that string, before this fix, are polled again (their result is paid for).
  for (const t of d().tasks) if (t.state === 'failed' && t.provider_task_id && /^Failed to parse URL from \{/.test(t.fail_msg || '')) { t.state = 'submitted'; t.fail_msg = null; t.finished_at = null; }

  // The poller: asks the provider about every submitted clip, as live's Worker does.
  let polling = false;
  async function pollOnce() {
    if (polling) return; polling = true;
    try {
      for (const t of d().tasks.filter((x) => x.state === 'submitted' && x.provider_task_id)) {
        const adapter = providers[t.route_provider];
        const acct = (ks.accounts[t.route_provider] || []).find((a) => a.id === t.account_id) || ks.ready(t.route_provider)[0];
        if (!adapter?.poll || (!acct && !adapter.keyless)) continue;
        try {
          const res = normalize(await adapter.poll(t.provider_task_id, { key: acct ? { secret: acct.key, ...acct } : { secret: null } }));
          if (res.state === 'success') await finish(t, res);
          else if (Date.now() - Date.parse(t.submitted_at || t.created_at) > GIVE_UP_MS) { t.state = 'failed'; t.fail_msg = 'The model took too long and was stopped'; t.finished_at = S.now(); S.save(); }
        } catch (e) {
          if (adapter.keyless) {
            // Your Google account couldn't make it: send the same clip down the rest of the chain (KIE).
            console.log(`[generate] ${t.route_provider} failed for ${t.id}: ${e.message} -> next route`);
            Object.assign(t, { state: 'queued', provider_task_id: null, skip_providers: [...(t.skip_providers || []), t.route_provider] });
            S.save();
            submitTask(t).catch(() => {});
            continue;
          }
          t.state = 'failed'; t.fail_msg = String(e.message || e).slice(0, 400); t.finished_at = S.now(); S.save();
        }
      }
    } finally { polling = false; }
  }
  setInterval(pollOnce, POLL_MS).unref();

  // ---- routes ----
  r.post('/api/generate', async (ctx) => {
    const req = await ctx.body();
    const { job, tasks } = createJob(req, { source: 'app' });
    ctx.json(201, { job_id: job.id, tasks: tasks.map((t) => areas.dashboard.tile(t)) });
  });
  r.post('/api/tasks/:id/submit', async (ctx) => {
    const t = areas.dashboard.findTask(ctx.params.id);
    ctx.json(200, areas.dashboard.tile(await submitTask(t)));
  });
  r.post('/api/tasks/:id/retry', async (ctx) => {
    const t = areas.dashboard.findTask(ctx.params.id);
    if (t.state !== 'failed') fail(409, 'not_failed', 'Only a failed clip can be tried again');
    Object.assign(t, { state: 'queued', attempt: (t.attempt || 1) + 1, fail_msg: null, finished_at: null, provider_task_id: null, skip_providers: [] });
    S.save();
    ctx.json(200, areas.dashboard.tile(t));
  });

  return { createJob, submitTask, pollOnce, balance, jobOut, ks, router, has, syncKeys };
}
