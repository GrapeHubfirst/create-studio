// Model registry. Shared by browser and Worker.
// KIE models: from the live KIE schemas fetched 2026-10-08 (PRD §9).
// GPT models: sent straight to OpenAI since 2026-10-09 for the real Low/Medium/High fidelity setting.
export const CREDIT_USD = 0.005;
// ElevenLabs bills in its own credits: Creator is $22 for 100,000 ($0.00022 each), Pro $99 for 500,000 ($0.000198).
// An estimate, used only for the team's caps and the cost shown in dollars (PRD create-studio-audio §9.2).
export const ELEVEN_USD_PER_CREDIT = 0.0002;

const GPT_RATIOS = ['auto', '1:1', '3:2', '2:3', '4:3', '3:4', '5:4', '4:5', '16:9', '9:16', '2:1', '1:2', '21:9', '9:21'];
const NB2_RATIOS = ['auto', '1:1', '2:3', '3:2', '1:4', '4:1', '3:4', '4:3', '4:5', '5:4', '1:8', '8:1', '9:16', '16:9', '21:9'];
const NBPRO_RATIOS = ['auto', '1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const IMAGE_RES = ['1K', '2K', '4K'];
// Seedream 5.0 (KIE schemas fetched 2026-10-09): eight ratios, no Auto; up to 10 references (Lite 14).
const SEEDREAM_RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '2:3', '3:2', '21:9'];
export const BACKGROUNDS = ['auto', 'opaque', 'transparent'];

// OpenAI fidelity (its "quality" setting), as Higgsfield names it.
export const FIDELITY = [
  { id: 'low', label: 'Low', hint: 'Fastest and cheapest' },
  { id: 'medium', label: 'Medium', hint: 'Balanced visuals' },
  { id: 'high', label: 'High', hint: 'Best visual fidelity' },
];
// Under the settings while a GPT model runs on its KIE twin (no OpenAI key), in the Image and Plan tabs, until the key
// is added. Christian's words, 2026-11-15.
export const FIDELITY_NOTE = 'Lower quality without your OpenAI key. Fidelity sets how much detail GPT puts in each image. Add your OpenAI key to use the Fidelity option.';
export const needsFidelityNote = (modelKey) => Boolean(MODELS[modelKey]?.twinOf);
// Long side in pixels for each resolution (KIE's GPT 4K was 2160x3840, so 4K uses 3840 here too).
export const LONG_SIDE = { '1K': 1024, '2K': 2048, '4K': 3840 };
// OpenAI's charge for one 9:16 GPT Image 2 image with no references, in dollars, by fidelity and resolution: the
// median of the real charges (openaiUsdFromUsage) over the 30 days to 2026-11-17 (medium 2K 1,908 images, high 2K 492,
// high 1K 7, high 4K 4; medium 1K from 88 square ones divided by the 1:1 shape factor), else the 2026-10-09 token
// measurements (low, medium 4K). Each size's charge is exact (10th and 90th percentiles within 1%) and includes the
// prompt's text tokens. Until 2026-11-17 the estimate counted output tokens only, with every shape and 1K priced as 2K.
const OPENAI_BASE_USD = {
  low: { '1K': 0.0051, '2K': 0.0051, '4K': 0.012 },
  medium: { '1K': 0.0212, '2K': 0.0436, '4K': 0.1022 },
  high: { '1K': 0.1067, '2K': 0.1706, '4K': 0.4014 },
};
// Each reference image adds the same image input, about 1,500 tokens at $8 per 1M: measured +$0.0121 a reference, the
// same at medium and high and for Sunburst, straight from 1 to 8 references (2026-11-17, 2,900 images). It was left
// out, so an image with 3 references cost 1.8 times its estimate at medium.
export const OPENAI_REF_USD = 0.0121;
// Sunburst has GPT Image 2's token prices (OpenAI's model page) but makes far fewer output tokens: $0.0429 at high 2K
// where GPT Image 2 makes $0.1706 (38 images, 2026-11-17). Flare has no charges yet, so it keeps GPT Image 2's.
// GPT Image 2.6 Flare and Sunburst (added 2026-11-18) keep GPT Image 2's too: the same token prices on OpenAI's model
// pages and no OpenAI charges yet (the team's OpenAI balance was empty that day). Their KIE twins' charges put both at
// about 0.84 times GPT Image 2 at medium, so this estimate errs a little high.
const OPENAI_BASE_SCALE = { 'gpt-image-2-5-sunburst': 0.25 };

