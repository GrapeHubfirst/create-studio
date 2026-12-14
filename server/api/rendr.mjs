// Rendr's newer /app routes (tryrendr.com, the rebranded Create Studio), answered locally.
// Shapes are the live account's recorded GETs (reference/rendr/live/*.json). This account runs on its own keys, so
// it gets what live gives an own-keys account: billing and usage answer 404 not_in_house, the Home chat answers 403
// home_chat_own_keys, and the free ad / setup / Meta stats are empty.
import { fail } from '../http-router.mjs';

const NOT_IN_HOUSE = () => fail(404, 'not_in_house', 'This account pays with its own keys');
const HOME_CHAT_OFF = () => fail(403, 'home_chat_own_keys', "The Home chat runs on Rendr's AI. Use your own AI through the connector instead.");
const LOCAL_ONLY = (what) => fail(400, 'local_only', `${what} is not available in the local copy`);

export async function rendrApi(r, S, areas) {
  const d = () => S.db;
  const dash = () => areas.dashboard;

  // A release check: the tab reloads when this changes, so the local copy answers one fixed version.
  r.get('/api/version', (ctx) => ctx.json(200, { version: 'local' }));

  // ---- setup wizard, free ad, bounties, Meta stats: nothing on an own-keys studio that is set up ----
  r.get('/api/setup', (ctx) => ctx.json(200, { setup: null }));
  r.get('/api/setup/ads', (ctx) => ctx.json(200, { available: false, status: null, total: 0, ready: 0, tiles: [] }));
  r.post('/api/setup', () => LOCAL_ONLY('The setup wizard'));
  r.post('/api/setup/quote', () => fail(404, 'not_found', 'That brand was not found. Go back and add it again'));
  r.post('/api/setup/demo-key', () => LOCAL_ONLY('The demo key'));
  r.get('/api/free-ad', (ctx) => ctx.json(200, { offer: false, paused: false, cap: 500, free_ad: null }));
  r.post('/api/free-ad', () => LOCAL_ONLY('The free ad'));
  r.post('/api/free-ad/driver', () => LOCAL_ONLY('The free ad'));
  r.post('/api/free-ad/remake', () => LOCAL_ONLY('The free ad'));
  r.get('/api/bounties', (ctx) => ctx.json(200, { bounties: [] }));
  r.get('/api/meta-stats', (ctx) => ctx.json(200, { accounts: [], request: null, stats: null, costs: null }));
  r.get('/api/meta-stats/costs', (ctx) => ctx.json(200, { costs: null }));
  r.post('/api/meta-stats/refresh', () => LOCAL_ONLY('Meta stats'));
  r.post('/api/evidence/session', (ctx) => ctx.json(200, { ok: true }));

  // ---- billing and usage: own keys, so live's not_in_house answers ----
  for (const p of ['/api/usage', '/api/usage/how', '/api/usage/lines', '/api/billing/tab', '/api/billing/in-house', '/api/billing/auto-refill', '/api/billing/tab/card']) r.get(p, NOT_IN_HOUSE);
  r.get('/api/billing/receipt/:id', NOT_IN_HOUSE);
  for (const p of ['alert', 'consent', 'decline', 'resume', 'switch', 'cancel', 'checkout', 'tab', 'tab/card', 'tab/pay', 'auto-refill', 'packs/checkout', 'packs/claim', 'dispute/claim', 'in-house']) {
    r.post('/api/billing/' + p, NOT_IN_HOUSE);
    r.put('/api/billing/' + p, NOT_IN_HOUSE);
  }
  r.post('/api/billing/reinstate', () => fail(409, 'not_locked', 'Your studio is not locked'));

  // ---- Home chat: Rendr's own AI, off for own keys (use the MCP connector instead) ----
  // Live answers an own-keys account 403 home_chat_own_keys, and home.js block() then wipes the Home frame, taking every
  // feature section the workspace moved into it (live's #image is blank for this account). Locally the lists answer empty so
  // the workspace and dock work; sending a message gets the same sentence as a plain error, which home.js shows without blocking.
  const CHAT_LOCAL = () => fail(400, 'home_chat_local', "The Home chat runs on Rendr's AI. Use your own AI through the connector instead.");
  r.get('/api/home-chat', (ctx) => ctx.json(200, { chats: [] }));
  r.post('/api/home-chat', CHAT_LOCAL);
  r.get('/api/home-chat/rules', (ctx) => ctx.json(200, { rules: [] }));
  r.post('/api/home-chat/rules', CHAT_LOCAL);
  r.post('/api/home-chat/uploads', CHAT_LOCAL);
  r.post('/api/home-chat/uploads/abort', CHAT_LOCAL);
  r.post('/api/home-chat/uploads/finish', CHAT_LOCAL);
  r.get('/api/home-chat/:id', () => fail(404, 'not_found', 'That chat was not found'));
  r.post('/api/home-chat/:id/messages', CHAT_LOCAL);
  r.post('/api/home-chat/:id/stop', CHAT_LOCAL);
  r.post('/api/home-chat/:id/use-clip', CHAT_LOCAL);
  r.post('/api/landing-chat', CHAT_LOCAL);

  // ---- team: one seat, no members ----
  r.get('/api/team', (ctx) => ctx.json(200, { seats: { free: 1, paid: 0, allowed: 1, canceling: 0 }, price_usd: 10, members: [], invites: [], can_add_seat: false, can_invite: false, pro: true }));
  r.post('/api/team/invite', () => LOCAL_ONLY('Team invites'));
  r.post('/api/team/seats', () => LOCAL_ONLY('Team seats'));

  // ---- settings and privacy ----
  r.get('/api/settings/pronunciations', (ctx) => ctx.json(200, { words: d().pronunciations || [] }));
  r.put('/api/settings/pronunciations', async (ctx) => {
    const { words = [] } = await ctx.body();
    d().pronunciations = (Array.isArray(words) ? words : []).slice(0, 200)
      .map((w) => ({ word: String(w.word || '').slice(0, 80), say: String(w.say || '').slice(0, 200) })).filter((w) => w.word);
    S.save();
    ctx.json(200, { words: d().pronunciations });
  });
  r.post('/api/settings/pronunciations', async (ctx) => {
    const { words = [] } = await ctx.body();
    d().pronunciations = (Array.isArray(words) ? words : []).slice(0, 200);
    S.save();
    ctx.json(200, { words: d().pronunciations });
  });
  r.get('/api/privacy/protection', (ctx) => ctx.json(200, { enabled: false, has_owner_key: false, can_manage: true, available: false, person_id: 'local' }));
  r.put('/api/privacy/protection', () => LOCAL_ONLY('Video protection'));
  r.post('/api/privacy', (ctx) => ctx.json(200, { ok: true }));
  // Video protection is off locally: no device key, so logs/studio-device.js stops at the missing public_jwk.
  r.get('/api/privacy/identity', (ctx) => ctx.json(200, { person_id: 'local', public_jwk: null, sealed_backup: null }));
  r.post('/api/privacy/identity', () => LOCAL_ONLY('Video protection'));

  // ---- UGC and upscale: Rendr Dollars features, empty here ----
  r.get('/api/ugc', (ctx) => ctx.json(200, { runs: [], left: null, month_limit: 3 }));
  r.post('/api/ugc', () => LOCAL_ONLY('UGC ads'));
  r.get('/api/ugc/:id', () => fail(404, 'not_found', 'That UGC ad was not found'));
  r.get('/api/upscale/ads', (ctx) => {
    const items = (d().edit_outputs || []).filter((o) => o.state === 'success' && !o.hidden_at && !o.superseded_by && o.url)
      .sort((a, b) => String(b.finished_at || '').localeCompare(String(a.finished_at || ''))).slice(0, 60)
      .map((o) => ({ id: o.id, type: 'ad', kind: 'video', state: 'success', name: o.name, version: o.version || 1, seconds: o.seconds ?? null, bytes: o.bytes ?? null, content_type: 'video/mp4', full_url: o.url, preview_url: o.url, thumb_url: o.poster_url || null }));
    ctx.json(200, { items });
  });
  r.post('/api/upscale', () => LOCAL_ONLY('Upscale'));
  r.post('/api/repairs', () => LOCAL_ONLY('Repairs'));

  // ---- Library: a clip uploaded to the Library becomes an upload tile (photos go to /api/references) ----
  r.put('/api/inbox', async (ctx) => {
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0];
    const kind = type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'audio' : null;
    if (!kind) fail(400, 'bad_type', 'Upload a video or audio file');
    const buf = await ctx.raw();
    if (buf.length > 2 * 1024 * 1024 * 1024) fail(400, 'too_big', 'A file can be up to 2 GB');
    const name = decodeURIComponent(ctx.req.headers['x-file-name'] || kind);
    const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] || (kind === 'video' ? 'mp4' : 'mp3')).toLowerCase();
    const id = S.uuid();
    const url = S.putFile('uploads', id, ext, buf);
    const t = dash().addTask({ id, kind, state: 'success', url, content_type: type, source: 'upload', provider: null, imported: true, finished_at: S.now(), filename: name, bytes: buf.length });
    ctx.json(200, { ...dash().tile(t), type: 'upload', filename: name, bytes: buf.length });
  });

  // ---- a project's grid: take a clip out of the project, and put it back ----
  r.post('/api/projects/:id/clips/:cid/remove', (ctx) => {
    const p = dash().findProject(ctx.params.id);
    const t = dash().findTask(ctx.params.cid);
    if (t.project_id !== p.id) fail(404, 'not_found', 'That clip is not in this project');
    const gone = { label: t.label, source: t.source, plan_ids: [] };
    t.project_id = null; t.label = null; S.save();
    ctx.json(200, { id: t.id, ...gone });
  });
  r.post('/api/projects/:id/clips/:cid/restore', async (ctx) => {
    const p = dash().findProject(ctx.params.id);
    const t = dash().findTask(ctx.params.cid);
    const { label = null } = await ctx.body();
    t.project_id = p.id; t.label = label; S.save();
    ctx.json(200, dash().tile(t, true));
  });

  // ---- references from a made image (the image picker) ----
  r.post('/api/references/from-task', async (ctx) => {
    const { task_id } = await ctx.body();
    const t = dash().findTask(task_id);
    if (t.kind !== 'image' || t.state !== 'success' || !t.url) fail(400, 'not_image', 'Pick a finished image');
    const ref = { id: S.uuid(), name: t.label || 'image', url: t.url, source: 'task', task_id: t.id, created_at: S.now(), hidden_at: null };
    d().references.push(ref); S.save();
    ctx.json(200, { ref: { id: ref.id, name: ref.name, preview_url: ref.url, url: ref.url } });
  });

  // ---- small stubs the new tabs call ----
  r.post('/api/regen-requests/:id/dismiss', (ctx) => {
    const q = (d().regen_requests || []).find((x) => x.id === ctx.params.id) || fail(404, 'not_found', 'That request was not found');
    q.status = 'dismissed'; q.closed_at = S.now(); S.save();
    ctx.json(200, { id: q.id, status: q.status });
  });
  r.post('/api/tasks/:id/regenerate-click', (ctx) => ctx.json(200, { ok: true }));

  return {};
}
