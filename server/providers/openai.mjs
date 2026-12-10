// providers/openai.mjs — OpenAI image adapter (synchronous)
const BASE = 'https://api.openai.com/v1';

const err = (status, message, body) => {
  const e = new Error(message || `openai ${status}`);
  e.provider = 'openai';
  e.status = status;
  e.body = body;
  return e;
};

export const openai = {
  id: 'openai',
  label: 'OpenAI',
  auth: 'api_key',
  families: ['gpt'],

  build({ modelKey, settings, prompt, refs = [] }, ctx) {
    const { buildOpenAIRequest } = ctx.models;
    const spec = buildOpenAIRequest(modelKey, settings, prompt, refs.length);
    return { endpoint: spec.endpoint, fields: spec.fields };
  },

  async submit(spec, { key, fetchImpl = fetch }) {
    const r = await fetchImpl(`${BASE}/${spec.endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key.secret}` },
      body: JSON.stringify(spec.fields),
    });
    const text = await r.text();
    let j = {};
    try { j = JSON.parse(text); } catch {}
    if (!r.ok) {
      // 401 -> bad key, 429 -> rate limit, 402/insufficient_quota -> out of credit
      const code = j?.error?.code || '';
      const status = r.status;
      const quota = /insufficient_quota|billing|credit/i.test(code + ' ' + (j?.error?.message || ''));
      throw err(status, j?.error?.message || `openai ${status}`, { quota, code, body: j });
    }
    const url = j?.data?.[0]?.url || null;
    const b64 = j?.data?.[0]?.b64_json || null;
    return { providerTaskId: j?.id || null, state: 'success', url, b64, usage: j?.usage || null };
  },
};