const gpt = (key, label, openaiModel) => ({
  key, label, kind: 'image', family: 'gpt', provider: 'openai', openaiModel,
  maxRefs: 16, ratios: GPT_RATIOS, excludeAt: {}, resolutions: IMAGE_RES,
  backgroundAt: IMAGE_RES, fidelity: true,
  defaults: { aspect_ratio: '9:16', resolution: '2K', background: 'auto', quality: 'high' },
});
// The same GPT model through KIE, for a customer with no OpenAI key (2026-11-08). Same name, priced in KIE credits, no
// Fidelity (KIE has none), background at 1K only (KIE schemas read 2026-11-08). Hidden from the model lists: routeModel
// swaps it in, so the person still picks "GPT Image 2".
const GPT25_KIE_RATIOS = ['auto', '1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16', '21:9'];
const gptKie = (of, label, kieBase, ratios, excludeAt, extra = {}) => ({
  key: `${of}-kie`, label, kind: 'image', family: 'gpt', provider: 'kie', twinOf: of,
  kie: { t2i: `${kieBase}-text-to-image`, i2i: `${kieBase}-image-to-image` },
  refsField: 'input_urls', maxRefs: 16, ratios, excludeAt, resolutions: IMAGE_RES, price: { '1K': 6, '2K': 10, '4K': 16 },
  backgroundAt: ['1K'],
  defaults: { aspect_ratio: '9:16', resolution: '2K', background: 'auto' },
  ...extra,
});
// GPT Image 2.6 on KIE (schemas and charges read 2026-11-18): ids are `gpt-image-2-6/<flare|sunburst>-text-to-image`,
// all 14 ratios here (KIE also has 3:1 and 1:3), transparent background at 2K as well as 1K (a 2K one was made), and
// billed by tokens at KIE's medium quality, the same for Flare and Sunburst. `price` is the measured 9:16 charge
// (1K 5.01 and 5.16, 2K 6.57, 4K 15.44); `shapePriced` scales it as an OpenAI image's shape does (1:1 2K was 15.92,
// 2.42 times; 9:21 4K 8.93), and each reference image added 1.87 credits at 2K.
const GPT26_KIE = { price: { '1K': 5.1, '2K': 6.6, '4K': 15.4 }, shapePriced: true, refCredits: 1.9, backgroundAt: IMAGE_RES };
const nano = (key, label, maxRefs, ratios, price, defaultRatio) => ({
  key, label, kind: 'image', family: 'nano', provider: 'kie',
  kie: { t2i: key, i2i: key },
  refsField: 'image_input', maxRefs,
  ratios, excludeAt: {}, resolutions: IMAGE_RES, price,
  backgroundAt: [], outputFormat: 'png',
  defaults: { aspect_ratio: defaultRatio, resolution: '1K' },
});

// Seedream picks its size through its own field: Pro and Lite use "quality", Flash uses "size".
const seedream = (key, label, kieBase, { resolutions, resField, resMap, price, maxRefs, refExtraCredits = 0, maxPrompt = 5000, ...extra }) => ({
  key, label, kind: 'image', family: 'seedream', provider: 'kie',
  kie: { t2i: `${kieBase}-text-to-image`, i2i: `${kieBase}-image-to-image` },
  refsField: 'image_urls', maxRefs, refExtraCredits, maxPrompt, minPrompt: 4,
  ratios: SEEDREAM_RATIOS, excludeAt: {}, resolutions, resField, resMap, price,
  backgroundAt: [], outputFormat: 'png',
  defaults: { aspect_ratio: '9:16', resolution: resolutions[resolutions.length - 1] },
  ...extra,
});

// Image models added 2026-11-18 (Christian: "add all the new models"), each from its KIE schema and real charges that
// day. `refCredits` is what each reference image adds; `px` the long side a 9:16 image really came back at, for the
// Resolution menu. MiniMax H3's 4K PNG was 50 MB, over what Download cleans (worker/files.js CLEAN_MAX_BYTES), so 4K
// is asked for as JPEG (`outputFormatAt`). Kling Image 4.0 answers PNG at 2K and 4K (25 MB) and JPEG at 8K (5 MB).
const MINIMAX_RATIOS = ['auto', '1:1', '5:4', '4:3', '3:2', '16:9', '21:9', '4:5', '3:4', '2:3', '9:16'];
const KLING_IMAGE_RATIOS = ['auto', '9:16', '2:3', '3:4', '1:1', '4:3', '3:2', '16:9', '21:9'];

const SEEDANCE_RATIOS = ['9:16', '16:9', '1:1', '4:3', '3:4', '21:9', 'auto'];
// Suno through KIE (schema read 2026-11-03): one request returns 2 versions for 12 credits. "Write them for me" sends a
// description; "My lyrics" sends lyrics with a style; "No vocals" sends the style as the prompt. Length is custom mode only.
export const SONG_MODES = ['describe', 'lyrics', 'instrumental'];
export const SONG_DURATIONS = ['auto', '30', '60', '90', '120', '180'];
export const SONG_MAX = { describe: 3000, lyrics: 5000, instrumental: 1000 };
export const STYLE_MAX = 1000;
const songTitle = (text) => (String(text || '').split(/\r?\n/)[0].slice(0, 80).trim() || 'Song');
const suno = (key, label, sunoModel) => ({
  key, label, kind: 'audio', family: 'suno', provider: 'kie', sunoModel,
  kie: { t2i: 'ai-music-api/generate', i2i: 'ai-music-api/generate' }, price: 12, maxPrompt: SONG_MAX.lyrics,
  defaults: { mode: 'describe', vocal: 'any', duration: 'auto' },
  build: (st, prompt) => {
    const length = st.duration && st.duration !== 'auto' ? { duration: Number(st.duration) } : {};
    if (st.mode === 'lyrics') {
      return { model: sunoModel, custom_mode: true, instrumental: false, title: songTitle(st.style || prompt), lyrics: prompt, style: st.style, ...(st.vocal && st.vocal !== 'any' ? { vocal_gender: st.vocal } : {}), ...length };
    }
    if (st.mode === 'instrumental') return { model: sunoModel, custom_mode: true, instrumental: true, title: songTitle(prompt), style: prompt, ...length };
    return { model: sunoModel, custom_mode: false, instrumental: false, prompt };
  },
});
// ElevenLabs direct (models read 2026-11-03): `rate` is ElevenLabs credits per character, `maxPrompt` its limit a request.
export const VOICE_SPEEDS = ['0.8', '0.9', '1', '1.1', '1.2'];
const eleven = (key, label, elevenModel, rate, maxPrompt) => ({
  key, label, kind: 'audio', family: 'eleven', provider: 'elevenlabs', elevenModel, rate, maxPrompt,
  defaults: { voice_id: null, speed: '1' },
});

