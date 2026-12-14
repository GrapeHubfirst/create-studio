// Create Studio - local clone server.
//
// Serves the site's own static files and speaks the same /api/* contract the
// studio UI expects, but generation goes straight to the provider with the
// caller's own key using the app's own request builders (shared/models.js).
//
//   node server/server.mjs
//   -> http://127.0.0.1:8788
//
// Keys live in keys.json (gitignored): { "kie": "...", "openai": "...", "elevenlabs": "..." }
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(HERE, '..', 'site');
const DATA = path.join(HERE, '..', 'data.json');
const KEYS = path.join(HERE, '..', 'keys.json');
const LIVE_STATE = path.join(HERE, '..', 'live-state');
const PORT = Number(process.env.PORT || 8788);
const LANDING_AT_ROOT = process.env.CLONE_LANDING_AT_ROOT === '1';

const { MODELS, IMAGE_MODEL_KEYS, VIDEO_MODEL_KEYS, buildKieRequest, buildOpenAIRequest,
        buildElevenRequest, creditsPerTask, estimateCredits, CREDIT_USD,
        IMAGE_DEFAULT, VIDEO_DEFAULT, providerOf } =
  await import(pathToFileURL(path.join(SITE, 'shared', 'models.js')).href);

const KIE_BASE = 'https://api.kie.ai/api/v1';
const OPENAI_BASE = 'https://api.openai.com/v1';

const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; } };
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2));
let keys = readJson(KEYS, {});
// The account the clone presents to the UI. Mirrors a real account's /api/me so the
// front end lands in the same state (setup wizard vs studio, header chip, auto mode).
let account = readJson(path.join(HERE, '..', 'account.json'), {});
let data = readJson(DATA, { tasks: [], projects: [], settings: { openai_month_usd: 0, auto_mode: false }, keys: {} });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8' };

const json = (res, code, body) => {
  const b = Buffer.from(JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': b.length });
  res.end(b);
};
const err = (res, code, error, message) => json(res, code, { error, message });

const readRaw = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});
const { createMcp } = await import(pathToFileURL(path.join(HERE, 'mcp.mjs')).href);
let mcpTools = null;
const mcpRoute = createMcp(path.join(HERE, '..'), () => mcpTools);

// The local backend: one store (db.json + files/) behind both the tabs' /api and the MCP tools.
const { createStore, MIME_OF } = await import(pathToFileURL(path.join(HERE, 'store.mjs')).href);
const { createHttpRouter } = await import(pathToFileURL(path.join(HERE, 'http-router.mjs')).href);
const store = createStore(path.join(HERE, '..'));
const localApi = createHttpRouter();
const areas = {};
const areaOpts = { SITE, ROOT: path.join(HERE, '..'), PORT, hasKey: (provider) => Boolean(keys[provider]), keys: () => keys, data };
for (const name of ['misc', 'dashboard', 'brands', 'plans', 'swipe', 'edits', 'uploader', 'generate', 'rendr']) {
  const mod = await import(pathToFileURL(path.join(HERE, 'api', name + '.mjs')).href);
  areas[name] = await mod[name + 'Api'](localApi, store, areas, areaOpts);
}
const { createTools } = await import(pathToFileURL(path.join(HERE, 'mcp-tools.mjs')).href);
mcpTools = await createTools({ S: store, ...areaOpts, areas });

