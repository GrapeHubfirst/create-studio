// providers/elevenlabs.mjs — ElevenLabs voice adapter (synchronous)
const BASE = 'https://api.elevenlabs.io/v1';

const err = (status, message, extra = {}) => {
  const e = new Error(message || `elevenlabs ${status}`);
  e.provider = 'elevenlabs';
  e.status = status;
  Object.assign(e, extra);
  return e;
};

export const elevenlabs = {
  id: 'elevenlabs',
  label: 'ElevenLabs',
  auth: 'api_key',
  families: ['eleven'],

  build({ modelKey, settings, prompt, voiceId }, ctx) {
    const { buildElevenRequest } = ctx.models;
    const spec = buildElevenRequest(modelKey, settings, prompt, voiceId);
    return { voiceId: spec.voiceId, body: spec.body };
  },

  async submit(spec, { key, fetchImpl = fetch }) {
    const r = await fetchImpl(`${BASE}/text-to-speech/${encodeURIComponent(spec.voiceId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'xi-api-key': key.secret },
      body: JSON.stringify(spec.body),
    });
    if (!r.ok) {
      const text = await r.text().catch(() => '');
      const quota = /quota|credits|subscription/i.test(text);
      throw err(r.status, text.slice(0, 200) || `elevenlabs ${r.status}`, { quota });
    }
    const buf = Buffer.from(await r.arrayBuffer());
    return {
      providerTaskId: null,
      state: 'success',
      bytes: buf,
      mime: 'audio/mpeg',
      cost: Math.ceil((spec.body?.text?.length || 0)),
    };
  },
};