const video = (key, label, o) => ({
  key, label, kind: 'video', family: 'kievideo', provider: 'kie', excludeAt: {}, frames: 'both', needsStart: false,
  ...o, kie: { t2i: o.kie, i2i: o.kieI2v || o.kie, ...(o.kieFinal ? { final: o.kieFinal } : {}) },
});

// Every whole second from `from` to `to`, as the strings a duration is kept as. A video model offers each length its
// KIE schema allows, not a few picked ones (Christian, 2026-11-16: "generation options for every second").
const seconds = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

// Seedance 2.5 on KIE (schema and price read 2026-11-14, and checked with requests KIE refused at no cost). One request
// is one of three kinds, which KIE will not mix: a start frame (with or without an end frame), reference images with
// no start frame (up to 30 on KIE; `omni_reference_task_type: 'reference'`), or text alone.
// A draft (`draft: true`) is the same request at 480p, the only resolution a draft takes. KIE turns a finished draft
// into its final through a second model, bytedance/seedance-2-5-draft, which takes only the draft's KIE task id, the
// resolution and the file format: no prompt, so the final is that same scene rendered up, not a new take. That model
// renders 1080p and nothing else (720p and 480p were refused), needs output_format, takes a draft for 7 days, and is
// billed at the normal 1080p rate for the draft's length.
const seedance25 = (st, prompt, start, end, { refs = [], draftTaskId = null } = {}) => {
  if (st.draft_of) return { draft_task_id: draftTaskId, resolution: st.resolution, output_format: 'mp4' };
  return {
    prompt, duration: Number(st.duration), resolution: st.resolution, aspect_ratio: start || st.aspect_ratio === 'auto' ? 'adaptive' : st.aspect_ratio, generate_audio: true,
    ...(start ? { first_frame_url: start } : refs.length ? { reference_image_urls: refs, omni_reference_task_type: 'reference' } : {}),
    ...(start && end ? { last_frame_url: end } : {}),
    ...(st.draft ? { draft: true } : {}),
  };
};