// upload_file's page: the user picks files and each one is PUT to /u/<token>/file (or an agent PUTs it directly).
// A photo also becomes a reference image (ref_id); everything else is a file for use_upload.
const UPLOAD_PAGE = (tok) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Upload to Create Studio</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/theme.css"></head>
<body style="max-width:640px;margin:60px auto;padding:0 20px;font-family:system-ui,sans-serif">
<h1 class="wide">Upload to Create Studio</h1><p>Choose your files. Your AI agent sees them as soon as they finish.</p>
<input type="file" id="f" multiple><ul id="l" style="padding-left:18px"></ul>
<script>const l=document.getElementById('l');document.getElementById('f').addEventListener('change',async(e)=>{for(const file of e.target.files){
const li=document.createElement('li');li.textContent=file.name+' · uploading';l.append(li);
const r=await fetch('/api/upload/${tok}',{method:'PUT',headers:{'Content-Type':file.type||'application/octet-stream','X-File-Name':encodeURIComponent(file.name)},body:file});
li.textContent=file.name+(r.ok?' · uploaded':' · failed: '+((await r.json().catch(()=>({}))).message||r.status));}
e.target.value='';});</script></body></html>`;
async function uploadRoute(req, res, pathname) {
  // live's path: GET the page, PUT a file to the same address
  const m = /^\/api\/upload\/([a-f0-9]{32})()$/.exec(pathname);
  if (!m) return false;
  const exp = store.db.upload_links?.[m[1]];
  if (!exp || exp < Date.now()) { err(res, 410, 'expired', 'This upload link has expired. Ask your AI agent for a new one'); return true; }
  if (req.method === 'GET') { const b = Buffer.from(UPLOAD_PAGE(m[1])); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': b.length }); res.end(b); return true; }
  if (req.method === 'PUT' || req.method === 'POST') {
    const chunks = []; for await (const c of req) chunks.push(c);
    const buf = Buffer.concat(chunks);
    const mime = String(req.headers['content-type'] || '').split(';')[0] || 'application/octet-stream';
    const name = decodeURIComponent(req.headers['x-file-name'] || 'file');
    const id = store.uuid();
    const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
    const u = { id, name, mime, bytes: buf.length, url: store.putFile('uploads', id, ext, buf), created_at: store.now(), ref_id: null };
    if (['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
      const { addReference } = await import(pathToFileURL(path.join(HERE, 'api', 'brands.mjs')).href);
      u.ref_id = addReference(store, { buf, type: mime, name, source: 'upload', url: u.url }).id;
    }
    store.db.uploads.push(u); store.save();
    u.kind = u.ref_id ? 'photo' : (mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : mime.startsWith('image/') ? 'image' : 'script');
    store.save();
    // live's answers: a photo comes back with a ref_id, anything else with a file_id
    json(res, 201, u.ref_id ? { ref_id: u.ref_id, mime, bytes: buf.length, kind: 'photo', file_name: name } : { file_id: u.id, file_name: name, kind: u.kind, type: mime, bytes: buf.length });
    return true;
  }
  return false;
}
const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch (e) { reject(e); } });
  req.on('error', reject);
});

// ---- provider calls -------------------------------------------------------

async function kieCreateTask(modelKey, settings, prompt, extra = {}) {
  const key = keys.kie;
  if (!key) return { error: 'no_kie_key', message: 'Put your KIE key in keys.json as {"kie": "..."}.' };
  const body = buildKieRequest(modelKey, settings, prompt, extra);
  const r = await fetch(`${KIE_BASE}/jobs/createTask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (j.code !== 200) return { error: 'kie_failed', message: j.msg || JSON.stringify(j), raw: j };
  return { taskId: j.data?.taskId, request: body };
}

async function kieRecord(taskId) {
  const r = await fetch(`${KIE_BASE}/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`,
    { headers: { Authorization: `Bearer ${keys.kie || ''}` } });
  const j = await r.json().catch(() => ({}));
  return j.data || j;
}

// ---- local prompt template ------------------------------------------------
// The studio's real prompt recipe lives server-side (worker/plan-recipe.js).
// Until it is recovered, the prompt is passed through unchanged; drop a
// template in prompts/template.txt to apply one.
function applyTemplate(prompt) {
  const tplPath = path.join(HERE, '..', 'prompts', 'template.txt');
  if (!fs.existsSync(tplPath)) return prompt;
  const tpl = fs.readFileSync(tplPath, 'utf8');
  return tpl.replace(/\{\{prompt\}\}/g, prompt);
}

