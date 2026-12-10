// providers/wavespeed.mjs — WaveSpeedAI adapter (async: create -> poll result)
//
// One key covers the whole catalogue this app ships except Suno (which stays on the
// suno_web route): GPT Image 2 / 2.5 / 2.6, Nano Banana 2 / 2.1 / Pro, Seedream 5
// Pro / Flash / Lite / 5.5, Kling Image 4.0, Kling 4.0 / 3.0 / 3.0 Turbo, Seedance
// 2.5 / 2.5 Flash / 2.0, MiniMax H3, Grok Imagine, Gemini Omni Flash and the
// ElevenLabs voices. The host model id comes from the route ("wavespeed:<host-id>"),
// so one adapter serves every family.
const BASE = 'https://api.wavespeed.ai/api/v3';

const err = (code, message, extra = {}) => {
  const e = new Error(message || `wavespeed ${code}`);
  e.provider = 'wavespeed';
  e.status = code;
  Object.assign(e, extra);
  return e;
};

// WaveSpeed's per-model input schemas differ, but the app's own builders already
// produce the KIE field names, which WaveSpeed accepts for every parameter this app
// sets. Only the fields whose names genuinely differ are renamed here.
const RENAME = {
  image_urls: 'images',
  ref_urls: 'images',
  image_url: 'image',
  duration_seconds: 'duration',
  negative_prompt: 'negative_prompt',
};

function shapeInput(input) {
  const out = {};
  for (const [k, v] of Object.entries(input || {})) {
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[RENAME[k] || k] = v;
  }
  return out;
}

const pickUrls = (payload) => {
  const raw = payload?.outputs ?? payload?.output ?? payload?.resultUrls ?? [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === 'string' && raw) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [raw];
    } catch {
      return [raw];
    }
  }
  return [];
};

export const wavespeed = {
  id: 'wavespeed',
  label: 'WaveSpeedAI',
  auth: 'api_key',
  families: ['nano', 'seedream', 'klingimage', 'kievideo', 'omni', 'minimax', 'gpt', 'eleven', 'grok'],

  // The router passes the matched route, so the host model id (the part after
  // "/api/v3/") is known per model. Falls back to the registry key.
  build({ modelKey, settings, prompt, refs = [], startUrl, endUrl, draftTaskId }, ctx) {
    const hostModelId = ctx?.route?.hostModelId || modelKey;
    const models = ctx?.models || {};
    const family = models.MODELS?.[modelKey]?.family;

    let input;
    if (family === 'gpt' && typeof models.buildOpenAIRequest === 'function') {
      // GPT Image family: reuse OpenAI's own request shape (size, quality, refs),
      // minus the model name — WaveSpeed takes the model from the URL.
      const spec = models.buildOpenAIRequest(modelKey, settings, prompt, refs.length);
      const { model: _model, ...fields } = spec.fields || {};
      input = { ...fields, prompt, images: refs };
    } else {
      const spec = models.buildKieRequest?.(modelKey, settings, prompt, {
        refUrls: refs, startUrl, endUrl, draftTaskId,
      });
      input = spec?.input || { prompt };
    }

    return { hostModelId, input: shapeInput(input) };
  },

  async submit(spec, { key, fetchImpl = fetch }) {
    const r = await fetchImpl(`${BASE}/${spec.hostModelId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key.secret}` },
      body: JSON.stringify(spec.input),
    });
    const text = await r.text();
    let j = {};
    try { j = JSON.parse(text); } catch {}
    if (r.status === 401 || r.status === 403) throw err(401, j?.message || 'wavespeed key rejected', { body: j, quota: false });
    if (r.status === 402 || r.status === 429) {
      throw err(r.status, j?.message || `wavespeed ${r.status}`, { body: j, quota: r.status === 402, rateLimited: r.status === 429 });
    }
    if (!r.ok) throw err(r.status, j?.message || `wavespeed ${r.status}`, { body: j });
    if (j.code !== undefined && Number(j.code) !== 0) {
      throw err(j.code, j.message || `wavespeed ${j.code}`, { body: j });
    }
    const id = j?.data?.id;
    if (!id) throw err(502, 'wavespeed returned no prediction id', { body: j });
    // A few image models answer synchronously with outputs already present.
    const urls = pickUrls(j.data);
    if (urls.length) return { providerTaskId: id, state: 'success', url: urls[0], urls, cost: 0 };
    return { providerTaskId: id, state: 'queued', cost: 0 };
  },

  async poll(providerTaskId, { key, fetchImpl = fetch, signal }) {
    const r = await fetchImpl(`${BASE}/predictions/${encodeURIComponent(providerTaskId)}/result`, {
      headers: { Authorization: `Bearer ${key.secret}` },
      signal,
    });
    const text = await r.text();
    let j = {};
    try { j = JSON.parse(text); } catch {}
    if (!r.ok) throw err(r.status, j?.message || `wavespeed ${r.status}`, { body: j });
    if (j.code !== undefined && Number(j.code) !== 0) {
      throw err(j.code, j.message || `wavespeed ${j.code}`, { body: j });
    }
    const d = j?.data || {};
    const state = String(d.status || '').toLowerCase();
    const urls = pickUrls(d);
    if (['completed', 'succeeded', 'success'].includes(state)) {
      return { state: 'success', url: urls[0] || null, urls };
    }
    if (['failed', 'error', 'canceled', 'cancelled', 'timeout'].includes(state)) {
      throw err(502, d.error || 'wavespeed task failed', { providerState: state, body: d });
    }
    return { state: state || 'running', url: null };
  },
};