export const MODELS = {
  'gpt-image-2': gpt('gpt-image-2', 'GPT Image 2', 'gpt-image-2'),
  'gpt-image-2-5-sunburst': gpt('gpt-image-2-5-sunburst', 'GPT Image 2.5 Sunburst', 'gpt-image-2.5-sunburst'),
  'gpt-image-2-5-flare': gpt('gpt-image-2-5-flare', 'GPT Image 2.5 Flare', 'gpt-image-2.5-flare'),
  // GPT Image 2.6 (OpenAI, 2026-11-04; added here 2026-11-18): both ids are on the team's OpenAI key's model list.
  'gpt-image-2-6-sunburst': gpt('gpt-image-2-6-sunburst', 'GPT Image 2.6 Sunburst', 'gpt-image-2.6-sunburst'),
  'gpt-image-2-6-flare': gpt('gpt-image-2-6-flare', 'GPT Image 2.6 Flare', 'gpt-image-2.6-flare'),
  'gpt-image-2-kie': gptKie('gpt-image-2', 'GPT Image 2', 'gpt-image-2', GPT_RATIOS, { '2K': ['5:4', '4:5', '9:21'], '4K': ['9:21'] }),
  'gpt-image-2-5-sunburst-kie': gptKie('gpt-image-2-5-sunburst', 'GPT Image 2.5 Sunburst', 'gpt-image-2-5-sunburst', GPT25_KIE_RATIOS, {}),
  'gpt-image-2-5-flare-kie': gptKie('gpt-image-2-5-flare', 'GPT Image 2.5 Flare', 'gpt-image-2-5-flare', GPT25_KIE_RATIOS, {}),
  'gpt-image-2-6-sunburst-kie': gptKie('gpt-image-2-6-sunburst', 'GPT Image 2.6 Sunburst', 'gpt-image-2-6/sunburst', GPT_RATIOS, {}, GPT26_KIE),
  'gpt-image-2-6-flare-kie': gptKie('gpt-image-2-6-flare', 'GPT Image 2.6 Flare', 'gpt-image-2-6/flare', GPT_RATIOS, {}, GPT26_KIE),
  'nano-banana-2': nano('nano-banana-2', 'Nano Banana 2', 14, NB2_RATIOS, { '1K': 8, '2K': 12, '4K': 18 }, 'auto'),
  'nano-banana-2-1': nano('nano-banana-2-1', 'Nano Banana 2.1', 10, NB2_RATIOS, { '1K': 4, '2K': 6, '4K': 9 }, 'auto'),
  'nano-banana-pro': nano('nano-banana-pro', 'Nano Banana Pro', 8, NBPRO_RATIOS, { '1K': 18, '2K': 18, '4K': 24 }, '1:1'),
  'seedream-5-pro': seedream('seedream-5-pro', 'Seedream 5.0 Pro', 'seedream/5-pro', {
    resolutions: ['1K', '2K'], resField: 'quality', resMap: { '1K': 'basic', '2K': 'high' }, price: { '1K': 7, '2K': 14 }, maxRefs: 10, refExtraCredits: 0.5,
  }),
  'seedream-5-flash': seedream('seedream-5-flash', 'Seedream 5.0 Flash', 'seedream/5-flash', {
    resolutions: ['1K', '1.5K', '2K'], resField: 'size', resMap: { '1K': '1K', '1.5K': '1.5K', '2K': '2K' }, price: { '1K': 3.24, '1.5K': 3.24, '2K': 3.24 }, maxRefs: 10,
  }),
  'seedream-5-lite': seedream('seedream-5-lite', 'Seedream 5.0 Lite', 'seedream/5-lite', {
    resolutions: ['2K', '3K', '4K'], resField: 'quality', resMap: { '2K': 'basic', '3K': 'high', '4K': 'ultra' }, price: { '2K': 5.5, '3K': 5.5, '4K': 5.5 }, maxRefs: 14, maxPrompt: 2995,
  }),
  // Seedream 5.5 (KIE, 2026-11-09): its size field like Flash; a prompt of 5 to 5,000 characters; 1.44 credits for each
  // reference image (2 added 2.88 at 2K).
  'seedream-5-5': seedream('seedream-5-5', 'Seedream 5.5', 'seedream/5-5', {
    resolutions: ['1K', '1.5K', '2K'], resField: 'size', resMap: { '1K': '1K', '1.5K': '1.5K', '2K': '2K' }, price: { '1K': 3.6, '1.5K': 3.6, '2K': 6.3 }, maxRefs: 10,
    refCredits: 1.44, minPrompt: 5, px: { '1K': '1424px', '1.5K': '2048px', '2K': '2816px' },
  }),
  'kling-image-4': {
    key: 'kling-image-4', label: 'Kling Image 4.0', kind: 'image', family: 'klingimage', provider: 'kie',
    kie: { t2i: 'kling-4-0/image', i2i: 'kling-4-0/image' }, refsField: 'image_urls', maxRefs: 10, refCredits: 0.5, maxPrompt: 20000,
    ratios: KLING_IMAGE_RATIOS, excludeAt: {}, resolutions: ['2K', '4K', '8K'], resField: 'resolution', resMap: { '2K': '2k', '4K': '4k', '8K': '8k' },
    price: { '2K': 11.3, '4K': 17, '8K': 28.3 }, backgroundAt: [], px: { '2K': '2720px', '4K': '5440px', '8K': '10880px' },
    defaults: { aspect_ratio: '9:16', resolution: '2K' },
  },
  'minimax-h3-image': {
    key: 'minimax-h3-image', label: 'MiniMax H3 Image', kind: 'image', family: 'minimax', provider: 'kie',
    kie: { t2i: 'minimax-h3/text-to-image', i2i: 'minimax-h3/image-edit' }, refsField: 'image_urls', maxRefs: 16, refCredits: 0.5, maxPrompt: 5000,
    ratios: MINIMAX_RATIOS, excludeAt: {}, resolutions: IMAGE_RES, price: { '1K': 1.8, '2K': 1.8, '4K': 5.5 }, backgroundAt: [],
    outputFormat: 'png', outputFormatAt: { '4K': 'jpeg' }, px: { '1K': '1360px', '2K': '2720px', '4K': '5472px' },
    defaults: { aspect_ratio: '9:16', resolution: '2K' },
  },
  // Gemini Omni Flash 1.2 on KIE (schema and price read 2026-11-15, Christian): any whole length from 3 to 15 seconds,
  // but 10 at most with a start and an end frame (`endMax`); priced per second of output. Sent with a start and end
  // frame or text alone, as 1.1 is. KIE's 1.2 Extend (a finished 1.2 clip made longer) is left out for now (Christian).
  'gemini-omni-flash-1-2': video('gemini-omni-flash-1-2', 'Gemini Omni Flash 1.2', {
    kie: 'google/gemini-omni-flash-1-2', family: 'omni', ratios: ['9:16', '16:9', 'auto'], resolutions: ['360p', '720p', '1080p', '4k'],
    durations: seconds(3, 15), rate: { '360p': 4, '720p': 9, '1080p': 10, '4k': 22 }, endMax: 10,
    defaults: { aspect_ratio: '9:16', resolution: '1080p', duration: '8' }, maxPrompt: 20000,
    build: (st, prompt, start, end) => ({ prompt, duration: Number(st.duration), aspect_ratio: st.aspect_ratio, resolution: st.resolution, ...(start ? { first_frame_url: start } : {}), ...(start && end ? { last_frame_url: end } : {}) }),
  }),
  // Omni 1.1 keeps its four lengths: KIE's schema takes only "4", "6", "8" and "10" (an enum, read 2026-11-16).
  'gemini-omni-flash-1-1': {
    key: 'gemini-omni-flash-1-1', label: 'Gemini Omni Flash 1.1', kind: 'video', family: 'omni', provider: 'kie',
    kie: { t2i: 'google/gemini-omni-flash-1-1', i2i: 'google/gemini-omni-flash-1-1' },
    ratios: ['9:16', '16:9'], excludeAt: {}, frames: 'both',
    resolutions: ['360p', '720p', '1080p', '4k'], durations: ['4', '6', '8', '10'],
    price: { standard: { 4: 63, 6: 84, 8: 105, 10: 126 }, '4k': { 4: 147, 6: 168, 8: 189, 10: 210 } },
    defaults: { aspect_ratio: '9:16', resolution: '1080p', duration: '8' },
  },
  // KIE video models added 2026-10-29 (Christian). Seedance takes its shape from a start frame (KIE refused a fixed ratio
  // with one: "first-frame tasks only support adaptive aspect ratio"). Each takes its own fields, read from KIE's schema for the model on
  // 2026-10-29; `rate` is credits per second of output at each resolution (KIE's catalog price, with sound, no video
  // input); `durations` is every whole second the schema allows (read again 2026-11-16: Seedance 2.5 4 to 30,
  // Seedance 2.0 4 to 15, Kling 4.0 3 to 30, Kling 3.0 and 3.0 Turbo 3 to 15, Grok 1 to 15); `frames` is which of the start and end frame it takes; `needsStart` means it only makes video from an image.
  'seedance-2-5': video('seedance-2-5', 'Seedance 2.5', {
    kie: 'bytedance/seedance-2-5', ratios: SEEDANCE_RATIOS, resolutions: ['480p', '720p', '1080p'],
    durations: seconds(4, 30), rate: { '480p': 28, '720p': 63, '1080p': 158 },
    defaults: { aspect_ratio: '9:16', resolution: '720p', duration: '8' }, maxPrompt: 20000,
    // videoRefs is how many reference images one clip takes here (the connector's limit for one item is 16; KIE itself
    // takes up to 30). It is not maxRefs, which the composer reads for image models. draftRes is the one resolution a
    // draft is made at, finalRes the resolutions KIE renders a draft up to.
    videoRefs: 16, draftRes: '480p', finalRes: ['1080p'], kieFinal: 'bytedance/seedance-2-5-draft',
    build: seedance25,
  }),
  // Seedance 2.5 Flash (KIE, 2026-11-12; schema and charges read 2026-11-18): Seedance 2.5's three kinds of request
  // (a start frame with or without an end frame, up to 10 reference images, or text alone) at 480p or 720p, 4 to 30
  // seconds, and no draft. 18.5 credits a second at 480p and 41 at 720p (a 4 second clip was 74 and 164, with or
  // without reference images).
  'seedance-2-5-flash': video('seedance-2-5-flash', 'Seedance 2.5 Flash', {
    kie: 'bytedance/seedance-2-5-flash', ratios: SEEDANCE_RATIOS, resolutions: ['480p', '720p'],
    durations: seconds(4, 30), rate: { '480p': 18.5, '720p': 41 },
    defaults: { aspect_ratio: '9:16', resolution: '720p', duration: '8' }, maxPrompt: 20000,
    videoRefs: 10, build: seedance25,
  }),
  'seedance-2': video('seedance-2', 'Seedance 2.0', {
    kie: 'bytedance/seedance-2', ratios: SEEDANCE_RATIOS, resolutions: ['480p', '720p', '1080p', '4k'],
    durations: seconds(4, 15), rate: { '480p': 19, '720p': 41, '1080p': 102, '4k': 208 },
    defaults: { aspect_ratio: '9:16', resolution: '720p', duration: '8' }, maxPrompt: 20000, minPrompt: 3,
    build: (st, prompt, start, end) => ({ prompt, duration: Number(st.duration), resolution: st.resolution, aspect_ratio: start || st.aspect_ratio === 'auto' ? 'adaptive' : st.aspect_ratio, generate_audio: true, ...(start ? { first_frame_url: start } : {}), ...(start && end ? { last_frame_url: end } : {}) }),
  }),
  'kling-4': video('kling-4', 'Kling 4.0', {
    kie: 'kling-4.0/keyframe-to-video', ratios: ['9:16', '16:9', '1:1', '21:9', 'auto'], resolutions: ['720p', '1080p'],
    durations: seconds(3, 30), rate: { '720p': 28.5, '1080p': 42.5 },
    defaults: { aspect_ratio: '9:16', resolution: '1080p', duration: '8' }, maxPrompt: 8000,
    build: (st, prompt, start, end) => ({ prompt, duration: Number(st.duration), resolution: st.resolution, ...(start ? { first_frame_url: start } : { aspect_ratio: st.aspect_ratio }), ...(start && end ? { last_frame_url: end } : {}) }),
  }),
  'kling-3': video('kling-3', 'Kling 3.0', {
    kie: 'kling-3.0/video', ratios: ['9:16', '16:9', '1:1'], resolutions: ['720p', '1080p', '4k'],
    durations: seconds(3, 15), rate: { '720p': 20, '1080p': 27, '4k': 67 },
    defaults: { aspect_ratio: '9:16', resolution: '1080p', duration: '8' }, maxPrompt: 2500,
    // KIE's modes: std is its standard resolution (shown as 720p), pro its higher one (1080p), and 4K.
    build: (st, prompt, start, end) => ({ prompt, duration: String(st.duration), mode: { '720p': 'std', '1080p': 'pro', '4k': '4K' }[st.resolution], sound: true, multi_shots: false, ...(start ? { image_urls: end ? [start, end] : [start] } : { aspect_ratio: st.aspect_ratio }) }),
  }),
  'kling-3-turbo': video('kling-3-turbo', 'Kling 3.0 Turbo', {
    kie: 'kling/v3-turbo-text-to-video', kieI2v: 'kling/v3-turbo-image-to-video', ratios: ['9:16', '16:9', '1:1'], resolutions: ['720p', '1080p'],
    durations: seconds(3, 15), rate: { '720p': 18, '1080p': 22.5 }, frames: 'start',
    defaults: { aspect_ratio: '9:16', resolution: '1080p', duration: '8' }, maxPrompt: 2500,
    build: (st, prompt, start) => ({ prompt, duration: String(st.duration), resolution: st.resolution, ...(start ? { image_urls: [start] } : { aspect_ratio: st.aspect_ratio }) }),
  }),
  'grok-imagine-1-5': video('grok-imagine-1-5', 'Grok Imagine Video 1.5', {
    kie: 'grok-imagine-video-1-5-preview', ratios: ['9:16', '16:9', '1:1', '4:3', '3:4', '3:2', '2:3', 'auto'], resolutions: ['480p', '720p', '1080p'],
    durations: seconds(1, 15), rate: { '480p': 2.4, '720p': 4.5, '1080p': 8 }, needsStart: true,
    defaults: { aspect_ratio: '9:16', resolution: '720p', duration: '8' }, maxPrompt: 4096,
    build: (st, prompt, start, end) => ({ prompt, duration: Number(st.duration), resolution: st.resolution, aspect_ratio: st.aspect_ratio, image_urls: [start], first_frame_url: start, ...(end ? { last_frame_url: end } : {}), enable_audio: true }),
  }),
  'suno-v6': suno('suno-v6', 'Suno V6', 'V6'),
  'suno-v6-mini': suno('suno-v6-mini', 'Suno V6 Mini', 'V6_MINI'),
  'suno-v6-wild': suno('suno-v6-wild', 'Suno V6 Wild', 'V6_WILD'),
  // `rate` is ElevenLabs' list price in its credits per character; what a key really pays is that times its plan's
  // discount (ELEVEN_DISCOUNT).
  'eleven-v3': eleven('eleven-v3', 'ElevenLabs v3', 'eleven_v3', 1, 5000),
  'eleven-v4': eleven('eleven-v4', 'ElevenLabs v4', 'eleven_v4', 1, 10000),
  'eleven-multilingual-v2': eleven('eleven-multilingual-v2', 'ElevenLabs Multilingual v2', 'eleven_multilingual_v2', 1, 10000),
  'eleven-flash-v2-5': eleven('eleven-flash-v2-5', 'ElevenLabs Flash v2.5', 'eleven_flash_v2_5', 0.5, 40000),
};