// ---- routes ----------------------------------------------------------------

const routes = {
  'GET /api/health': async (_req, res) => json(res, 200, { ok: true, local: true }),

  'GET /api/me': async (_req, res) => json(res, 200, {
    // Rendr's newer fields: no free-ad offer, no earn popup, setup done, and no in-house switch (the clone keeps own keys).
    free_ad: { offer: false, paused: false, cap: 500, free_ad: null },
    earn_popup: { days: [], push_at: null },
    setup: null, inhouse_switch: null,
    email: account.email || 'local@localhost', role: account.role || 'customer',
    last_viewed_task_id: null, last_downloaded_task_id: null,
    account: {
      status: account.status || 'trialing', paid: true, paused_until: null,
      manage_url: account.manage_url || null,
      current_period_end: account.current_period_end || null,
      cancel_at_period_end: false,
      kie_key_last4: keys.kie ? keys.kie.slice(-4) : null,
      openai_key_last4: keys.openai ? keys.openai.slice(-4) : null,
      elevenlabs_key_last4: keys.elevenlabs ? keys.elevenlabs.slice(-4) : null,
      plan: account.plan || 'pro',
      billing_mode: 'own_keys', locked: null,
      limits: { plan: account.plan || 'pro', grandfathered: false, ads_a_month: null, monthly_rd: 0, jobs_at_once: 15,
        seats_included: 1, auto_mode: true, free_repairs: 125, ai_ads_included: 0 },
      billing: { interval: 'month', ads: null, offer: null, code_ok: false, starter_offer: null, upgrade: null, upgrades: [],
        switch: { eligible: false, reason: 'local', current: null, starter: null, choices: [], card: null, pending: null } },
      claude_connected: account.claude_connected ?? false, agent_apps: [],
      agent_seen_at: account.agent_seen_at || null,
    },
    auto_mode: data.settings.auto_mode, hide_brands: false,
  }),

  'GET /api/tour': async (_req, res) => json(res, 200, {
    seen: {
      edit: true, audio: true, image: true, uploader: true, 'video-edit': true,
      'video-plan': true, 'uploader-ad': true, 'video-image': true, 'video-swipe': true,
      'video-video': true, 'video-brands': true, 'audio-download': true,
    },
  }),

  'GET /api/balance': async (_req, res) => json(res, 200, {
    credits: null, credits_usd: null,
    openai_month_usd: data.settings.openai_month_usd || 0,
    kie_key_saved: Boolean(keys.kie),
  }),

  'GET /api/agent': async (_req, res) => json(res, 200, {
    listening: false, listening_ms: 0, seen: true, asks: null, asked_at: null,
    auto_mode: data.settings.auto_mode,
  }),

  'GET /api/affiliate': async (_req, res) => json(res, 200, {
    username: 'local', link: 'http://127.0.0.1:' + PORT + '/?a=local', paying: 0, referrals: 0,
    earned_usd: 0, mrr_usd: 0, rate_percent: 30, offer: { percent: 15, months: 3 },
  }),

  'GET /api/models': async (_req, res) => json(res, 200, {
    models: MODELS, image: IMAGE_MODEL_KEYS, video: VIDEO_MODEL_KEYS,
  }),

  'GET /api/tasks': async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const kind = url.searchParams.get('kind');
    let items = data.tasks;
    if (kind) items = items.filter((t) => t.kind === kind);
    json(res, 200, { items, next_cursor: null });
  },

  'GET /api/projects': async (_req, res) => json(res, 200, { items: data.projects }),

  'POST /api/generate': async (req, res) => {
    const body = await readBody(req);
    const modelKey = body.model_key || body.modelKey || IMAGE_MODEL_KEYS[0];
    const settings = body.settings || { aspect_ratio: '1:1', resolution: '1K' };
    const prompt = applyTemplate(String(body.prompt || ''));
    const provider = providerOf(modelKey);
    if (provider === 'openai') {
      const spec = buildOpenAIRequest(modelKey, settings, prompt, (body.refs || []).length);
      if (!keys.openai) return err(res, 400, 'no_openai_key', 'Put your OpenAI key in keys.json.');
      const r = await fetch(`${OPENAI_BASE}/${spec.endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keys.openai}` },
        body: JSON.stringify(spec.fields),
      });
      const j = await r.json().catch(() => ({}));
      return json(res, 200, { request: spec.fields, response: j });
    }
    const created = await kieCreateTask(modelKey, settings, prompt,
      { refUrls: body.refs || [], startUrl: body.start_url || null, endUrl: body.end_url || null });
    if (created.error) return err(res, 400, created.error, created.message);
    const task = {
      id: 'local-' + Date.now().toString(36), kind: body.kind || 'image', state: 'queuing',
      model_key: modelKey, prompt, prompt_sent: prompt, settings,
      kie_task_id: created.taskId, download_url: null,
      created_at: new Date().toISOString(), provider,
    };
    data.tasks.unshift(task);
    writeJson(DATA, data);
    json(res, 200, { task, kie_request: created.request });
  },

  'GET /api/jobs': async (req, res) => {
    const id = decodeURIComponent(req.url.split('/').pop());
    const task = data.tasks.find((t) => t.kie_task_id === id || t.id === id);
    if (!task) return err(res, 404, 'not_found', 'No such job');
    if (task.kie_task_id && keys.kie) {
      const info = await kieRecord(task.kie_task_id);
      const state = info?.state || info?.status || task.state;
      task.state = state === 'success' ? 'success' : state === 'fail' ? 'failed' : 'queuing';
      if (info?.resultUrls?.length) task.download_url = info.resultUrls[0];
      writeJson(DATA, data);
    }
    json(res, 200, task);
  },

  'PUT /api/account/keys': async (req, res) => {
    const body = await readBody(req);
    for (const [name, value] of Object.entries(body)) {
      if (!value) continue;
      if (name === 'openai' && !/^sk-/.test(value)) return err(res, 422, 'invalid', 'That does not look like an OpenAI key');
      if (name === 'kie' && value.length < 20) return err(res, 422, 'invalid', 'That does not look like a KIE key');
      keys[name] = value;
    }
    writeJson(KEYS, keys);
    json(res, 200, { saved: Object.keys(body).filter((k) => body[k]) });
  },

  'DELETE /api/account/keys': async (req, res) => {
    const name = decodeURIComponent(req.url.split('/').pop());
    delete keys[name];
    writeJson(KEYS, keys);
    json(res, 200, { removed: name });
  },

  'PUT /api/settings/openai-balance': async (req, res) => {
    const body = await readBody(req);
    data.settings.openai_month_usd = Number(body.usd || 0);
    writeJson(DATA, data);
    json(res, 200, data.settings);
  },

  'PUT /api/settings/auto-mode': async (req, res) => {
    const body = await readBody(req);
    data.settings.auto_mode = Boolean(body.on ?? body.auto_mode ?? body.value);
    writeJson(DATA, data);
    json(res, 200, data.settings);
  },

  'POST /api/tasks/clear': async (req, res) => {
    const body = await readBody(req);
    const ids = data.tasks.filter((t) => !body.kind || t.kind === body.kind).map((t) => t.id);
    data.tasks = data.tasks.filter((t) => !ids.includes(t.id));
    writeJson(DATA, data);
    json(res, 200, { ids });
  },

  'POST /api/tasks/unhide-many': async (req, res) => {
    const body = await readBody(req);
    json(res, 200, { unhidden: (body.ids || []).length });
  },
};

