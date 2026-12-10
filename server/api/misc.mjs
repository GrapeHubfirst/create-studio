// Small routes: the tutorial tour, support messages, voices, and the agent status the top bar shows
// (listening = the AI agent called wait_for_regen_requests lately; asks = its ask_user questions).
import { fail } from '../http-router.mjs';

// The tour parts this account had already seen on live (GET /api/tour, recorded).
const LIVE_SEEN = {
  edit: true, audio: true, image: true, uploader: true, 'video-edit': true, 'video-plan': true, 'uploader-ad': true,
  'video-image': true, 'video-swipe': true, 'video-video': true, 'video-brands': true, 'audio-download': true,
};
const LISTEN_MS = 70000;

export async function miscApi(r, S, areas, { keys, data }) {
  const d = () => S.db;
  r.get('/api/tour', (ctx) => ctx.json(200, { seen: { ...(d().tour_reset ? {} : LIVE_SEEN), ...d().tour } }));
  r.post('/api/tour/seen', async (ctx) => {
    const { parts = [] } = await ctx.body();
    for (const p of Array.isArray(parts) ? parts : []) if (typeof p === 'string' && p.length <= 60) d().tour[p] = true;
    S.save();
    ctx.json(200, { seen: { ...(d().tour_reset ? {} : LIVE_SEEN), ...d().tour } });
  });
  r.post('/api/tour/reset', (ctx) => { d().tour = {}; d().tour_reset = true; S.save(); ctx.json(200, { seen: {} }); });

  r.post('/api/support', async (ctx) => {
    const { kind, message, context, shot } = await ctx.body();
    if (!String(message || '').trim()) fail(400, 'empty', 'Write a message first');
    (d().support ||= []).push({ id: S.uuid(), kind, message: String(message).slice(0, 5000), context, has_shot: Boolean(shot), created_at: S.now() });
    S.save();
    ctx.json(200, { ok: true });
  });

  // The agent's state for the top bar (D-88): listening when it polled for requests in the last minute or so.
  const agentState = () => ({
    listening: Boolean(d().agent_polled_at && Date.now() - Date.parse(d().agent_polled_at) < LISTEN_MS),
    listening_ms: d().agent_polled_at ? Math.max(0, LISTEN_MS - (Date.now() - Date.parse(d().agent_polled_at))) : 0,
    seen: Boolean(d().agent_polled_at) || true,
    asks: d().asks, asked_at: d().asked_at,
    auto_mode: data.settings.auto_mode,
  });
  r.get('/api/agent', (ctx) => ctx.json(200, agentState()));

  // Finished work since a time, for the desktop app's "ready" notifications: ads that rendered (or failed) and clips
  // that finished. `hash` is the studio address that opens it. The app asks with the `now` it was last given, so each
  // item is announced once.
  r.get('/api/events', (ctx) => {
    const since = Date.parse(ctx.query.get('since') || '') || Date.now();
    const items = [];
    for (const o of d().edit_outputs || []) {
      if (!o.finished_at || Date.parse(o.finished_at) <= since || o.hidden_at || !['success', 'failed'].includes(o.state)) continue;
      if (o.state === 'success' && o.superseded_by) continue;
      items.push({ kind: 'ad', id: o.id, title: o.name, state: o.state, at: o.finished_at, hash: `edit/${o.edit_id}`, detail: o.state === 'failed' ? o.fail_msg : null });
    }
    // clips: one note per batch, not one per clip
    const byJob = new Map();
    for (const t of d().tasks || []) {
      if (!t.finished_at || Date.parse(t.finished_at) <= since || t.hidden_at || !['success', 'failed'].includes(t.state)) continue;
      const k = t.job_id || t.id; const g = byJob.get(k) || { t, ok: 0, bad: 0, at: t.finished_at };
      if (t.state === 'success') g.ok++; else g.bad++;
      if (t.finished_at > g.at) g.at = t.finished_at; byJob.set(k, g);
    }
    for (const [k, g] of byJob) {
      const kind = g.t.kind === 'video' ? 'video' : g.t.kind === 'audio' ? 'audio' : 'image';
      items.push({ kind, id: k, title: g.t.label, state: g.bad && !g.ok ? 'failed' : 'success', at: g.at, count: g.ok + g.bad, failed: g.bad, hash: g.t.project_id ? `dashboard/${g.t.project_id}` : kind, detail: g.bad ? g.t.fail_msg : null });
    }
    items.sort((a2, b2) => a2.at.localeCompare(b2.at));
    ctx.json(200, { now: new Date().toISOString(), items });
  });

  // Voices come from the user's own ElevenLabs account; without a key live answers 422 with this sentence.
  const NO_ELEVEN = 'Add your ElevenLabs key first: click your profile in the top right corner, then API keys';
  r.get('/api/voices', async (ctx) => {
    if (!keys().elevenlabs) fail(422, 'keys_missing', NO_ELEVEN);
    const res = await fetch('https://api.elevenlabs.io/v2/voices?page_size=100', { headers: { 'xi-api-key': keys().elevenlabs } });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) fail(502, 'provider', j.detail?.message || 'ElevenLabs did not answer');
    ctx.json(200, { items: (j.voices || []).map((v) => ({ id: v.voice_id, name: v.name, category: v.category, labels: v.labels || {}, preview_url: `/api/voices/${v.voice_id}/preview` })) });
  });
  r.get('/api/voices/:id/preview', async (ctx) => {
    if (!keys().elevenlabs) fail(422, 'keys_missing', NO_ELEVEN);
    const res = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(ctx.params.id)}`, { headers: { 'xi-api-key': keys().elevenlabs } });
    const j = await res.json().catch(() => ({}));
    if (!j.preview_url) fail(404, 'not_found', 'This voice has no preview');
    const a = await fetch(j.preview_url);
    const buf = Buffer.from(await a.arrayBuffer());
    ctx.res.writeHead(200, { 'Content-Type': a.headers.get('content-type') || 'audio/mpeg', 'Content-Length': buf.length });
    ctx.res.end(buf);
  });

  // A shared Swipe File link or a library item claimed after signing in: both copy into this account.
  r.post('/api/share/:token/claim', async (ctx) => {
    const f = d().swipe_files.find((x) => x.share_token === ctx.params.token && x.shared && !x.deleted_at) || fail(404, 'not_found', 'That share link has stopped working');
    ctx.json(200, { file_id: f.id, plan_id: null });
  });
  r.post('/api/library/:id/claim', (ctx) => fail(404, 'not_found', 'That library item is not in the local copy'));

  return { agentState, polled: () => { d().agent_polled_at = S.now(); S.save(); }, ask: (questions) => { d().asks = questions; d().asked_at = S.now(); S.save(); }, clearAsks: () => { if (d().asks) { d().asks = null; d().asked_at = null; S.save(); } } };
}