export const IMAGE_MODEL_KEYS = Object.keys(MODELS).filter((k) => MODELS[k].kind === 'image' && !MODELS[k].twinOf);
export const VIDEO_MODEL_KEYS = Object.keys(MODELS).filter((k) => MODELS[k].kind === 'video');
export const DEFAULT_IMAGE_MODEL = 'gpt-image-2';
export const DEFAULT_VIDEO_MODEL = 'gemini-omni-flash-1-1';
export const AUDIO_MODEL_KEYS = Object.keys(MODELS).filter((k) => MODELS[k].kind === 'audio');
export const SONG_MODEL_KEYS = AUDIO_MODEL_KEYS.filter((k) => MODELS[k].family === 'suno');
export const VOICE_MODEL_KEYS = AUDIO_MODEL_KEYS.filter((k) => MODELS[k].family === 'eleven');
export const DEFAULT_SONG_MODEL = 'suno-v6';
export const DEFAULT_VOICE_MODEL = 'eleven-v3';

// What one ElevenLabs key pays, as a share of the list `rate`: its plan's discount, read from its character-cost header.
// Every person's is steady (within 1%) across all four models, but plans differ: 1.0, 0.8, 0.44, 0.4 and 0.22 on
// 2026-11-17. A person's own is learned from their last voiceover (worker/elevenlabs.js elevenDiscountOf); with none
// yet, this, the most common (5 of 9 people). Until 2026-11-17 there was no discount, so estimates were 2.5 times high.
export const ELEVEN_DISCOUNT = 0.44;
// ElevenLabs credits for reading `text` aloud with one model, at `discount` of the list price.
export const elevenCreditsFor = (modelKey, text, discount = ELEVEN_DISCOUNT) => Math.ceil(String(text || '').length * (MODELS[modelKey]?.rate ?? 1) * discount);
// The discount one voiceover shows: its charged credits over its list price. Null when the text is too short to tell.
export function elevenDiscountFrom(modelKey, text, chargedCredits) {
  const list = String(text || '').length * (MODELS[modelKey]?.rate ?? 1);
  if (list < 20 || !(Number(chargedCredits) > 0)) return null;
  return Math.min(1.5, Math.max(0.05, Math.round((Number(chargedCredits) / list) * 1000) / 1000));
}

