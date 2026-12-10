// providers/registry.mjs — the provider table + per-model fallback chains.
//
// The app's own registry (site/shared/models.js) stays the catalogue: model keys,
// labels, prices and the three native builders. This file only says WHERE a model
// can run, so a provider can die without taking a model with it.
//
// A route is "provider:hostModelId". The first route of a model is the registry's
// own provider; the rest are failsafes, tried in order.

export const providers = {
  kie: (await import('./kie.mjs')).kie,
  openai: (await import('./openai.mjs')).openai,
  elevenlabs: (await import('./elevenlabs.mjs')).elevenlabs,
  flow: (await import('./flow.mjs')).flow,
};

// Models that run on the user's own Google account first (provider flow), with the registry's KIE route after it.
// FLOW_ENABLED=0 turns this off.
const FLOW_FIRST = new Set(['nano-banana-2', 'nano-banana-2-1', 'nano-banana-pro', 'gemini-omni-flash-1-2', 'gemini-omni-flash-1-1']);
const flowOn = () => process.env.FLOW_ENABLED !== '0';

// Providers researched but not yet implemented. Listed so the router reports
// "route known, adapter missing" instead of pretending the model is unavailable.
export const pendingAdapters = {
  higgsfield: { label: 'Higgsfield', note: 'needs a Google login (2FA) in the panel profile - no broker record yet, so no adapter' },
  veo: { label: 'Google Veo / Flow', note: 'needs a Google login in the panel profile - 50 Flow credits/day per account' },
  syntx: { label: 'Syntx.ai', note: 'panel reports a technical issue and has no broker record' },
  ai33: { label: 'AI33 (ElevenLabs)', note: 'audio reseller, credentials only - the app keeps its own elevenlabs adapter' },
  hailuo: { label: 'Hailuo (MiniMax)', note: 'internal submit/status endpoints known, adapter not built yet' },
  freepik: { label: 'Freepik / Magnific', note: 'catalogue + limits known (/app/api/v2/ai-models, /app/api/limits), generate adapter not built yet' },
  segmind: { label: 'Segmind', note: 'NO free tier - $10 minimum purchase (pricing page verified 2026-11-22). Kept as a paid failsafe, not a farm target. Covers Nano Banana, Seedream 5, Kling, Seedance, Omni Flash, GPT Image 2' },
  wavespeed: { label: 'WaveSpeedAI', note: '$1 on signup, no card; Seedream 5, Kling Image 4.0, Kling video 4.0, Seedance 2.5/2.0, GPT Image 2' },
  piapi: { label: 'PiAPI', note: '$0.50, GitHub signup; Nano Banana, Seedream, Kling, Seedance (no Suno)' },
  novita: { label: 'Novita AI', note: 'voucher + $10 referral; Seedream 5.0 Lite, Kling 3.0' },
  aistudio: { label: 'Google AI Studio', note: 'real free tier for Nano Banana image; Omni video is paid-only' },
  chatgpt_web: { label: 'ChatGPT web2api', note: 'session-based route for the GPT Image family when OpenAI gives no free credit' },
  suno_web: { label: 'Suno web2api', note: 'Suno v6 is currently confirmed only on KIE' },
  flow: { label: 'Google Flow', note: '50 Flow credits/day per Google account, no card. Omni Flash 1.2 = 3 cr/s @720p (24 cr per 8 s clip -> 2 clips/day) or 1 cr/s @360p (8 cr -> 6 clips/day); Veo 3.1 Lite 10 cr/clip. Web app, needs a web2api driver' },
};

