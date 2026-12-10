// providers/kie.mjs — KIE.ai adapter (async task: create -> poll)
// KIE answers with HTTP 200 even on errors, so every response must read `code`.
const BASE = 'https://api.kie.ai/api/v1';

const err = (code, message, extra = {}) => {
  const e = new Error(message || `kie ${code}`);
  e.provider = 'kie';
  e.status = code;
  Object.assign(e, extra);
  return e;
};

export const kie = {
  id: 'kie',
  label: 'KIE.ai',
  auth: 'api_key',
  families: ['nano', 'seedream', 'klingimage', 'kievideo', 'omni', 'suno', 'minimax', 'gpt'],

  // registry model key -> {model, input} via the app's own builder
  build({ modelKey, settings, prompt, refs = [], startUrl, endUrl, draftTaskId }, ctx) {
    const { buildKieRequest } = ctx.models;
    const spec = buildKieRequest(modelKey, settings, prompt, { refUrls: refs, startUrl, endUrl, draftTaskId });
    return { model: spec.model, input: spec.input, endpoint: 'jobs/createTask' };
  },

  async submit(spec, { key, fetchImpl = fetch }) {
    const r = await fetchImpl(`${BASE}/jobs/createTask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key.secret}` },
      body: JSON.stringify({ model: spec.model, input: spec.input }),
    });
    const j = await r.json().catch(() => ({}));
    if (j.code && j.code !== 200) throw err(j.code, j.msg || j.message, { body: j });
    const taskId = j?.data?.taskId;
    if (!taskId) throw err(j.code || 502, 'kie returned no taskId', { body: j });
    return { providerTaskId: taskId, state: 'queued', cost: 0 };
  },

  async poll(providerTaskId, { key, fetchImpl = fetch, signal }) {
    const r = await fetchImpl(`${BASE}/jobs/recordInfo?taskId=${encodeURIComponent(providerTaskId)}`, {
      headers: { Authorization: `Bearer ${key.secret}` },
      signal,
    });
    const j = await r.json().catch(() => ({}));
    if (j.code && j.code !== 200) throw err(j.code, j.msg || j.message, { body: j });
    const data = j?.data || {};
    const state = String(data.state || '').toLowerCase();
    const urls = data.resultUrls || data.resultJson || [];
    const list = Array.isArray(urls) ? urls : typeof urls === 'string' ? [urls] : [];
    if (state === 'success') return { state: 'success', url: list[0] || null, urls: list };
    if (state === 'fail' || state === 'failed') throw err(502, 'kie task failed', { providerState: state });
    return { state: state || 'running', url: null };
  },
};