export const providerOf = (modelKey) => MODELS[modelKey]?.provider || 'kie';

// The model a job really runs on: a GPT model goes through KIE when the person has no OpenAI key, and back to OpenAI
// when they have one.
export function routeModel(modelKey, hasOpenAI) {
  const m = MODELS[modelKey];
  if (!m || m.family !== 'gpt') return modelKey;
  const base = m.twinOf || modelKey;
  return hasOpenAI ? base : `${base}-kie`;
}

export function allowedRatios(modelKey, resolution) {
  const m = MODELS[modelKey];
  if (!m) return [];
  const excluded = m.excludeAt[resolution] || [];
  return m.ratios.filter((r) => !excluded.includes(r));
}

export function backgroundAllowed(modelKey, resolution) {
  const m = MODELS[modelKey];
  return !!m && (m.backgroundAt || []).includes(resolution);
}

// OpenAI pixel size for a ratio and resolution: the long side from LONG_SIDE, both sides divisible by 16.
// OpenAI refuses images under a minimum pixel count (576x1024 was refused, 640x1136 accepted on 2026-10-09),
// so small sizes are scaled up, keeping the shape, to at least OPENAI_MIN_PIXELS.
export const OPENAI_MIN_PIXELS = 720000;
export function openaiSize(ratio, resolution) {
  if (!ratio || ratio === 'auto') return 'auto';
  const [w, h] = ratio.split(':').map(Number);
  let long = LONG_SIDE[resolution] || 1024;
  let short = Math.max(16, Math.round((long * Math.min(w, h)) / Math.max(w, h) / 16) * 16);
  if (long * short < OPENAI_MIN_PIXELS) {
    const f = Math.sqrt(OPENAI_MIN_PIXELS / (long * short));
    long = Math.ceil((long * f) / 16) * 16;
    short = Math.ceil((short * f) / 16) * 16;
  }
  return w >= h ? `${long}x${short}` : `${short}x${long}`;
}

