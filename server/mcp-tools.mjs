// The clone's MCP tools, run against the same local store as the tabs (server/store.mjs + server/api/*).
// Output follows live: one text block, the JSON pretty-printed with 2 spaces, then any sentences, then a
// "Waiting in Create Studio" note while a tab click waits. Shapes come from the live recordings in mcp-capture/.
// Tools that make media (create_batch, regenerate) and render ads (render_ads, fix_ad_captions, adjust_ad,
// get_transcripts) belong to the generation and render phases and say so until those land.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { HttpError } from './http-router.mjs';
import { addReference, pdfText, readFile } from './api/brands.mjs';
import { EXT } from './store.mjs';

export class ToolError extends Error {}
const no = (msg) => { throw new ToolError(msg); };
const j = (o) => JSON.stringify(o, null, 2);

export async function createTools({ S, areas, SITE, ROOT, PORT, keys, data }) {
  const base = `http://127.0.0.1:${PORT}`;
  const planSpec = await import(pathToFileURL(path.join(SITE, 'shared', 'plan-spec.js')).href);
  const MODELS_MOD = await import(pathToFileURL(path.join(SITE, 'shared', 'models.js')).href);
  const { EDIT_STYLES } = await import(pathToFileURL(path.join(SITE, 'shared', 'edit-spec.js')).href);
  const LS = await import(pathToFileURL(path.join(SITE, 'shared', 'launch-spec.js')).href);
  const recipe = JSON.parse(fs.readFileSync(path.join(ROOT, 'mcp-capture', 'probe-start-plan-ugc.txt'), 'utf8')).recipe;
  const editHowTo = JSON.parse(JSON.parse(fs.readFileSync(path.join(ROOT, 'mcp-capture', 'probe-edit-mcp.json'), 'utf8')).show_edit_request.text).how_to;
  const SAVE_PLAN_NEXT = JSON.parse(fs.readFileSync(path.join(ROOT, 'mcp-capture', 'probe-plan-flow.json'), 'utf8')).save_plan.split('\n}\n')[1];
  const CHECK = 'When these finish, check every one before you show it, animate it or edit with it: look_at_clip each one and follow get_quality_check. Name each glitch with the clip and the second, and ask the user before you spend any credits on a redo.';
  const d = () => S.db;
  const { dashboard: dash, plans, edits, swipe, uploader: up, misc, brands, generate: gen } = areas;
  const abs = (u) => (u && u.startsWith('/') ? base + u : u);
  const ago = (t) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'just now' : m === 1 ? '1 minute ago' : m < 60 ? `${m} minutes ago` : `${Math.round(m / 60)} hours ago`; };
  const titleOf = (t) => EDIT_STYLES.find((s) => s.id === t)?.title || null;
  const STEP_LABEL = { plan: 'Plan my ad', voice: 'the voice', cast: 'the characters', frames: 'the start frames', clips: 'the clips', broll: 'the B-roll' };

  // ---- the "Waiting in Create Studio" note ----
  function openAll() {
    const out = [];
    for (const q of d().plan_requests.filter((x) => x.status === 'open')) { const p = d().plans.find((x) => x.id === q.plan_id); if (p && !p.deleted_at) out.push({ at: q.created_at, line: `- Plan tab: "${p.name}", ${STEP_LABEL[q.step] || q.step}, clicked ${ago(q.created_at)}. show_plan_request with request_id ${q.id}.` }); }
    for (const q of d().edit_requests.filter((x) => x.status === 'open')) { const e = d().edits.find((x) => x.id === q.edit_id); if (e && !e.deleted_at) out.push({ at: q.created_at, line: `- Video Editing: "${e.name}", ${q.kind === 'reedit' ? 'Re-edit' : 'Make ads'}, clicked ${ago(q.created_at)}. show_edit_request with request_id ${q.id}.` }); }
    for (const q of d().regen_requests.filter((x) => x.status === 'open')) { const p = d().projects.find((x) => x.id === q.project_id); out.push({ at: q.created_at, line: `- Dashboard: "${p?.name || 'a project'}", Regenerate ${q.label || 'a clip'}, clicked ${ago(q.created_at)}. show_request with request_id ${q.id}.` }); }
    for (const q of d().launch_requests.filter((x) => x.status === 'open')) out.push({ at: q.created_at, line: `- Ad Uploader: ${q.kind === 'refresh' ? 'Refresh lists' : 'Launch Ads'}, clicked ${ago(q.created_at)}. show_launch_request with request_id ${q.id}.` });
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }
  const NO_NOTE = new Set(['wait_for_regen_requests', 'list_regen_requests', 'list_edit_requests', 'list_plan_requests', 'list_launch_requests', 'show_request', 'show_edit_request', 'show_plan_request', 'show_launch_request', 'ask_user']);
  const note = (name) => {
    if (NO_NOTE.has(name)) return '';
    const open = openAll();
    return open.length ? `\nWaiting in Create Studio: the user clicked in their tab and their screen says "Waiting for your AI agent". If you are already carrying one of these out, keep going. Otherwise tell the user you see it and carry it out now, oldest first.\n${open.map((x) => x.line).join('\n')}` : '';
  };

  // ---- shared pieces ----
  const clipItem = (t) => { const tl = dash.tile(t); return { id: t.id, job_id: t.job_id, name: t.label ? (t.redo_n ? `${t.label} r${t.redo_n}` : t.label) : null, label: t.label, redo_n: t.redo_n ?? null, kind: t.kind, model_key: t.model_key, state: t.state, fail_msg: t.fail_msg, aspect_ratio: tl.aspect_ratio, created_at: t.created_at, expired: tl.expired, preview_url: abs(tl.preview_url), download_url: abs(tl.download_url) }; };
  const jobOf = (t) => ({ id: t.job_id, kind: t.kind, model_key: t.model_key, settings: t.settings || {}, prompt_raw: t.prompt_raw ?? t.prompt ?? '', style_id: t.style_id ?? null, batch_size: t.batch_size ?? 1, created_at: t.created_at });
  const refsOf = (t) => ({ refs: (t.reference_ids || []).map((id) => refOut(id)).filter(Boolean), start_ref: t.start_ref_id ? refOut(t.start_ref_id) : null, end_ref: t.end_ref_id ? refOut(t.end_ref_id) : null });
  const refOut = (id) => { const r = d().references.find((x) => x.id === id); return r ? { id: r.id, name: r.name, preview_url: abs(r.url) } : null; };
  // A clip's job as live's GET /api/jobs gives it (its links made absolute for the agent).
  const jobFor = (t) => {
    const job = d().jobs.find((x) => x.id === t.job_id);
    const o = job ? gen.jobOut(job) : { job: jobOf(t), ...refsOf(t) };
    const fix = (r) => r && { ...r, preview_url: abs(r.preview_url) };
    return { job: o.job, refs: (o.refs || []).map(fix), start_ref: fix(o.start_ref), end_ref: fix(o.end_ref) };
  };
  const findTask = (id) => d().tasks.find((t) => t.id === id) || no('That clip was not found');
  const projectOf = (id) => d().projects.find((p) => p.id === id && !p.deleted_at) || no('That project was not found');

  function planRequestOut(q) {
    const p = d().plans.find((x) => x.id === q.plan_id);
    const pr = p.project_id ? d().projects.find((x) => x.id === p.project_id) : null;
    const v = plans.planOut(p);
    const reqOut = { id: q.id, plan_id: p.id, step: q.step, note: q.note, models: q.models, estimate: q.estimate, created_at: q.created_at, ...(q.auto ? { auto: q.auto } : {}) };
    const done = Object.fromEntries(Object.entries(plans.STEP_COLUMN).map(([s, col]) => [s, p[col] || null]));
    const out = {
      request: reqOut,
      plan: {
        name: p.name, kind: p.kind, ad_type: p.ad_type, ad_type_title: titleOf(p.ad_type), brief: p.brief, make: p.make, places: p.places, speech: p.speech, hooks: p.hooks,
        product_ref_id: p.product_ref_id, brand: v.brand, project: pr ? { id: pr.id, name: pr.name } : null, plan: p.plan, reuse: p.reuse,
        script: { name: p.script_name, text: p.script_text, truncated: false, pending: false }, characters: plans.savedChars().filter((c) => (p.character_ids || []).includes(c.id)).map(plans.charOut),
        voice_uploads: v.voice_uploads.map((x) => ({ ...x, url: abs(x.url) })), reference_ad: p.reference_ad && { ...p.reference_ad, url: abs(p.reference_ad.url) },
        steps: plans.planSteps(p), done,
        ...(p.project_id && q.step === 'plan' && p.project_adopted_at ? { project_clips: d().tasks.filter((t) => t.project_id === p.project_id && t.state === 'success').map(clipItem) } : {}),
      },
      recipe,
    };
    return out;
  }
  function editRequestOut(q) {
    const e = d().edits.find((x) => x.id === q.edit_id);
    const assets = edits.assetsOf(e);
    const o = q.output_id ? d().edit_outputs.find((x) => x.id === q.output_id) : null;
    return {
      request: { id: q.id, kind: q.kind, note: q.note, looks: q.looks, created_at: q.created_at },
      project: { id: e.id, name: e.name },
      ...(e.plan_id ? { plan: planBrief(e.plan_id) } : {}),
      bin: assets.filter((a) => a.kind !== 'script').map((a) => ({ name: a.name, kind: a.kind, source: a.source, filename: a.filename, duration_s: a.duration_s ?? null, transcribed: Boolean(a.transcript), expired: edits.expired(a) })),
      scripts: assets.filter((a) => a.kind === 'script').map((a) => ({ name: a.name, text: a.text || '' })),
      output: o ? { id: o.id, name: o.name, spec: o.spec, notes: o.notes || [] } : null,
      ads_so_far: edits.outputsOf(e).map((x) => ({ id: x.id, name: x.name, version: x.version, state: x.state })),
      how_to: editHowTo,
    };
  }
  const planBrief = (id) => { const p = d().plans.find((x) => x.id === id); return p ? { id: p.id, name: p.name, ad_type: p.ad_type, script: p.script_text, voice: p.plan?.voice || null, plan: p.plan } : null; };
  function launchRequestOut(q) {
    if (q.kind === 'refresh') return { request: { id: q.id, kind: 'refresh', created_at: q.created_at }, recipe: REFRESH_RECIPE };
    const l = d().launches.find((x) => x.id === q.id);
    const ads = d().launch_ads.filter((a) => a.launch_id === l.id).sort((a, b) => a.order - b.order);
    const account = LS.findAccount(d().uploader.snapshot, l.plan.ad_account_id);
    const built = LS.buildLaunch({ plan: l.plan, settings: d().uploader.settings[l.plan.ad_account_id] || LS.defaultSettings(), ads: ads.map((a) => ({ ...up.adOut(a), url: abs(a.url) })), account, campaignId: l.meta_campaign_id, adSetIds: l.ad_set_ids || {} });
    return { request: { id: l.id, kind: 'launch', status: l.status, created_at: l.created_at }, ads: ads.map((a) => ({ id: a.id, name: a.name, state: a.state, meta_ad_id: a.meta_ad_id || null, reason: a.reason || null })), build: built, recipe: LAUNCH_RECIPE, tell_user: LS.DRAFTS_LINE };
  }
  const REFRESH_RECIPE = 'Carry out one Refresh lists click from the Ad Uploader. With Meta\'s connector, read the ad accounts the user can use and, for each, its Pages, Instagram accounts, pixels, custom audiences and active campaigns with their active ad sets. Send names and ids only, never a token, with save_meta_snapshot; it closes this request. If Meta\'s connector is not added or not logged in, dismiss_launch_request with a reason that says so.';
  const LAUNCH_RECIPE = `Carry out one Launch Ads batch exactly as build says, with Meta's connector, and add nothing to it. Make the campaign when build.campaign is new and save its id at once with save_launch_ids; make each new ad set the same way. Then for each ad in order: report_launch_ad state working, upload its media from its url, make the creative and the ad as a draft (status PAUSED, never ACTIVE), then report_launch_ad state staged with meta_ad_id, or failed with a reason the user can act on. Never publish. When every ad is staged or failed, finish_launch_request with a one sentence summary and pass on its tell_user. ${LS.IF_ASKED}`;

  function waitingLists() {
    return {
      items: d().regen_requests.filter((q) => q.status === 'open').map((q) => ({ id: q.id, task_id: q.task_id, note: q.note, created_at: q.created_at, label: q.label, project_id: q.project_id })),
      edit_requests: d().edit_requests.filter((q) => q.status === 'open').map((q) => { const e = d().edits.find((x) => x.id === q.edit_id); return { id: q.id, kind: q.kind, edit_id: q.edit_id, project: e?.name, note: q.note, looks: q.looks, ad: q.output_id, created_at: q.created_at }; }),
      launch_requests: d().launch_requests.filter((q) => q.status === 'open').map((q) => ({ id: q.id, kind: q.kind, created_at: q.created_at })),
      plan_requests: d().plan_requests.filter((q) => q.status === 'open').map((q) => { const p = d().plans.find((x) => x.id === q.plan_id); return { id: q.id, plan_id: q.plan_id, plan: p?.name, step: q.step, note: q.note, created_at: q.created_at }; }),
    };
  }

  // A small JPEG grid of frames (or the image itself, scaled) for look_at_clip, made with ffmpeg.
  function frameGrid(file, kind, frames = 6, from = 0, to = null) {
    return new Promise((resolve, reject) => {
      execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file], { timeout: 20000 }, (e, out) => {
        if (e) return reject(new ToolError('That file could not be read'));
        const info = JSON.parse(out);
        const w = info.streams?.[0]?.width; const h = info.streams?.[0]?.height; const dur = Number(info.format?.duration) || 0;
        const tmp = path.join(S.FILES, 'tmp'); fs.mkdirSync(tmp, { recursive: true });
        const outFile = path.join(tmp, `${S.uuid()}.jpg`);
        let args; let times = [];
        if (kind !== 'video') args = ['-y', '-i', file, '-vf', 'scale=w=min(1568\\,iw):h=-2', '-frames:v', '1', '-q:v', '4', outFile];
        else {
          const n = Math.max(1, Math.min(12, frames)); const a = Math.max(0, from); const b = Math.min(dur || a + 1, to ?? dur);
          times = Array.from({ length: n }, (_, i) => Math.round((a + (n === 1 ? 0 : (i * (b - a - 0.1)) / (n - 1))) * 100) / 100);
          const cols = n <= 2 ? n : n <= 4 ? 2 : n <= 9 ? 3 : 4; const rows = Math.ceil(n / cols);
          // The first frame has no prev_pts, so it is picked by number; -map keeps a cover or poster stream out.
          // (ffmpeg 7+ dropped -vsync; -fps_mode passthrough is its replacement.)
          const sel = times.map((t, i) => (i === 0 && t === 0 ? 'eq(n\\,0)' : `lt(prev_pts*TB\\,${t})*gte(pts*TB\\,${t})`)).join('+');
          args = ['-y', '-i', file, '-map', '0:v:0', '-vf', `select='${sel}',scale=w=${Math.round(1568 / cols)}:h=-2,tile=${cols}x${rows}`, '-frames:v', '1', '-fps_mode', 'passthrough', '-q:v', '4', outFile];
          info.grid = [cols, rows];
        }
        execFile('ffmpeg', args, { timeout: 60000 }, (e2) => {
          if (e2 || !fs.existsSync(outFile)) return reject(new ToolError('The frames could not be read from that clip'));
          const buf = fs.readFileSync(outFile); fs.rmSync(outFile, { force: true });
          resolve({ buf, meta: { width: w, height: h, duration_s: dur ? Math.round(dur * 100) / 100 : null, times_s: times, grid: info.grid || [1, 1] } });
        });
      });
    });
  }

  // ---- the tools ----
  const T = {};
  // setup and account
  T.get_setup_status = () => {
    const k = keys(); const ready = Boolean(k.kie);
    return { subscription: { status: 'trialing', paid: true, manage_url: null }, keys: { kie_saved: Boolean(k.kie), openai_saved: Boolean(k.openai), elevenlabs_saved: Boolean(k.elevenlabs), kie_last4: k.kie ? k.kie.slice(-4) : null, openai_last4: k.openai ? k.openai.slice(-4) : null, elevenlabs_last4: k.elevenlabs ? k.elevenlabs.slice(-4) : null },
      settings_url: `${base}/app`, settings_note: 'Open Create Studio, click your initial in the top right corner, then API keys.', keys_guide_url: `${base}/keys-guide.html`,
      next_step: ready ? 'Setup is done: the KIE key is saved. Ask what the user wants to make.' : 'Ask the customer to add their KIE key under API keys, following keys_guide_url section 1. It is the only key Create Studio needs. Never ask them to paste a key into the chat.', ready, plan: 'pro', ads: null, in_house: false };
  };
  T.get_balance = async () => (await (await fetch(`${base}/api/balance`)).json());
  T.ask_user = ({ questions }) => { const qs = (Array.isArray(questions) ? questions : [questions]).filter(Boolean).map(String); if (!qs.length) no('Send the questions you are about to ask'); misc.ask(qs); return { json: { shown: true, questions: qs.length, asked_at: d().asked_at, next: 'Now ask the user these questions in chat, and wait for their answers.' } }; };

  // Dashboard and clips
  T.list_projects = () => ({ items: d().projects.filter((p) => !p.deleted_at).sort((a, b) => b.last_at.localeCompare(a.last_at)).map((p) => { const r = dash.projectRow(p); return { id: r.id, name: r.name, created_at: r.created_at, last_at: r.last_at, first_count: r.first_count, redo_count: r.redo_count, pending_count: r.pending_count, waiting_count: r.waiting_count }; }) });
  T.list_clips = ({ project_id, page = 'main' }) => { const p = projectOf(project_id); const ts = d().tasks.filter((t) => t.project_id === p.id && !t.hidden_at && (page === 'redos' ? t.redo_n : !t.redo_n)); return { project: { id: p.id, name: p.name }, items: ts.map(clipItem) }; };
  T.get_clip = ({ task_id }) => { const t = findTask(task_id); return { task_id: t.id, state: t.state, ...jobFor(t) }; };
  T.get_download_links = ({ task_ids = [] }) => ({ links: task_ids.map((id) => d().tasks.find((t) => t.id === id)).filter((t) => t && t.state === 'success').map((t) => ({ id: t.id, name: clipItem(t).name || t.kind, url: abs(dash.tile(t).download_url) })) });
  T.hide_clip = ({ task_id }) => { const t = findTask(task_id); t.hidden_at = S.now(); S.save(); return { id: t.id, hidden: true }; };
  T.unhide_clip = ({ task_id }) => { const t = findTask(task_id); t.hidden_at = null; S.save(); return { id: t.id, hidden: false }; };
  T.delete_project = ({ project_id }) => { const p = projectOf(project_id); p.deleted_at = S.now(); for (const q of d().regen_requests) if (q.project_id === p.id && q.status === 'open') { q.status = 'dismissed'; q.reason = 'The project was deleted'; q.closed_at = S.now(); } S.save(); return { id: p.id, status: 'deleted' }; };
  T.restore_project = ({ project_id }) => { const p = d().projects.find((x) => x.id === project_id) || no('That project was not found'); p.deleted_at = null; S.save(); return { id: p.id, status: 'restored' }; };
  T.list_regen_requests = () => ({ items: waitingLists().items });
  T.show_request = ({ request_id }) => {
    const q = d().regen_requests.find((x) => x.id === request_id) || no('That request was not found');
    const t = findTask(q.task_id); const p = d().projects.find((x) => x.id === t.project_id);
    return { request: { id: q.id, task_id: t.id, note: q.note, created_at: q.created_at, kind: t.kind, job_id: t.job_id, model_key: t.model_key, project_id: t.project_id, project_name: p?.name || null, label: t.label, redo_n: t.redo_n ?? null }, ...jobFor(t) };
  };
  T.request_regenerate = ({ task_id, note = '' }) => { const q = dash.requestRegen(findTask(task_id), note); return { request: { id: q.id, task_id: q.task_id, note: q.note, status: q.status, created_at: q.created_at } }; };
  T.dismiss_request = ({ request_id, reason }) => { const q = d().regen_requests.find((x) => x.id === request_id) || no('That request was not found'); if (q.status !== 'open') no('That request is already closed'); q.status = 'dismissed'; q.reason = String(reason || '').slice(0, 400); q.closed_at = S.now(); S.save(); return { id: q.id, status: 'dismissed' }; };
  // Ready media: clips and ads that finished since the agent first watched, not yet acknowledged.
  function readyMedia() {
    const db = d();
    if (!db.media_watch_since) { db.media_watch_since = S.now(); S.save(); }
    const since = db.media_watch_since; const acked = new Set(db.media_acked || []);
    const out = [];
    for (const t of db.tasks) if (t.finished_at && t.finished_at > since && !acked.has(t.id) && ['success', 'failed'].includes(t.state)) out.push({ id: t.id, type: 'clip', kind: t.kind, name: clipItem(t).name, state: t.state, project_id: t.project_id, finished_at: t.finished_at });
    for (const o of db.edit_outputs || []) if (o.finished_at && o.finished_at > since && !acked.has(o.id) && ['success', 'failed'].includes(o.state)) out.push({ id: o.id, type: 'ad', kind: 'video', name: o.name, state: o.state, edit_id: o.edit_id, finished_at: o.finished_at });
    return out.sort((a, b) => a.finished_at.localeCompare(b.finished_at));
  }
  T.acknowledge_ready_media = ({ ids = [] }) => {
    const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean);
    if (!list.length) no('Send the ids of the ready media you handled');
    const db = d(); db.media_acked = [...new Set([...(db.media_acked || []), ...list])].slice(-5000); S.save();
    return { acknowledged: list.length, ready_left: readyMedia().length };
  };
  T.list_models = () => {
    const M = MODELS_MOD.MODELS;
    const row = (k) => { const m = M[k]; return m && { key: k, label: m.label, kind: m.kind, provider: m.provider, ratios: m.ratios, resolutions: m.resolutions || null, durations: m.durations || null, max_refs: m.maxRefs ?? null, defaults: m.defaults || {} }; };
    return { image: MODELS_MOD.IMAGE_MODEL_KEYS.map(row).filter(Boolean), video: MODELS_MOD.VIDEO_MODEL_KEYS.map(row).filter(Boolean), audio: (MODELS_MOD.AUDIO_MODEL_KEYS || []).map(row).filter(Boolean), defaults: { image: MODELS_MOD.DEFAULT_IMAGE_MODEL, video: MODELS_MOD.DEFAULT_VIDEO_MODEL, song: MODELS_MOD.DEFAULT_SONG_MODEL, voice: MODELS_MOD.DEFAULT_VOICE_MODEL } };
  };
  // Rendr's agent guide: one session_watch call held open (no timeout_seconds), known_request_ids for requests the agent is
  // already handling, and ready media (finished clips and ads) acknowledged with acknowledge_ready_media.
  T.wait_for_regen_requests = async ({ timeout_seconds = 0, session_watch = false, known_request_ids = [] }) => {
    misc.polled();
    const known = new Set(Array.isArray(known_request_ids) ? known_request_ids.map(String) : []);
    const secs = session_watch && !timeout_seconds ? 55 : Number(timeout_seconds) || 0;
    const until = Date.now() + Math.max(0, Math.min(55, secs)) * 1000;
    const fresh = (w) => ({ items: w.items.filter((q) => !known.has(q.id)), edit_requests: w.edit_requests.filter((q) => !known.has(q.id)), launch_requests: w.launch_requests.filter((q) => !known.has(q.id)), plan_requests: w.plan_requests.filter((q) => !known.has(q.id)) });
    for (;;) {
      if (session_watch) misc.polled();
      const all = waitingLists(); const w = fresh(all); const ready = session_watch ? readyMedia() : [];
      if (w.items.length || w.edit_requests.length || w.launch_requests.length || w.plan_requests.length || ready.length) return { ...all, ...(session_watch ? { ready_media: ready } : {}), timed_out: false };
      if (Date.now() >= until) return { ...all, ...(session_watch ? { ready_media: [] } : {}), timed_out: true };
      await new Promise((r) => setTimeout(r, 1000));
    }
  };
  T.look_at_clip = async ({ task_id, output_id, ref_id, plan_id, broll_id, frames = 6, from_s = 0, to_s = null }) => {
    let url; let kind; let name;
    if (task_id) { const t = findTask(task_id); if (t.state !== 'success') no('That clip is not finished'); url = t.url; kind = t.kind; name = clipItem(t).name || t.kind; }
    else if (output_id) { const o = edits.findOutput(output_id); url = o.url; kind = 'video'; name = o.name; }
    else if (ref_id) { const r = d().references.find((x) => x.id === ref_id) || no('That image was not found'); url = r.url; kind = 'image'; name = r.name; }
    else if (plan_id) { const p = plans.find(plan_id); if (!p.reference_ad) no('That plan has no reference ad'); url = p.reference_ad.url; kind = p.reference_ad.kind; name = p.reference_ad.name; }
    else if (broll_id) { const b = d().brand_broll.find((x) => x.broll_id === broll_id) || no('That clip was not found'); url = b.url; kind = 'video'; name = b.name; }
    else no('Send one of task_id (a clip), output_id (a finished ad), plan_id (a plan\'s reference ad), ref_id (an uploaded photo) or broll_id (a brand\'s B-roll clip)');
    if (kind === 'audio') no('That clip is audio, so there is nothing to look at');
    const file = S.filePath(url) || no('That file is gone');
    const { buf, meta } = await frameGrid(file, kind, Number(frames) || 6, Number(from_s) || 0, to_s == null ? null : Number(to_s));
    return { content: [{ type: 'image', data: buf.toString('base64'), mimeType: 'image/jpeg' }, { type: 'text', text: JSON.stringify({ name, kind, width: meta.width, height: meta.height, duration_s: meta.duration_s, times_s: meta.times_s, grid: meta.grid, shown: [1568, Math.round(1568 * (meta.height || 1) / (meta.width || 1))] }) }] };
  };

  // references and outside clips
  T.add_reference_from_url = async ({ url }) => {
    if (!/^https?:\/\//.test(String(url || ''))) no('Send an http or https link to a PNG, JPG or WEBP image');
    const r = await fetch(url).catch(() => no('That link could not be reached'));
    if (!r.ok) no(`That link answered ${r.status}`);
    const type = String(r.headers.get('content-type') || '').split(';')[0];
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) no('That link is not a PNG, JPG or WEBP image');
    const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 30 * 1024 * 1024) no('The image is over 30 MB');
    const ref = addReference(S, { buf, type, name: url.split('/').pop().split('?')[0] || 'image', source: 'url' });
    return { ref_id: ref.id, mime: type, bytes: buf.length };
  };
  T.add_reference_from_clip = ({ clip_id, plan_id, at_s }) => {
    if (clip_id) {
      const t = findTask(clip_id); if (t.kind !== 'image' || t.state !== 'success') no('Send a finished image clip');
      const file = S.filePath(t.url) || no('That clip\'s file is gone');
      const buf = fs.readFileSync(file); const type = t.content_type || 'image/png';
      const ref = addReference(S, { buf, type, name: `${clipItem(t).name || 'clip'}.${EXT[type] || 'png'}`, source: 'clip' });
      return { ref_id: ref.id, mime: type, bytes: buf.length };
    }
    if (plan_id) {
      const p = plans.find(plan_id); const ra = p.reference_ad || no('That plan has no winning ad yet');
      if (ra.kind === 'image') return { ref_id: ra.ref_id, mime: 'image/png', bytes: ra.bytes };
      return new Promise((resolve, reject) => {
        const out = path.join(S.FILES, 'tmp', `${S.uuid()}.png`); fs.mkdirSync(path.dirname(out), { recursive: true });
        execFile('ffmpeg', ['-y', '-ss', String(Number(at_s) || 0), '-i', S.filePath(ra.url), '-frames:v', '1', out], { timeout: 30000 }, (e) => {
          if (e || !fs.existsSync(out)) return reject(new ToolError('That second could not be read from the ad'));
          const buf = fs.readFileSync(out); fs.rmSync(out, { force: true });
          const ref = addReference(S, { buf, type: 'image/png', name: `winning ad at ${at_s || 0}s.png`, source: 'plan' });
          resolve({ ref_id: ref.id, mime: 'image/png', bytes: buf.length });
        });
      });
    }
    no('Send clip_id, or plan_id with at_s');
  };
  T.add_clip_from_url = async ({ url, project, label, made_with = null, prompt = null, again = false }) => {
    const r = await fetch(url).catch(() => no('That link could not be reached'));
    if (!r.ok) no(`That link answered ${r.status}`);
    const type = String(r.headers.get('content-type') || '').split(';')[0];
    const kind = type.startsWith('video/') ? 'video' : type.startsWith('image/') ? 'image' : no('That link is not an image or a video');
    const p = dash.createProject(project);
    if (!again && d().tasks.some((t) => t.project_id === p.id && !t.redo_n && String(t.label).toLowerCase() === String(label).toLowerCase())) no(`${label} is already in ${p.name}. Pass again: true to add another take`);
    const buf = Buffer.from(await r.arrayBuffer());
    const id = S.uuid(); const fileUrl = S.putFile('out', id, EXT[type] || (kind === 'video' ? 'mp4' : 'png'), buf);
    const t = dash.addTask({ id, job_id: S.uuid(), project_id: p.id, label: String(label).trim(), kind, state: 'success', model_key: 'imported', provider: made_with || 'import', url: fileUrl, content_type: type, imported: true, made_with, prompt_raw: prompt, source: 'mcp', finished_at: S.now(), credits_consumed: 0, estimated_credits: 0 });
    return { project: p.name, clip: clipItem(t) };
  };

  // uploads: a local page where the user drops files (upload_file), then list_uploads / use_upload
  // upload_file: live's answer word for word (mcp-capture/live-upload_file.json) with the clone's own link in it.
  const LIVE_UPLOAD = JSON.parse(fs.readFileSync(path.join(ROOT, 'mcp-capture', 'live-upload_file.json'), 'utf8'));
  T.upload_file = () => {
    const tok = S.uuid().replace(/-/g, ''); (d().upload_links ||= {})[tok] = Date.now() + 2 * 3600000; S.save();
    const url = `${base}/api/upload/${tok}`;
    const swap = (v) => (typeof v === 'string' ? v.split(LIVE_UPLOAD.upload_url).join(url) : v);
    return Object.fromEntries(Object.entries(LIVE_UPLOAD).map(([k, v]) => [k, Array.isArray(v) ? v : swap(v)]));
  };
  T.upload_reference = T.upload_file;
  const DAY = 86400000;
  const when = (u) => ({ uploaded_at: u.created_at, deletes_at: new Date(Date.parse(u.created_at) + 30 * DAY).toISOString(), deletes_in_days: Math.max(0, 30 - Math.floor((Date.now() - Date.parse(u.created_at)) / DAY)) });
  T.list_uploads = () => {
    const ups = d().uploads.filter((u) => !u.deleted_at).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const items = ups.filter((u) => u.ref_id).map((u) => ({ ref_id: u.ref_id, file_name: u.name, ...when(u) }));
    const files = ups.filter((u) => !u.ref_id).map((u) => ({ file_id: u.id, file_name: u.name, kind: u.kind || u.mime.split('/')[0], type: u.mime, bytes: u.bytes, ...when(u) }));
    return ups.length ? { items, files, note: 'Uploads are deleted 30 days after upload. Before you use one with deletes_in_days of 7 or less, tell the user it will be deleted on deletes_at and that they can upload it again.' }
      : { items: [], files: [], note: 'No uploads yet. Call upload_file and give the user the link.' };
  };
  T.use_upload = ({ to, file_id, ref_id, plan_id, edit_id, swipe_file_id, part, ad_set_key }) => {
    const u = file_id ? d().uploads.find((x) => x.id === file_id) : d().uploads.find((x) => x.ref_id === ref_id);
    if (!u) no('That upload was not found. list_uploads has the ids');
    const buf = fs.readFileSync(S.filePath(u.url) || no('That upload is gone'));
    if (to === 'plan_reference_ad') { const p = plans.find(plan_id); plans.setReference(p, buf, u.mime, u.name); return { placed: true, plan_id: p.id, reference_ad: p.reference_ad }; }
    if (to === 'plan_script') { const p = plans.find(plan_id); plans.setScript(p, u.mime === 'application/pdf' ? pdfText(buf) : buf.toString('utf8'), u.name); S.save(); return { placed: true, plan_id: p.id, chars: p.script_text.length }; }
    if (to === 'plan_voiceover') { const p = plans.find(plan_id); p.voice_uploads = p.voice_uploads.filter((v) => v.part !== (part || 'VO')); p.voice_uploads.push({ part: part || 'VO', name: u.name, bytes: u.bytes, url: u.url }); S.save(); return { placed: true, plan_id: p.id, part: part || 'VO' }; }
    if (to === 'edit_bin') { const e = edits.find(edit_id); const a = edits.addAsset(e, { buf, mime: u.mime, filename: u.name }); return { placed: true, to, file_name: u.name, bin_name: a.name }; }
    if (to === 'ad_draft') return { placed: true, ad: up.adOut(up.addAd({ buf, mime: u.mime, filename: u.name, ad_set_key })) };
    if (to === 'swipe_file') { const f = swipe.findFolder(swipe_file_id); return { placed: true, ad: swipe.adOut(swipe.addAd(f, { buf, type: u.mime, name: u.name })) }; }
    no('to must be plan_reference_ad, plan_script, plan_voiceover, edit_bin, ad_draft or swipe_file');
  };

  // brands and characters
  T.get_brand = ({ brand_id, file_id, from = 0 }) => {
    if (!brand_id) {
      const items = d().brands.map((b) => ({ id: b.id, name: b.name, files: d().brand_files.filter((f) => f.brand_id === b.id).length, product_photos: d().brand_photos.filter((p) => p.brand_id === b.id).length, broll: d().brand_broll.filter((x) => x.brand_id === b.id).length }));
      return items.length ? { brands: items } : { brands: [], none_tip: 'The user has no brands yet. They can set one up in the Brands tab of Create Studio: their products, customers, avatars, angles and offer, and a product photo.' };
    }
    const b = d().brands.find((x) => x.id === brand_id) || no('That brand was not found');
    if (file_id) { const f = d().brand_files.find((x) => x.id === file_id && x.brand_id === b.id) || no('That file was not found'); return readFile(f, Number(from) || 0); }
    return { brand: { id: b.id, name: b.name }, files: d().brand_files.filter((f) => f.brand_id === b.id).map((f) => ({ file_id: f.id, name: f.name, kind: f.kind, chars: f.chars })), product_photos: d().brand_photos.filter((p) => p.brand_id === b.id).map((p) => ({ ref_id: p.ref_id, name: p.name, preview_url: abs(p.url) })), broll: d().brand_broll.filter((x) => x.brand_id === b.id).map((x) => ({ broll_id: x.broll_id, name: x.name, preview_url: abs(x.url) })), next: 'Read each file with get_brand file_id, from 0, following next_from until it is null.' };
  };
  T.list_characters = () => ({ items: plans.savedChars().map((c) => ({ ...plans.charOut(c), preview_url: abs(c.url) })) });
  T.save_character = ({ plan_id, key }) => plans.saveCharacter(plans.find(plan_id), key);
  T.delete_character = ({ ref_id }) => { const c = plans.savedChars().find((x) => x.id === ref_id) || no('That character was not found'); c.deleted_at = S.now(); S.save(); return { id: c.id, deleted: true }; };

  // Plan tab
  T.list_plans = () => ({ items: d().plans.filter((p) => !p.deleted_at).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map((p) => ({ id: p.id, name: p.name, ad_type: p.ad_type, steps: plans.planSteps(p), stage: plans.planStage(p), waiting: Boolean(plans.openRequest(p)), updated_at: p.updated_at })) });
  T.show_plan = ({ plan_id }) => {
    const p = plans.find(plan_id); const v = plans.view(p);
    const stage = v.stage; const pr = p.project_id ? d().projects.find((x) => x.id === p.project_id) : null;
    let next = null;
    if (p.plan_at && stage !== 'done' && stage !== 'plan' && stage !== 'script') {
      const models = stage === 'voice' ? (p.plan?.voice?.kind === 'song' ? planSpec.SONG_DEFAULT : planSpec.VOICE_DEFAULT) : ['clips', 'broll'].includes(stage) ? planSpec.VIDEO_DEFAULT(p) : planSpec.IMAGE_DEFAULT(stage, Boolean(keys().openai), p);
      const m = planSpec.checkModels(stage, models, p);
      next = { step: stage, labels: plans.stepItems(p, stage), models: m.ok ? m.value : models, estimate: m.ok ? planSpec.stepEstimate(p, stage, m.value) : null };
    }
    const made = Object.fromEntries(Object.entries(v.tiles).filter(([, t]) => t.state === 'success').map(([k, t]) => [k, { task_id: t.id, kind: t.kind, preview_url: abs(t.preview_url) }]));
    return {
      plan: { id: p.id, name: p.name, ad_type: p.ad_type, brief: p.brief, make: p.make, places: p.places, speech: p.speech, hooks: p.hooks, has_script: Boolean(p.script_at), script_pending: false, product_ref_id: p.product_ref_id, has_reference_ad: Boolean(p.reference_ad), kind: p.kind, character_ids: p.character_ids, project: pr ? { id: pr.id, name: pr.name } : null, uses_existing_project: Boolean(p.project_adopted_at), reuse: p.reuse, video_model: p.video_model, voice_uploads: p.voice_uploads.map((x) => ({ part: x.part, name: x.name })), plan: p.plan },
      steps: v.steps, stage, open_request: v.request, last_request: v.last_request, next_step: next, made, saved_characters: v.characters,
    };
  };
  T.list_plan_requests = () => ({ items: d().plan_requests.filter((q) => q.status === 'open').map((q) => { const p = d().plans.find((x) => x.id === q.plan_id); return { id: q.id, plan_id: q.plan_id, plan: p?.name, step: q.step, note: q.note, created_at: q.created_at }; }) });
  T.show_plan_request = ({ request_id }) => planRequestOut(d().plan_requests.find((x) => x.id === request_id && x.status === 'open') || no('That request was not found or is closed'));
  T.start_plan = (a) => {
    if (!a.swipe && !a.no_brand && !a.brand_id && d().brands.length) no('Ask the user which of their brands this ad is for (get_brand lists them), then pass brand_id, or no_brand: true when it is for none');
    if (a.swipe && !a.brand_id) no('A swipe needs a brand: ask which of their brands it is for and pass brand_id');
    const p = plans.newPlan({ name: a.name, kind: a.swipe ? 'swipe' : 'plan' });
    try {
      plans.applyPage1(p, { ad_type: a.ad_type ?? null, brief: a.brief ?? '', make: a.make ?? null, places: a.places ?? null, speech: a.speech ?? null, hooks: a.hooks ?? 1, angle: a.angle ?? '', avatar: a.avatar ?? '', use_brand_broll: a.use_brand_broll ?? null, brand_id: a.brand_id ?? null, character_ids: a.character_ids ?? [], source_url: a.source_url ?? null });
      if (a.product_ref_id) { if (!d().references.some((r) => r.id === a.product_ref_id)) no('That product photo was not found'); p.product_ref_id = a.product_ref_id; }
      if (a.project_id) plans.setProject(p, a.project_id);
      if (a.script) plans.setScript(p, a.script);
      S.save();
      if (a.hold || a.swipe) {
        return { json: { held: true, plan_id: p.id, name: p.name, has_script: Boolean(p.script_at), next: a.swipe ? 'Add the winning ad: upload_file, then use_upload with to plan_reference_ad. Then call request_plan_step with step plan.' : 'Add the files with upload_file, then call request_plan_step with step plan.', ...(d().brands.length ? {} : { brand_tip: 'Tell the user they can set up a brand once in the Brands tab (their products, customers, angles and a product photo) and every plan after uses it.' }), open_in_tab: `${base}/app#plan/${p.id}` } };
      }
      const q = plans.openStep(p, 'plan');
      return planRequestOut(q);
    } catch (e) { p.deleted_at = S.now(); S.save(); throw e; }
  };
  T.request_plan_step = ({ plan_id, step, note = '', models = null }) => {
    const p = plans.find(plan_id);
    let m = models;
    if (!m && step !== 'plan') m = step === 'voice' ? (p.plan?.voice?.kind === 'song' ? planSpec.SONG_DEFAULT : planSpec.VOICE_DEFAULT) : ['clips', 'broll'].includes(step) ? planSpec.VIDEO_DEFAULT(p) : planSpec.IMAGE_DEFAULT(step, Boolean(keys().openai), p);
    return planRequestOut(plans.openStep(p, step, { models: m, note }));
  };
  T.save_plan = ({ request_id, plan, ad_type, script }) => {
    const q = d().plan_requests.find((x) => x.id === request_id) || no('That request was not found');
    if (q.status !== 'open') no('That request is already closed');
    if (q.step !== 'plan') no('save_plan is only for the plan step');
    const p = plans.find(q.plan_id);
    if (ad_type) plans.applyPage1(p, { ad_type });
    if (script) plans.setScript(p, script);
    const c = plans.checkPlan(plan, p);
    if (!c.ok) no(c.error);
    p.plan = c.value; p.plan_at = S.now();
    for (const col of ['voice_done_at', 'cast_done_at', 'frames_done_at', 'clips_done_at', 'broll_done_at']) p[col] = null;
    plans.closeRequest(q, 'done');
    p.updated_at = S.now(); S.save();
    return { text: `${j({ request_id: q.id, plan_id: p.id, steps: plans.planSteps(p), stage: plans.planStage(p) })}\n${SAVE_PLAN_NEXT}` };
  };
  T.finish_plan_step = ({ request_id, left_as_is = [] }) => {
    const q = d().plan_requests.find((x) => x.id === request_id) || no('That request was not found');
    if (q.status !== 'open') no('That request is already closed');
    if (q.step === 'plan') no('Send the plan with save_plan');
    const p = plans.find(q.plan_id);
    const tiles = plans.tilesOf(p);
    const skip = new Set((left_as_is || []).map((x) => String(x).toLowerCase()));
    const missing = plans.stepItems(p, q.step).filter((k) => !skip.has(k.toLowerCase()) && tiles[k]?.state !== 'success' && !(p.reuse || {})[k]);
    if (missing.length) no(`These labels have no finished clip in ${d().projects.find((x) => x.id === p.project_id)?.name || 'the project'} yet: ${missing.join(', ')}`);
    p[plans.STEP_COLUMN[q.step]] = S.now();
    plans.closeRequest(q, 'done');
    let autoNext = null;
    if (q.auto) {
      const rest = planSpec.autoSteps(p);
      if (rest.length) { const s = rest[0]; const nq = plans.openStep(p, s, { models: q.auto.models[s] || q.auto.models.clips, auto: q.auto }); autoNext = { request_id: nq.id, step: s }; }
    }
    p.updated_at = S.now(); S.save();
    return { request_id: q.id, plan_id: p.id, step: q.step, stage: plans.planStage(p), ...(autoNext ? { auto_next: autoNext } : {}) };
  };
  T.dismiss_plan_request = ({ request_id, reason }) => { const q = d().plan_requests.find((x) => x.id === request_id) || no('That request was not found'); if (q.status !== 'open') no('That request is already closed'); plans.closeRequest(q, 'dismissed', String(reason || '').slice(0, 400)); return { id: q.id, status: 'dismissed' }; };
  T.set_plan_project = ({ plan_id, project_id }) => { const p = plans.find(plan_id); plans.setProject(p, project_id); S.save(); return { plan_id: p.id, project: p.project_id ? { id: p.project_id, name: d().projects.find((x) => x.id === p.project_id)?.name } : null }; };
  T.use_clip_in_plan = ({ plan_id, key, task_id }) => {
    const p = plans.find(plan_id); if (!p.plan_at) no('Save the plan first');
    const t = findTask(task_id); if (t.state !== 'success') no('That clip is not finished');
    const labels = ['voice', 'cast', 'frames', 'clips', 'broll'].flatMap((s) => plans.stepItems(p, s));
    if (!labels.some((l) => l.toLowerCase() === String(key).toLowerCase())) no(`This plan has no label ${key}`);
    const pr = p.project_id ? d().projects.find((x) => x.id === p.project_id) : dash.findProject(dash.createProject(p.name).id);
    p.project_id = pr.id;
    if (t.project_id !== pr.id || String(t.label).toLowerCase() !== String(key).toLowerCase()) dash.addTask({ ...t, id: S.uuid(), project_id: pr.id, label: key, redo_n: null, source: 'plan', created_at: S.now(), hidden_at: null });
    p.reuse = { ...(p.reuse || {}), [key]: task_id }; p.updated_at = S.now(); S.save();
    return { plan_id: p.id, key, task_id, reused: true };
  };
  T.use_brand_broll = ({ plan_id, key, broll_id }) => {
    const p = plans.find(plan_id); if (!p.use_brand_broll) no('The user has not said yes to using their brand B-roll on this plan');
    const b = d().brand_broll.find((x) => x.broll_id === broll_id && x.brand_id === p.brand_id) || no('That B-roll clip is not in this plan\'s brand');
    const pr = p.project_id ? d().projects.find((x) => x.id === p.project_id) : dash.createProject(p.name); p.project_id = pr.id;
    const t = dash.addTask({ project_id: pr.id, label: key, kind: 'video', state: 'success', model_key: 'brand-broll', url: b.url, content_type: b.type, imported: true, source: 'plan', finished_at: S.now(), job_id: S.uuid() });
    p.reuse = { ...(p.reuse || {}), [key]: t.id }; S.save();
    return { plan_id: p.id, key, task_id: t.id };
  };
  T.skip_plan_broll = ({ plan_id }) => { const p = plans.find(plan_id); if (!p.clips_done_at) no('Only once the talking clips are done'); p.broll_done_at = S.now(); S.save(); return { plan_id: p.id, stage: plans.planStage(p) }; };
  T.delete_plan = ({ plan_id }) => { const p = plans.find(plan_id); p.deleted_at = S.now(); for (const q of d().plan_requests) if (q.plan_id === p.id && q.status === 'open') plans.closeRequest(q, 'dismissed', 'The plan was deleted'); S.save(); return { id: p.id, status: 'deleted' }; };

  // Swipe Files
  T.list_swipe_files = () => ({ files: d().swipe_files.filter((f) => !f.deleted_at).map((f) => { const o = swipe.folderOut(f); return { id: o.id, name: o.name, count: o.count, shared: o.shared, share_url: o.share_url, with_affiliate: o.with_affiliate }; }) });
  T.show_swipe_file = ({ file_id }) => { const f = swipe.findFolder(file_id); return { file: swipe.folderOut(f), ads: swipe.adsOf(f).map((a) => ({ ...swipe.adOut(a), media_url: abs(a.media_url) })) }; };
  T.create_swipe_file = async ({ name }) => (await (await fetch(`${base}/api/swipe-files`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })).json().then((x) => (x.error ? no(x.message) : x)));
  T.rename_swipe_file = async ({ file_id, name }) => (await (await fetch(`${base}/api/swipe-files/${file_id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })).json().then((x) => (x.error ? no(x.message) : x)));
  T.delete_swipe_file = async ({ file_id }) => (await (await fetch(`${base}/api/swipe-files/${file_id}/delete`, { method: 'POST' })).json().then((x) => (x.error ? no(x.message) : x)));
  T.share_swipe_file = async ({ file_id, affiliate }) => (await (await fetch(`${base}/api/swipe-files/${file_id}/share`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ affiliate }) })).json().then((x) => (x.error ? no(x.message) : x)));
  T.stop_sharing_swipe_file = async ({ file_id }) => (await (await fetch(`${base}/api/swipe-files/${file_id}/unshare`, { method: 'POST' })).json().then((x) => (x.error ? no(x.message) : x)));
  T.save_to_swipe_file = async ({ file_id, url, plan_id }) => (await (await fetch(`${base}/api/swipe-files/${file_id}/ads`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(plan_id ? { from_plan: plan_id } : { url }) })).json().then((x) => (x.error ? no(x.message) : x)));
  T.remove_from_swipe_file = async ({ ad_id }) => (await (await fetch(`${base}/api/swipe-ads/${ad_id}/remove`, { method: 'POST' })).json().then((x) => (x.error ? no(x.message) : x)));
  T.swipe_saved_ad = ({ ad_id, brand_id, angle, avatar }) => { const p = swipe.swipeFromAd(swipe.findAd(ad_id), { brand_id, angle, avatar }); return { held: true, plan_id: p.id, name: p.name, next: 'Tell the user what the swipe is, then call request_plan_step with step plan once they say go.', open_in_tab: `${base}/app#plan/${p.id}` }; };

  // Video Editing
  T.list_edit_projects = () => ({ items: d().edits.filter((e) => !e.deleted_at).map((e) => { const r = edits.row(e); return { id: r.id, name: r.name, created_at: r.created_at, last_at: r.last_at, bin_count: r.bin_count, ad_count: r.ad_count, rendering_count: r.rendering_count, waiting_count: r.waiting_count }; }) });
  T.show_edit_project = ({ edit_id }) => { const v = edits.view(edits.find(edit_id)); return { ...v, assets: v.assets.map((a) => ({ ...a, preview_url: abs(a.preview_url) })) }; };
  T.create_edit_project = ({ name }) => { const e = edits.create(name); return { id: e.id, name: e.name }; };
  T.add_clips_to_bin = ({ edit_id, task_ids }) => ({ added: edits.addClips(edits.find(edit_id), task_ids) });
  T.request_edit = ({ edit_id, note, looks }) => editRequestOut(edits.openMake(edits.find(edit_id), note, looks));
  T.request_reedit = ({ output_id, note }) => editRequestOut(edits.openReedit(edits.findOutput(output_id), note));
  T.list_edit_requests = () => ({ items: waitingLists().edit_requests });
  T.show_edit_request = ({ request_id }) => editRequestOut(d().edit_requests.find((x) => x.id === request_id && x.status === 'open') || no('That request was not found or is closed'));
  T.dismiss_edit_request = ({ request_id, reason }) => { const q = d().edit_requests.find((x) => x.id === request_id) || no('That request was not found'); if (q.status !== 'open') no('That request is already closed'); edits.closeReq(q, 'dismissed', String(reason || '').slice(0, 400)); return { id: q.id, status: 'dismissed' }; };
  // live's fields, in live's order
  T.list_edit_outputs = ({ edit_id }) => ({ items: edits.outputsOf(edits.find(edit_id)).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((o) => { const x = edits.outputOut(o); return { id: o.id, name: o.name, version: o.version, label: o.name, state: o.state, fail_msg: o.fail_msg ?? null, notes: x.notes, duration_s: o.duration_s ?? null, expired: false, created_at: o.created_at, finished_at: o.finished_at ?? null, redo_of_output_id: o.replaces ?? null, preview_url: abs(x.preview_url), poster_url: abs(x.poster_url), download_url: abs(x.download_url), reedit: x.reedit }; }) });

  // Ad Uploader
  T.get_uploader = () => {
    const u = d().uploader;
    return { rules: `${LS.IF_ASKED} You fill the Ad Uploader for the user with these tools. The user's Launch Ads click in the tab and your stage_ads_as_drafts both only build drafts in Meta, and the user publishes them in Meta Ads Manager. Call stage_ads_as_drafts only when the user asks you to put the ads up. The user sees your changes when they open the Ad Uploader tab, or reload it if it is already open.`,
      lists: u.snapshot, lists_refreshed_at: u.refreshed_at, ...(u.snapshot ? {} : { load_lists: { why: 'The user has not loaded their Meta lists yet, so there is no ad account, Page, pixel or campaign to pick from.', how: 'You can load the lists yourself with Meta\'s connector and save them with save_meta_snapshot, or ask the user to click Refresh lists in the Ad Uploader tab.' } }),
      settings: u.settings, draft: up.draftOut() && { ...up.draftOut(), ads: up.draftOut().ads.map((a) => ({ ...a, url: abs(a.url) })) }, launches: d().launches.slice(-5).map(up.launchOut) };
  };
  T.save_meta_snapshot = ({ accounts }) => {
    const snap = LS.cleanSnapshot({ accounts }); if (!snap.accounts?.length) no('Send at least one ad account');
    d().uploader.snapshot = snap; d().uploader.refreshed_at = S.now();
    for (const q of d().launch_requests) if (q.kind === 'refresh' && q.status === 'open') { q.status = 'done'; q.closed_at = S.now(); }
    S.save();
    return { saved: true, accounts: snap.accounts.length, refreshed_at: d().uploader.refreshed_at };
  };
  T.save_uploader_settings = ({ ad_account_id, settings }) => { const key = String(ad_account_id).replace(/^act_/, ''); const merged = LS.cleanSettings({ ...(d().uploader.settings[key] || LS.defaultSettings()), ...(settings || {}) }); d().uploader.settings[key] = merged; S.save(); return { ad_account_id: key, settings: merged }; };
  T.save_launch_draft = ({ plan }) => { const dr = up.ensureDraft(); dr.plan = LS.cleanPlan({ ...dr.plan, ...(plan || {}) }); S.save(); return { draft: up.draftOut() }; };
  T.add_launch_ad = (a) => ({ ad: up.adOut(up.addFromClip(a)) });
  T.update_launch_ad = ({ ad_id, ...fields }) => { const a = up.draftAd(ad_id); if (typeof fields.primary_text === 'string' && fields.primary_text.length > 63206) no('A primary text over 63,206 characters is refused'); Object.assign(a, LS.cleanAdFields(fields)); if ('ad_set_key' in fields) a.ad_set_key = fields.ad_set_key || null; S.save(); return { ad: up.adOut(a) }; };
  T.order_launch_ads = ({ ads }) => { const ids = ads.map((x) => (typeof x === 'string' ? { id: x } : x)); ids.forEach((x, i) => { const a = up.draftAd(x.id); a.order = i; if ('ad_set_key' in x) a.ad_set_key = x.ad_set_key || null; }); let n = ids.length; for (const a of up.draftAds()) if (!ids.some((x) => x.id === a.id)) a.order = n++; S.save(); return { ads: up.draftAds().map((a) => ({ id: a.id, name: a.name, ad_set_key: a.ad_set_key })) }; };
  T.copy_launch_fields = ({ from, to, fields }) => { const src = up.draftAd(from); const ts = to === 'all' ? up.draftAds().filter((a) => a.id !== src.id) : [up.draftAd(to)]; for (const a of ts) for (const f of fields || []) if (LS.COPY_FIELDS.some(([k]) => k === f)) a[f] = src[f]; S.save(); return { ads: ts.map(up.adOut) }; };
  T.remove_launch_ad = ({ ad_id }) => { const a = up.draftAd(ad_id); d().launch_ads.splice(d().launch_ads.indexOf(a), 1); S.save(); return { id: a.id, removed: true }; };
  T.clear_launch_draft = () => { for (const a of up.draftAds()) d().launch_ads.splice(d().launch_ads.indexOf(a), 1); d().launch_draft = null; S.save(); return { cleared: true }; };
  T.stage_ads_as_drafts = () => { const l = up.launchDraft(); return launchRequestOut(l); };
  T.list_launch_requests = () => ({ items: waitingLists().launch_requests });
  T.show_launch_request = ({ request_id }) => launchRequestOut(d().launch_requests.find((x) => x.id === request_id && x.status === 'open') || no('That request was not found or is closed'));
  T.save_launch_ids = ({ request_id, meta_campaign_id, ad_set_key, meta_ad_set_id }) => { const l = d().launches.find((x) => x.id === request_id) || no('That request was not found'); if (meta_campaign_id) { if (l.meta_campaign_id && l.meta_campaign_id !== meta_campaign_id) no('This batch already has a campaign id'); l.meta_campaign_id = meta_campaign_id; } if (ad_set_key) { l.ad_set_ids ||= {}; if (l.ad_set_ids[ad_set_key] && l.ad_set_ids[ad_set_key] !== meta_ad_set_id) no('That ad set already has an id'); l.ad_set_ids[ad_set_key] = meta_ad_set_id; } S.save(); return { saved: true, meta_campaign_id: l.meta_campaign_id, ad_set_ids: l.ad_set_ids }; };
  T.report_launch_ad = ({ request_id, ad_id, state, meta_ad_id, meta_creative_id, meta_media_id, reason }) => {
    const a = d().launch_ads.find((x) => x.id === ad_id && x.launch_id === request_id) || no('That ad is not in this batch');
    if (state === 'launched') no('A batch stops at drafts: report staged');
    if (!['working', 'staged', 'failed'].includes(state)) no('state is working, staged or failed');
    if (state === 'staged' && !meta_ad_id) no('A staged ad needs its meta_ad_id');
    if (state === 'failed' && !reason) no('A failed ad needs a reason the user can act on');
    if (a.meta_ad_id && meta_ad_id && a.meta_ad_id !== meta_ad_id) no("An ad's Meta id can't be swapped for another");
    Object.assign(a, { state, ...(meta_ad_id ? { meta_ad_id } : {}), ...(meta_creative_id ? { meta_creative_id } : {}), ...(meta_media_id ? { meta_media_id } : {}), reason: state === 'failed' ? reason : null }); S.save();
    return { id: a.id, state: a.state };
  };
  T.finish_launch_request = ({ request_id, summary }) => { const l = d().launches.find((x) => x.id === request_id) || no('That request was not found'); const ads = d().launch_ads.filter((a) => a.launch_id === l.id); const open = ads.filter((a) => !['staged', 'failed'].includes(a.state)); if (open.length) no(`Report every ad first: ${open.map((a) => a.name).join(', ')}`); l.status = 'done'; l.summary = String(summary || '').slice(0, 1000); l.closed_at = S.now(); l.done_at = l.closed_at; S.save(); return { id: l.id, status: 'done', tell_user: LS.DRAFTS_LINE }; };
  T.dismiss_launch_request = ({ request_id, reason }) => { const q = d().launch_requests.find((x) => x.id === request_id) || no('That request was not found'); up.dismissLaunchRequest(q, String(reason || '').slice(0, 400)); return { id: q.id, status: q.status }; };
  T.retry_launch = ({ request_id }) => { const l = d().launches.find((x) => x.id === request_id) || no('That batch was not found'); up.retry(l); return { ...launchRequestOut(l), tell_user: 'I\'m building the failed ads again as drafts in Meta.' }; };

  // generation and render phases
  const LATER = (what) => () => no(`${what} isn't in the local copy yet. It comes with the next phase of the clone.`);
  // Making clips: one job per item into a named project, submitted by the server at once (as live's MCP does).
  T.create_batch = async ({ project, model_key, settings = {}, style_id = null, batch_size = 1, references = [], start_frame = null, end_frame = null, again = false, items = [] }) => {
    if (!Array.isArray(items) || !items.length) no('Send at least one item, each with a label and a prompt');
    if (items.length > 40) no('A batch takes up to 40 items');
    const labels = items.map((i) => String(i.label || '').trim().toLowerCase());
    if (new Set(labels).size !== labels.length) no('Every item needs its own label');
    const pr = dash.projectByName(project);
    const created = []; const skipped = []; const failed = []; let estimate = 0;
    // Everything is checked before anything is made.
    const plans2 = [];
    for (const it of items) {
      const label = String(it.label || '').trim();
      if (!again && pr && d().tasks.some((t) => t.project_id === pr.id && !t.redo_n && String(t.label).toLowerCase() === label.toLowerCase())) { skipped.push({ label, reason: 'already in the project' }); continue; }
      const mk = it.model_key || model_key;
      const kind = MODELS_MOD.MODELS[mk]?.kind;
      const req = { kind, model_key: mk, settings: { ...settings, ...(it.settings || {}) }, prompt_raw: String(it.prompt || ''), batch_size: it.batch_size || batch_size || 1, style_id: it.style_id ?? style_id, reference_ids: it.references || references || [], start_ref_id: it.start_frame ?? start_frame ?? null, end_ref_id: it.end_frame ?? end_frame ?? null };
      plans2.push({ label, req });
    }
    for (const { label, req } of plans2) {
      try {
        const { job, tasks } = gen.createJob(req, { project, label, source: 'mcp' });
        for (const t of tasks) await gen.submitTask(t);
        estimate += tasks.reduce((a, t) => a + (t.estimated_credits || 0), 0);
        created.push({ label, job_id: job.id, tasks: tasks.map((t) => ({ id: t.id, state: t.state, fail_msg: t.fail_msg })) });
      } catch (e) { failed.push({ label, error: e.message }); }
    }
    return { project: dash.projectByName(project)?.name ?? project, estimate_credits: Math.round(estimate * 100) / 100, estimate_usd: Math.round(estimate * 0.005 * 100) / 100, created, skipped, failed, check: CHECK };
  };
  // A Regenerate click carried out: a new version of the clip (an empty prompt reruns the same one).
  T.regenerate = async ({ request_id, prompt, ref_self = false }) => {
    const q = d().regen_requests.find((x) => x.id === request_id) || no('That request was not found');
    if (q.status !== 'open') no('That request is already closed');
    const t = findTask(q.task_id);
    const job = d().jobs.find((x) => x.id === t.job_id) || no('That clip has no job to run again');
    if (q.note && !prompt) no('The click has a note: pass the full edited prompt');
    let refs = job.reference_ids || [];
    if (ref_self) {
      if (t.kind !== 'image') no('ref_self is for image clips only');
      const file = S.filePath(t.url) || no('That clip is gone');
      const ref = addReference(S, { buf: fs.readFileSync(file), type: t.content_type || 'image/png', name: `${t.label || 'clip'}.png`, source: 'clip' });
      refs = [ref.id, ...refs];
    }
    const req = { kind: job.kind, model_key: job.model_key, settings: job.settings, prompt_raw: prompt || job.prompt_raw, batch_size: 1, style_id: job.style_id, reference_ids: refs, start_ref_id: job.start_ref_id, end_ref_id: job.end_ref_id };
    const { job: nj, tasks } = gen.createJob(req, { redo_of: t, source: 'mcp' });
    for (const x of tasks) await gen.submitTask(x);
    q.status = 'done'; q.closed_at = S.now(); q.done_at = q.closed_at; S.save();
    return { request_id: q.id, job_id: nj.id, tasks: tasks.map((x) => ({ id: x.id, state: x.state, fail_msg: x.fail_msg })), check: CHECK };
  };
  // Video Editing renders (server/render/render.mjs), after live's checkSpec.
  T.render_ads = ({ request_id, ads, captions, hook_look, grade, music, caption_fix, cuts }) => ({ text: `${j(edits.renderAds(request_id, { ads, captions, hook_look, grade, music, caption_fix, cuts }))}
${SAVE_PLAN_NEXT}` });
  T.fix_ad_captions = ({ output_id, caption_fix, script, part_scripts }) => { const o = edits.fixCaptions(output_id, { caption_fix, script, part_scripts }); return { output_id: o.id, name: o.name, version: o.version, state: o.state, next: 'It renders again in a few minutes. Check its notes in list_edit_outputs.' }; };
  T.adjust_ad = ({ output_id, changes }) => { const o = edits.adjustAd(output_id, changes); return { output_id: o.id, name: o.name, version: o.version, state: o.state, changes: o.ops, next: 'The new version is ready in seconds. list_edit_outputs shows it.' }; };
  T.get_transcripts = async ({ edit_id, plan_id }) => {
    if (plan_id) return edits.planTranscript(plans.find(plan_id));
    if (!edit_id) no('Send edit_id (a Video Editing project) or plan_id (a plan with a reference ad)');
    return edits.transcripts(edits.find(edit_id));
  };

  // Run one tool: its result as MCP content (live's text format), errors as isError text.
  async function run(name, args = {}) {
    const fn = T[name];
    if (!fn) return null;
    if (name !== 'ask_user') misc.clearAsks();
    try {
      const r = await fn(args || {});
      if (r?.content) return { content: r.content };
      const text = r?.text ?? j(r?.json ?? r);
      return { content: [{ type: 'text', text: text + note(name) }] };
    } catch (e) {
      if (e instanceof ToolError || e instanceof HttpError) return { content: [{ type: 'text', text: e.message }], isError: true };
      console.error('[mcp]', name, e);
      return { content: [{ type: 'text', text: 'Something went wrong in the local copy: ' + e.message }], isError: true };
    }
  }
  return { run, names: Object.keys(T) };
}