// owner-only routes: the real app gates these behind the owner role.
const ownerOnly = [
  'GET /api/admin/people', 'GET /api/admin/invites', 'GET /api/admin/partners',
  'GET /api/admin/support', 'POST /api/admin/invite', 'POST /api/admin/partners',
];

// ---- Local sign-in: the clone is always signed in as the mirrored account and never talks to real Supabase ----
// The token is JWT-shaped (app/index.html reads its `amr` claim) but unsigned; the stub accepts any token. Its
// refresh_token is a marker, so a real session left in the browser is replaced rather than refreshed from here.
const SUPABASE_URL = (fs.readFileSync(path.join(SITE, 'config.js'), 'utf8').match(/"supabaseUrl":"([^"]+)"/) || [])[1] || '';
const LOCAL_REFRESH = 'local-clone';
function localSession() {
  const claims = readJson(path.join(HERE, 'local-claims.json'), { sub: 'local', email: account.email || 'local@clone', role: 'authenticated', amr: [] });
  const now = Math.floor(Date.now() / 1000);
  const exp = 4102444800; // 2100-01-01: the app never needs to refresh it
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const access_token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, iat: now, exp, amr: claims.amr?.length ? claims.amr : [{ method: 'password', timestamp: now }] })}.local-clone`;
  return { access_token, refresh_token: LOCAL_REFRESH, expires_at: exp };
}
function localUser() {
  const rec = readJson(path.join(LIVE_STATE, 'supabase-user.json'), null);
  let u;
  try { u = JSON.parse(rec.body); } catch { u = { id: 'local', email: account.email || 'local@clone', user_metadata: {}, created_at: null }; }
  // The name the person chose on first run (account.json `name`) is what the header shows.
  if (account.name) u.user_metadata = { ...(u.user_metadata || {}), full_name: account.name, name: account.name };
  return u;
}
function bootstrapPage(search = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Create Studio</title>
<meta name="theme-color" content="#BFBFBF"><style>html{background:#BFBFBF}</style></head><body>
<script>(async () => {
  const S = ${JSON.stringify(localSession())};
  try { const cur = JSON.parse(localStorage.getItem('cs_session') || 'null');
    if (!cur || cur.refresh_token !== S.refresh_token) localStorage.setItem('cs_session', JSON.stringify(S)); } catch (e) {}
  try { if ('serviceWorker' in navigator) { await navigator.serviceWorker.register('/__clone-sw.js', { scope: '/' }); await navigator.serviceWorker.ready; } } catch (e) {}
  location.replace('/app' + ${JSON.stringify(search)} + location.hash);
})();</script></body></html>`;
}
function cloneServiceWorker() {
  return `// Local clone only: answers the app's Supabase Auth calls so the clone never reaches the real login service.
const SUPA = ${JSON.stringify(SUPABASE_URL)};
const USER = ${JSON.stringify(localUser())};
const SESSION = ${JSON.stringify(localSession())};
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (!SUPA || u.origin !== SUPA) return;
  const j = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
  if (u.pathname === '/auth/v1/user' && e.request.method === 'GET') return e.respondWith(j(200, USER));
  if (u.pathname === '/auth/v1/token') return e.respondWith(j(200, { ...SESSION, token_type: 'bearer', expires_in: SESSION.expires_at - Math.floor(Date.now() / 1000), user: USER }));
  if (u.pathname === '/auth/v1/logout') return e.respondWith(new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*' } }));
  e.respondWith(j(404, { msg: 'Not available in the local clone' }));
});
`;
}