// One image's expected OpenAI charge: the measured base for its fidelity and resolution, scaled for the model, plus the
// image input of each reference.
export function openaiUsdEstimate(settings, refCount = 0, modelKey = 'gpt-image-2') {
  const row = OPENAI_BASE_USD[settings.quality] || OPENAI_BASE_USD.high;
  const base = (row[settings.resolution] ?? row['2K']) * openaiShapeFactor(settings) * (OPENAI_BASE_SCALE[modelKey] ?? 1);
  return Math.round((base + Math.max(0, refCount) * OPENAI_REF_USD) * 10000) / 10000;
}

// The base prices are for 9:16 (and 16:9). At the same long side a squarer image costs more, as its short side over
// 9:16's to the power 1.6: 1:1 is 2.51 times (measured 2.52 high, 2.49 medium), 3:4 1.59 (1.57), 4:5 1.75 (1.72 high,
// 1.56 medium), 2026-11-17. Auto lets OpenAI pick, so it keeps the 9:16 price.
function openaiShapeFactor(settings) {
  const size = openaiSize(settings.aspect_ratio, settings.resolution);
  if (size === 'auto') return 1;
  const [w, h] = size.split('x').map(Number);
  return ((Math.min(w, h) / Math.max(w, h)) / (9 / 16)) ** 1.6;
}

// Real OpenAI charge from the response's usage block.
export function openaiUsdFromUsage(usage = {}) {
  const d = usage.input_tokens_details || {};
  const textIn = d.text_tokens ?? (usage.input_tokens || 0) - (d.image_tokens || 0);
  return Math.round(((usage.output_tokens || 0) * 30 + textIn * 5 + (d.image_tokens || 0) * 8) / 1e6 * 10000) / 10000;
}