// Failsafe chains, per registry model key. The first entry is the registry's own
// provider (filled in automatically); the rest are tried when it fails.
export const FALLBACKS = {
  // OpenAI's own API gives no free credit for GPT Image 2, so the farm hosts and
  // a ChatGPT-session wrapper are the only free routes.
  'gpt-image-2': ['segmind:gpt-image-2', 'wavespeed:gpt-image-2', 'chatgpt_web:gpt-image-2'],
  'gpt-image-2-5-sunburst': ['segmind:gpt-image-2-5-sunburst', 'wavespeed:gpt-image-2-5'],
  'gpt-image-2-5-flare': ['segmind:gpt-image-2-5-flare', 'wavespeed:gpt-image-2-5'],
  'gpt-image-2-6-sunburst': ['segmind:gpt-image-2-6-sunburst', 'wavespeed:gpt-image-2-6'],
  'gpt-image-2-6-flare': ['segmind:gpt-image-2-6-flare', 'wavespeed:gpt-image-2-6'],
  // The KIE twins of the GPT models: same picture, different host.
  'gpt-image-2-kie': ['segmind:gpt-image-2', 'wavespeed:gpt-image-2'],

  // Gemini Omni Flash has no free API tier anywhere (AI Studio: "not available";
  // Segmind: no free tier, $10 minimum; Cloudflare: not free). The two card-free
  // routes are Google Flow (50 cr/day per Google account) and KIE's 80 signup
  // credits (1.11 clips of Omni 720p/8s per account) - both need a Google account.
  'gemini-omni-flash-1-2': ['segmind:gemini-omni-flash-1-2'],
  'gemini-omni-flash-1-1': ['segmind:gemini-omni-flash-1-1'],

  'nano-banana-2': ['aistudio:gemini-nano-banana-2', 'segmind:nano-banana-2', 'wavespeed:google/nano-banana-2'],
  'nano-banana-2-1': ['aistudio:gemini-nano-banana-2.1', 'segmind:nano-banana-2', 'wavespeed:google/nano-banana-2.1'],
  'nano-banana-pro': ['aistudio:gemini-3-pro-image', 'segmind:nano-banana-pro', 'wavespeed:google/nano-banana-pro'],

  'seedream-5-pro': ['wavespeed:bytedance/seedream-v5.0-pro', 'segmind:seedream-5-pro', 'piapi:seedream-5-pro'],
  'seedream-5-flash': ['wavespeed:bytedance/seedream-v5.0-flash', 'segmind:seedream-5-flash'],
  'seedream-5-lite': ['wavespeed:bytedance/seedream-v5.0-lite', 'segmind:seedream-5-lite', 'piapi:seedream-5-lite', 'novita:seedream-5.0-lite'],
  'seedream-5-5': ['wavespeed:bytedance/seedream-v5.5', 'segmind:seedream-5.5'],

  'kling-image-4': ['wavespeed:kwaivgi/kling-image-v4.0/text-to-image'],
  'kling-4': ['wavespeed:kwaivgi/kling-v4.0/text-to-video', 'segmind:kling-4'],
  'kling-3': ['wavespeed:kwaivgi/kling-v3.0/video', 'segmind:kling-3'],
  'kling-3-turbo': ['wavespeed:kwaivgi/kling-v3-turbo', 'segmind:kling-3-turbo', 'piapi:kling-3.0-turbo'],

  'seedance-2-5': ['wavespeed:bytedance/seedance-2.5/text-to-video', 'segmind:seedance-2.5', 'piapi:seedance-2.5'],
  'seedance-2-5-flash': ['wavespeed:bytedance/seedance-2.5-flash', 'segmind:seedance-2.5-flash'],
  'seedance-2': ['wavespeed:bytedance/seedance-2.0/mini', 'segmind:seedance-2.0', 'piapi:seedance-2.0'],

  // minimax_design is NOT in the chain: a Design account needs paid/bonus credits.
  // It stays registered as an adapter for when REA finds a genuinely free path.
  'minimax-h3-image': ['segmind:minimax-h3-image'],

  'grok-imagine-1-5': ['segmind:grok-imagine-video-1-5'],

  'suno-v6': ['suno_web:suno-v6'],
  'suno-v6-mini': ['suno_web:suno-v6-mini'],
  'suno-v6-wild': ['suno_web:suno-v6-wild'],

  'eleven-v4': ['segmind:elevenlabs-v4', 'aistudio:elevenlabs-v4'],
  'eleven-v3': ['segmind:elevenlabs-v3'],
  'eleven-multilingual-v2': ['segmind:elevenlabs-multilingual-v2'],
  'eleven-flash-v2-5': ['segmind:elevenlabs-flash-v2-5'],
};

/** Ordered route chain for one registry model key. */
export function routesFor(modelKey, registry) {
  const chain = [];
  if (flowOn() && FLOW_FIRST.has(modelKey)) chain.push({ provider: 'flow', hostModelId: null, primary: false, unlimited: true });
  const primary = registry?.[modelKey]?.provider || null;
  if (primary) chain.push({ provider: primary, hostModelId: null, primary: true });
  for (const raw of FALLBACKS[modelKey] || []) {
    const [provider, ...rest] = raw.split(':');
    chain.push({ provider, hostModelId: rest.join(':') || null, primary: false });
  }
  return chain;
}