// One file with byte ranges (a <video> asks for ranges to seek, as live's Worker serves them).
function sendFile(req, res, p, type, extra = {}) {
  const size = fs.statSync(p).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (m && (m[1] || m[2])) {
    let start; let end;
    if (m[1]) { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
    else { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...extra, 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
    return req.method === 'HEAD' ? res.end() : fs.createReadStream(p, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...extra, 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
  return req.method === 'HEAD' ? res.end() : fs.createReadStream(p).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  if (ownerOnly.includes(req.method + ' ' + pathname) || pathname.startsWith('/api/admin/')) {
    return err(res, 403, 'owner_only', 'Only Christian can use this');
  }

  // CLONE_LOG_API=1 logs every /api answer that is not a 2xx, to find routes the mirrored app calls that are missing.
  if (process.env.CLONE_LOG_API === '1' && pathname.startsWith('/api/')) {
    res.on('finish', () => { if (res.statusCode >= 300) console.log('[api]', res.statusCode, req.method, pathname + url.search); });
  }
  if (req.method !== 'GET' && pathname.startsWith('/api/')) {
    console.log(new Date().toISOString(), req.method, pathname, 'port', req.socket.remotePort, 'ref', req.headers.referer || '-', 'ua', (req.headers['user-agent'] || '-').slice(0, 60));
  }

  // The MCP server, mirrored from the live one (server/mcp.mjs).
  if (pathname === '/mcp') return mcpRoute(req, res, readRaw);
  if (pathname.startsWith('/api/upload/') && await uploadRoute(req, res, pathname)) return;

  // Stored files (uploads, product photos, made clips), served like live's /dl/ links.
  if (req.method === 'GET' && pathname.startsWith('/dl/')) {
    const p = store.filePath(pathname);
    if (!p) return err(res, 404, 'not_found', 'That file is gone');
    const stat = fs.statSync(p);
    const type = MIME_OF[path.extname(p).slice(1).toLowerCase()] || 'application/octet-stream';
    const disp = url.searchParams.get('d') === '1' ? { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(url.searchParams.get('n') || path.basename(p))}` } : {};
    return sendFile(req, res, p, type, disp);
  }

  // The local backend's routes come before any recording, so what the tabs change is what they read back.
  if (pathname.startsWith('/api/') && await localApi.handle(req, res, url)) return;

  // Recorded live responses (verify/capture-live-state.mjs): the real account's read-only GETs, served as-is
  // so lists and detail pages match the live site. Exact path+query first, then path alone.
  if (req.method === 'GET' && pathname.startsWith('/api/')) {
    for (const u of [pathname + url.search, pathname]) {
      const f = path.join(LIVE_STATE, ('GET ' + u).replace(/[\/?=&: ]+/g, '_') + '.json');
      if (fs.existsSync(f)) {
        const rec = JSON.parse(fs.readFileSync(f, 'utf8'));
        const body = Buffer.from(rec.body);
        res.writeHead(rec.status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length });
        return res.end(body);
      }
    }
  }

  const key = req.method + ' ' + pathname;
  if (routes[key]) {
    try { return await routes[key](req, res); }
    catch (e) { return err(res, 500, 'server_error', String(e && e.message || e)); }
  }

  // dynamic routes
  let m;
  if ((m = pathname.match(/^\/api\/projects\/([^/]+)\/tiles$/)) && req.method === 'GET') {
    return json(res, 200, { items: data.tasks.filter((t) => t.project_id === m[1]) });
  }
  if ((m = pathname.match(/^\/api\/jobs\/([^/]+)$/)) && req.method === 'GET') {
    return routes['GET /api/jobs']({ ...req, url: '/api/jobs/' + m[1] }, res);
  }

  // The clone opens straight into the studio, already signed in: / and /login serve a bootstrap page that seeds a
  // local-only session and installs /__clone-sw.js, then goes to /app. The real pages stay at /index.html and
  // /login.html. Nothing here touches site/ — the served site bytes stay identical to the live site.
  // CLONE_LANDING_AT_ROOT=1 serves the untouched landing page at "/" instead of the studio
  // bootstrap, so the fidelity benchmark can compare "/" against the live site's "/" with the
  // same bytes on both sides. The studio still lives at /app.
  if (req.method === 'GET' && pathname === '/' && LANDING_AT_ROOT) {
    return sendFile(req, res, path.join(SITE, 'index.html'), MIME['.html']);
  }
  if (req.method === 'GET' && (pathname === '/' || pathname === '/login')) {
    const body = Buffer.from(bootstrapPage(url.search));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    return res.end(body);
  }
  if (req.method === 'GET' && pathname === '/__clone-sw.js') {
    const body = Buffer.from(cloneServiceWorker());
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'Service-Worker-Allowed': '/' });
    return res.end(body);
  }
  // Subscription / billing UI hidden in the clone (server/clone-overlay.css), linked into the studio page below.
  // First-run name: the app asks once what to call the person and keeps it in account.json (never in the repo).
  if (pathname === '/api/local/profile') {
    if (req.method === 'GET') return json(res, 200, { name: account.name || null });
    if (req.method === 'POST') {
      let raw = ''; for await (const c of req) raw += c;
      let name = ''; try { name = String(JSON.parse(raw || '{}').name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60); } catch {}
      if (!name) return json(res, 400, { error: 'name_required' });
      account = { ...readJson(path.join(HERE, '..', 'account.json'), {}), name };
      writeJson(path.join(HERE, '..', 'account.json'), account);
      return json(res, 200, { name });
    }
  }
  if (req.method === 'GET' && pathname === '/__clone.js') {
    const body = fs.readFileSync(path.join(HERE, 'clone-overlay.js'));
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    return res.end(body);
  }
  if (req.method === 'GET' && pathname === '/__clone.css') {
    const body = fs.readFileSync(path.join(HERE, 'clone-overlay.css'));
    res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    return res.end(body);
  }
  if (req.method === 'GET' && /^\/app(\/|\/index\.html)?$/.test(pathname)) {
    const html = fs.readFileSync(path.join(SITE, 'app', 'index.html'), 'utf8')
      .replace('</head>', '  <link rel="stylesheet" href="/__clone.css">\n  <script src="/__clone.js" defer></script>\n</head>');
    const body = Buffer.from(html);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    return res.end(body);
  }

  // Rendr's config turns on in-house billing (Rendr Dollars) and ends own keys on a date. The clone runs on its own keys,
  // so it is served with those two switched off; site/config.js itself stays byte-identical to live.
  if (req.method === 'GET' && pathname === '/config.js') {
    const src = fs.readFileSync(path.join(SITE, 'config.js'), 'utf8')
      .replace('"inhouseLive":true', '"inhouseLive":false').replace(/,"keysEndAt":"[^"]*"/, '');
    const body = Buffer.from(src);
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    return res.end(body);
  }

  // Live's agent-setup.md sends agents to the online connector; the clone serves its own, pointing at this server's /mcp.
  if (req.method === 'GET' && (pathname === '/agent-setup.md' || pathname === '/agent-setup')) {
    const origin = `http://127.0.0.1:${PORT}`;
    const body = Buffer.from(fs.readFileSync(path.join(HERE, 'agent-setup.local.md'), 'utf8').replaceAll('{{ORIGIN}}', origin));
    res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    return res.end(body);
  }

  // static
  let file = pathname;
  const abs = path.join(SITE, file.replace(/^\/+/, ''));
  if (!abs.startsWith(SITE)) return err(res, 403, 'forbidden', 'nope');
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
    const ext = path.extname(abs).toLowerCase();
    return sendFile(req, res, abs, MIME[ext] || 'application/octet-stream');
  }
  // extensionless pages
  for (const cand of [path.join(SITE, (file.replace(/^\/+/, '')) + '.html'),
                      path.join(SITE, file.replace(/^\/+/, ''), 'index.html')]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      const body = fs.readFileSync(cand);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length });
      return res.end(body);
    }
  }
  err(res, 404, 'not_found', 'No such route');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Create Studio clone on http://127.0.0.1:${PORT}`);
  console.log(`  KIE key   : ${keys.kie ? 'set' : 'MISSING (keys.json)'}`);
  console.log(`  OpenAI key: ${keys.openai ? 'set' : 'MISSING (keys.json)'}`);
  console.log(`  models    : ${Object.keys(MODELS).length} in the registry`);
});