// Everything is also counted in KIE-credit equivalents (1 credit = $0.005) so caps and spend views stay one number.
// A voiceover's cost depends on its text, so `prompt` is passed for ElevenLabs, and `elevenDiscount` is the person's own
// (ELEVEN_DISCOUNT when unknown). It is kept to the cent like the charge, not rounded up: a short line's 0.44 credits
// rounded up to 1 read as more than twice its charge.
export function creditsPerTask(modelKey, settings, refCount = 0, prompt = '', elevenDiscount = ELEVEN_DISCOUNT) {
  const m = MODELS[modelKey];
  if (!m) return NaN;
  if (m.family === 'suno') return m.price;
  if (m.provider === 'elevenlabs') return Math.round(((elevenCreditsFor(modelKey, prompt, elevenDiscount) * ELEVEN_USD_PER_CREDIT) / CREDIT_USD) * 100) / 100;
  if (m.provider === 'openai') return Math.round((openaiUsdEstimate(settings, refCount, modelKey) / CREDIT_USD) * 100) / 100;
  // GPT Image 2.6 on KIE is billed by tokens: its 9:16 price, scaled for the shape, plus each reference image.
  if (m.shapePriced) return Math.round(((m.price[settings.resolution] ?? NaN) * openaiShapeFactor(settings) + Math.max(0, refCount) * (m.refCredits || 0)) * 100) / 100;
  // Kling Image 4.0, MiniMax H3 Image and Seedream 5.5 charge for every reference image.
  if (m.refCredits) return Math.round(((m.price[settings.resolution] ?? NaN) + Math.max(0, refCount) * m.refCredits) * 100) / 100;
  // Seedream 5.0 Pro charges 0.5 credits for each reference image after the first.
  if (m.refExtraCredits) return (m.price[settings.resolution] ?? NaN) + Math.max(0, refCount - 1) * m.refExtraCredits;
  if (m.kind === 'video' && m.rate) return Math.round((m.rate[settings.resolution] ?? NaN) * Number(settings.duration) * 100) / 100;
  if (m.kind === 'video') {
    const table = settings.resolution === '4k' ? m.price['4k'] : m.price.standard;
    return table[Number(settings.duration)] ?? NaN;
  }
  return m.price[settings.resolution] ?? NaN;
}

export function estimateCredits(modelKey, settings, batchSize, refCount = 0, prompt = '', elevenDiscount = ELEVEN_DISCOUNT) {
  return Math.round(creditsPerTask(modelKey, settings, refCount, prompt, elevenDiscount) * batchSize * 100) / 100;
}

export const creditsToUsd = (credits) => Math.round(credits * CREDIT_USD * 1000) / 1000;

// The KIE model id to call: image-to-image variant when references are attached.
export function kieModelFor(modelKey, hasRefs) {
  const m = MODELS[modelKey];
  if (m.provider === 'openai') return m.openaiModel;
  if (m.provider === 'elevenlabs') return m.elevenModel;
  return hasRefs ? m.kie.i2i : m.kie.t2i;
}

// The OpenAI request for one GPT image: generations without references, edits with them (sent as image[] files).
export function buildOpenAIRequest(modelKey, settings, promptSent, refCount = 0) {
  const m = MODELS[modelKey];
  const fields = {
    model: m.openaiModel, prompt: promptSent, n: 1,
    size: openaiSize(settings.aspect_ratio, settings.resolution),
    quality: settings.quality || 'high',
    output_format: 'png',
  };
  if (settings.background && settings.background !== 'auto') fields.background = settings.background;
  return { endpoint: refCount ? 'images/edits' : 'images/generations', fields };
}

// The createTask body for one KIE task. refUrls are KIE-hosted URLs in Image 1..N order. draftTaskId is the KIE task
// id of the draft a final is rendered from (settings.draft_of names that draft's clip; worker/submit.js looks it up).
export function buildKieRequest(modelKey, settings, promptSent, { refUrls = [], startUrl = null, endUrl = null, draftTaskId = null } = {}) {
  const m = MODELS[modelKey];
  if (m.family === 'suno') return { model: m.kie.t2i, input: m.build(settings, promptSent) };
  if (m.kind === 'video' && m.build) {
    const model = settings.draft_of && m.kie.final ? m.kie.final : startUrl ? m.kie.i2i : m.kie.t2i;
    return { model, input: m.build(settings, promptSent, startUrl, endUrl, { refs: refUrls, draftTaskId }) };
  }
  const input = { prompt: promptSent };
  if (m.kind === 'video') {
    input.duration = String(settings.duration);
    input.aspect_ratio = settings.aspect_ratio;
    input.resolution = settings.resolution;
    if (startUrl) input.first_frame_url = startUrl;
    if (startUrl && endUrl) input.last_frame_url = endUrl;
    return { model: m.kie.t2i, input };
  }
  input.aspect_ratio = settings.aspect_ratio;
  if (m.resField) input[m.resField] = m.resMap[settings.resolution];
  else input.resolution = settings.resolution;
  if (m.outputFormat) input.output_format = m.outputFormatAt?.[settings.resolution] || m.outputFormat;
  if (backgroundAllowed(modelKey, settings.resolution) && settings.background) input.background = settings.background;
  if (refUrls.length) input[m.refsField] = refUrls;
  return { model: kieModelFor(modelKey, refUrls.length > 0), input };
}

// The ElevenLabs text-to-speech call for one voiceover: the voice goes in the path, the rest in the body.
export function buildElevenRequest(modelKey, settings, text) {
  const m = MODELS[modelKey];
  return { voiceId: settings.voice_id, body: { text, model_id: m.elevenModel, voice_settings: { speed: Number(settings.speed) } } };
}
