// Dashboard, Library and the composer's references: /api/projects..., /api/tasks..., /api/references...
// Project list shape recorded from live; tile fields are the ones the live grid reads (grid.js, app.js, viewer.js).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fail } from '../http-router.mjs';
import { addReference } from './brands.mjs';

const KEEP_DAYS = 30;
const DAY = 86400000;

export async function dashboardApi(r, S, areas, { SITE }) {
  const { checkProjectName, compareOrder, clipName: sharedClipName } = await import(pathToFileURL(path.join(SITE, 'shared', 'dashboard.js')).href);
  const d = () => S.db;
  const liveProject = (p) => p && !p.deleted_at;
  const findProject = (id) => { const p = d().projects.find((x) => x.id === id); return liveProject(p) ? p : fail(404, 'not_found', 'That project was not found'); };
  const findTask = (id) => d().tasks.find((t) => t.id === id) || fail(404, 'not_found', 'That clip was not found');
  const openRegen = (t) => d().regen_requests.find((q) => q.task_id === t.id && q.status === 'open') || null;

  function createProject(name) {
    const c = checkProjectName(name);
    if (!c.ok) fail(400, 'bad_name', c.error);
    const existing = d().projects.find((p) => liveProject(p) && p.name.toLowerCase() === c.name.toLowerCase());
    if (existing) return existing;
    const t = S.now();
    const p = { id: S.uuid(), name: c.name, created_at: t, last_at: t, deleted_at: null };
    d().projects.push(p); S.save();
    return p;
  }
  const projectByName = (name) => d().projects.find((p) => liveProject(p) && p.name.toLowerCase() === String(name).trim().toLowerCase());

  // The file name a download gets: live's clipName (label, " r1" for a redo, " v2" for a song's twin), or for a clip
  // with no label create-studio-<model>-<date>-<id8>.
  const nameOf = (t) => (t.label ? sharedClipName(t) : `create-studio-${t.model_key}-${t.created_at.slice(0, 10).replace(/-/g, '')}-${t.id.slice(0, 8)}`);
  // One clip, in live's exact field order (recorded from real clips, mcp-capture/probe-generate.json). The feed leaves
  // out regen; a project's tiles carry it (withRegen).
  function tile(t, withRegen = false) {
    const expired = !t.kept && Date.now() - Date.parse(t.created_at) > KEEP_DAYS * DAY;
    const done = t.state === 'success' && !expired;
    const ext = (t.url || '').split('.').pop();
    const out = {
      id: t.id, job_id: t.job_id, kind: t.kind, model_key: t.model_key, state: t.state, attempt: t.attempt ?? 1,
      created_at: t.created_at, finished_at: t.finished_at ?? null, estimated_credits: t.estimated_credits ?? null,
      credits_consumed: t.credits_consumed ?? null, fail_msg: t.fail_msg ?? null, provider: t.provider ?? null, cost_usd: t.cost_usd ?? null,
      content_type: done ? t.content_type ?? null : null, aspect_ratio: t.aspect_ratio ?? t.settings?.aspect_ratio ?? null, expired,
      preview_url: done ? (t.kind === 'image' ? t.thumb_url || t.url : t.url) : null,
      full_url: done ? t.url : null,
      download_url: done ? `${t.url}?d=1&n=${encodeURIComponent(nameOf(t) + '.' + ext).replace(/%20/g, '+')}&v=1` : null,
      project_id: t.project_id ?? null, label: t.label ?? null, redo_n: t.redo_n ?? null, imported: Boolean(t.imported),
      thumb_url: done ? t.thumb_url ?? null : null, twin_of: t.twin_of ?? null, result_index: t.result_index ?? 0,
    };
    if (withRegen) { const q = openRegen(t); out.regen = q ? { id: q.id, note: q.note, created_at: q.created_at } : null; }
    return out;
  }
  const visible = (t) => !t.hidden_at && liveProject(d().projects.find((p) => p.id === t.project_id) || { deleted_at: null });

  function projectRow(p) {
    const ts = d().tasks.filter((t) => t.project_id === p.id && !t.hidden_at);
    const done = ts.filter((t) => t.state === 'success');
    const cover = done.find((t) => t.kind !== 'audio') || null;
    return {
      id: p.id, name: p.name, created_at: p.created_at, last_at: p.last_at,
      first_count: ts.filter((t) => !t.redo_n).length, redo_count: ts.filter((t) => t.redo_n).length,
      pending_count: ts.filter((t) => ['queued', 'queuing', 'generating', 'submitting'].includes(t.state)).length,
      waiting_count: ts.filter((t) => openRegen(t)).length,
      cover: cover ? tile(cover) : null,
    };
  }

  // A plan's tiles by label: the newest finished take of each label (else the newest take), for planView.tiles.
  function tilesFor(projectId, labels) {
    if (!projectId) return {};
    const want = new Set((labels || []).map((l) => String(l).toLowerCase()));
    const out = {};
    const ts = d().tasks.filter((t) => t.project_id === projectId && !t.hidden_at && want.has(String(t.label).toLowerCase()))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const t of ts) {
      const k = t.label;
      if (!out[k] || t.state === 'success' || out[k].state !== 'success') out[k] = tile(t);
    }
    return out;
  }

  // A clip record (the generation phase, add_clip_from_url, uploads and plan reuse all make them through here).
  function addTask(fields) {
    const t = {
      id: S.uuid(), job_id: null, project_id: null, label: null, kind: 'image', state: 'queued', attempt: 1, model_key: null, provider: 'kie',
      settings: null, url: null, thumb_url: null, content_type: null, source: 'app', estimated_credits: null, credits_consumed: null,
      created_at: S.now(), finished_at: null, hidden_at: null, redo_of: null, redo_n: null, result_index: 0, fail_msg: null, ...fields,
    };
    d().tasks.push(t);
    const p = d().projects.find((x) => x.id === t.project_id);
    if (p) p.last_at = t.created_at;
    S.save();
    return t;
  }

  // ---- projects ----
  r.get('/api/projects', (ctx) => ctx.json(200, { items: d().projects.filter(liveProject).sort((a, b) => b.last_at.localeCompare(a.last_at)).map(projectRow) }));
  r.get('/api/projects/:id/tiles', (ctx) => {
    const p = findProject(ctx.params.id);
    const page = ctx.query.get('page') || 'main';
    const ts = d().tasks.filter((t) => t.project_id === p.id && !t.hidden_at && (page === 'redos' ? t.redo_n : !t.redo_n));
    ts.sort((a, b) => compareOrder(a, b));
    ctx.json(200, { project: { id: p.id, name: p.name }, items: ts.map((t) => tile(t, true)) });
  });
  r.post('/api/projects/:id/delete', (ctx) => {
    const p = findProject(ctx.params.id);
    p.deleted_at = S.now();
    for (const t of d().tasks.filter((x) => x.project_id === p.id)) { const q = openRegen(t); if (q) { q.status = 'dismissed'; q.reason = 'The project was deleted'; q.closed_at = S.now(); } }
    S.save();
    ctx.json(200, { id: p.id, status: 'deleted' });
  });
  r.post('/api/projects/:id/restore', (ctx) => {
    const p = d().projects.find((x) => x.id === ctx.params.id) || fail(404, 'not_found', 'That project was not found');
    p.deleted_at = null; S.save();
    ctx.json(200, { id: p.id, status: 'restored' });
  });

  // ---- clips (the Image, Video and Audio tabs, the Library, and a project's grid) ----
  r.get('/api/tasks', (ctx) => {
    const kind = ctx.query.get('kind') || 'all';
    const order = ctx.query.get('order') || 'new';
    const source = ctx.query.get('source');
    const cursor = Number(ctx.query.get('cursor') || 0);
    const limit = Math.min(100, Number(ctx.query.get('limit') || 40));
    let ts = d().tasks.filter(visible).filter((t) => kind === 'all' || t.kind === kind).filter((t) => source !== 'app' || t.source === 'app');
    if (ctx.query.get('project_id')) ts = ts.filter((t) => t.project_id === ctx.query.get('project_id'));
    if (ctx.query.get('state')) ts = ts.filter((t) => t.state === ctx.query.get('state'));
    ts.sort((a, b) => (order === 'old' ? a.created_at.localeCompare(b.created_at) : b.created_at.localeCompare(a.created_at)));
    const page = ts.slice(cursor, cursor + limit);
    ctx.json(200, { items: page.map(tile), next_cursor: cursor + limit < ts.length ? String(cursor + limit) : null });
  });
  r.get('/api/tasks/status', (ctx) => {
    const ids = String(ctx.query.get('ids') || '').split(',').filter(Boolean);
    ctx.json(200, { items: d().tasks.filter((t) => ids.includes(t.id)).map(tile) });
  });
  r.post('/api/tasks/:id/hide', (ctx) => { const t = findTask(ctx.params.id); t.hidden_at = S.now(); S.save(); ctx.json(200, { id: t.id, hidden: true }); });
  r.post('/api/tasks/:id/unhide', (ctx) => { const t = findTask(ctx.params.id); t.hidden_at = null; S.save(); ctx.json(200, { id: t.id, hidden: false }); });
  r.post('/api/tasks/:id/mark', async (ctx) => {
    const t = findTask(ctx.params.id);
    const { kind } = await ctx.body();
    if (kind === 'viewed') t.viewed_at = S.now(); else if (kind === 'downloaded') t.downloaded_at = S.now();
    d().marks[kind] = t.id; S.save();
    ctx.json(200, { ok: true });
  });
  r.post('/api/tasks/clear', async (ctx) => {
    const { kind } = await ctx.body();
    const ids = d().tasks.filter((t) => !t.hidden_at && t.source === 'app' && (!kind || kind === 'all' || t.kind === kind)).map((t) => t.id);
    const at = S.now();
    for (const t of d().tasks) if (ids.includes(t.id)) t.hidden_at = at;
    S.save();
    ctx.json(200, { ids });
  });
  r.post('/api/tasks/unhide-many', async (ctx) => {
    const { ids = [] } = await ctx.body();
    let n = 0;
    for (const t of d().tasks) if (ids.includes(t.id) && t.hidden_at) { t.hidden_at = null; n += 1; }
    S.save();
    ctx.json(200, { unhidden: n });
  });

  // Regenerate: the user's click leaves a request for their AI agent (MCP show_request / regenerate / dismiss_request).
  function requestRegen(t, note = '') {
    if (t.state !== 'success' && t.state !== 'failed') fail(400, 'not_done', 'Wait for this clip to finish first');
    const n = String(note || '').slice(0, 2000);
    const open = openRegen(t);
    if (open) { open.note = n; S.save(); return open; }
    const q = { id: S.uuid(), task_id: t.id, project_id: t.project_id, label: t.label, note: n, status: 'open', created_at: S.now(), closed_at: null };
    d().regen_requests.push(q); S.save();
    return q;
  }
  r.post('/api/tasks/:id/regenerate', async (ctx) => {
    const t = findTask(ctx.params.id);
    const { note } = await ctx.body();
    const q = requestRegen(t, note);
    ctx.json(200, { request: { id: q.id, task_id: t.id, note: q.note, status: q.status, created_at: q.created_at } });
  });

  // ---- reference images (the composer's + and the Library's upload) ----
  r.post('/api/references', async (ctx) => {
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0];
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) fail(400, 'bad_type', 'Upload a PNG, JPG or WEBP image');
    const buf = await ctx.raw();
    if (buf.length > 30 * 1024 * 1024) fail(400, 'too_big', 'An image can be up to 30 MB');
    const name = decodeURIComponent(ctx.req.headers['x-file-name'] || 'image');
    const ref = addReference(S, { buf, type, name, source: ctx.query.get('source') || 'composer' });
    const refOut = { id: ref.id, name: ref.name, preview_url: ref.url, url: ref.url };
    if (ctx.query.get('source') === 'library') {
      ref.library = true; S.save();
      return ctx.json(200, { ref: refOut, tile: refTile(ref) });
    }
    ctx.json(200, { ref: refOut });
  });
  const refTile = (ref) => ({ id: ref.id, type: 'upload', kind: 'image', state: 'success', label: null, filename: ref.name, preview_url: ref.url, thumb_url: ref.url, full_url: ref.url, download_url: ref.url, created_at: ref.created_at, regen: null });
  const findRef = (id) => d().references.find((x) => x.id === id) || fail(404, 'not_found', 'That image was not found');
  r.post('/api/references/:id/hide', (ctx) => { const x = findRef(ctx.params.id); x.hidden_at = S.now(); S.save(); ctx.json(200, { id: x.id, hidden: true }); });
  r.post('/api/references/:id/unhide', (ctx) => { const x = findRef(ctx.params.id); x.hidden_at = null; S.save(); ctx.json(200, { id: x.id, hidden: false }); });

  return { createProject, findProject, projectByName, projectRow, tile, tilesFor, addTask, findTask, openRegen, requestRegen, liveProject, refTile };
}
