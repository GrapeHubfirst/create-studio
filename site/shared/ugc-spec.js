// Ultra-Realistic UGC: the rules the run (worker/ugc.js) and the tab share (state _admin/prds/ultra-realistic-ugc/state.md;
// the method _admin/ultra-realistic-ugc/workflow_notes.md). A real UGC video's face is swapped on Seedance 2.5 (edit),
// the real clip is cut in the quiet after a word, then Wan 3.0 Prime makes the new clips with that clip as Video1 and
// the product photo as Image1.
import { creditsPerTask, billedSeconds } from './models.js';

// The prompts the video models get live in ugc-prompts.js (model text, never translated).
export { UGC_SWAP_PROMPT, UGC_DEFAULT_PRODUCT, ugcClipPrompt } from './ugc-prompts.js';

export const UGC_STARTER_MONTH = 3;            // a Starter's runs a month (Christian: "every sub but limited to starter")
export const UGC_SWAP_MODEL = 'seedance-2-5';
export const UGC_CLIP_MODEL = 'wan-3-prime';   // Christian, 2026-11-27: "we will use that cuz its cheaper"
// The clips' models the person can pick, the recommended one first (Christian, 2026-11-28: "Wan should be recommended
// for this. Seedance only for more complicated clips"), and the resolutions. The face swap stays at UGC_SWAP_RES.
export const UGC_CLIP_MODELS = ['wan-3-prime', 'seedance-2-5'];
export const UGC_CLIP_RESOLUTIONS = ['480p', '720p', '1080p'];
const MIN_CLIP_S = { 'wan-3-prime': 2, 'seedance-2-5': 4 };   // the shortest clip each model makes
export const UGC_SWAP_RES = '720p';            // Seedance takes a reference clip of at most 927,408 pixels
export const UGC_MAX_CLIPS = 8;
export const UGC_AD_SECONDS = 30;           // how long the finished ad runs (Christian, 2026-11-28: "just do 30 seconds")
export const UGC_SOURCE_TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
export const UGC_WORDS_PER_S = 3.5;            // the course's sizing; the script step may pass the creator's own speed
export const UGC_MODES = ['keep', 'new'];
export const UGC_STATUSES = ['uploaded', 'prepping', 'ready', 'swapping', 'cutting', 'generating', 'joining', 'done', 'stopped', 'failed'];
export const UGC_RUNNING = ['prepping', 'swapping', 'cutting', 'generating', 'joining'];

// The consent pop-up after the upload (Christian, 2026-11-27): nothing runs until the person confirms these words.
export const UGC_CONSENT_TEXT = 'I have consent to use this video. I own it, or I have permission from the person in it and from its owner.';

// Match the clips to the real footage, not to a fixed size (Christian: "we just need to match the video quality ...
// most often it's not 1080p"): a phone video at or under 960 pixels tall gets 480p clips, a taller one 720p.
export const clipResolution = (height) => (Number(height) > 960 ? '720p' : '480p');
// A run's clip model and resolution: what the person picked, or the defaults.
export const clipModelOf = (run) => (UGC_CLIP_MODELS.includes(run?.clip_model) ? run.clip_model : UGC_CLIP_MODEL);
export const clipResOf = (run) => (UGC_CLIP_RESOLUTIONS.includes(run?.clip_resolution) ? run.clip_resolution : clipResolution(run?.prep?.height));

const wordCount = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;

// How fast this person talks, in words a second, from the video's word timings (its speech only, the pauses between
// sentences left out), or the course's 3.5 when there is too little speech to measure.
export function speakingSpeed(words = []) {
  const ws = words.filter((w) => Number.isFinite(w?.s) && Number.isFinite(w?.e) && w.e > w.s);
  if (ws.length < 8) return UGC_WORDS_PER_S;
  let talk = 0;
  for (let i = 0; i < ws.length; i += 1) talk += Math.min(ws[i].e, ws[i + 1]?.s ?? ws[i].e) - ws[i].s + Math.min(0.35, Math.max(0, (ws[i + 1]?.s ?? ws[i].e) - ws[i].e));
  return talk > 0 ? Math.round(Math.min(7, Math.max(2, ws.length / talk)) * 10) / 10 : UGC_WORDS_PER_S;
}

// The seconds a line needs at the creator's speed, plus one, before a clip's limits. More than clipSeconds gives means
// the end of the line would be cut off, so the script page warns (2026-11-29: a whole script typed into one clip).
export function lineSeconds(says, wordsPerS = UGC_WORDS_PER_S) {
  return Math.ceil(wordCount(says) / (Number(wordsPerS) > 0 ? Number(wordsPerS) : UGC_WORDS_PER_S) + 1);
}

// A clip's seconds: its words at the creator's speed plus one second, so the last word is never cut off (test 3's
// "here"), and never more than Wan takes beside its reference (reference + output at most 30 s).
export function clipSeconds(says, refSeconds, wordsPerS = UGC_WORDS_PER_S, model = UGC_CLIP_MODEL) {
  const want = lineSeconds(says, wordsPerS);
  const room = 30 - Math.ceil(Number(refSeconds) || 0);
  return Math.max(MIN_CLIP_S[model] || 2, Math.min(15, want, room));
}

// The run's price in KIE credits: the swap (the real clip in and out) and each clip (the reference R1 plus its own
// seconds), as KIE bills them. `refSeconds` is R1's length, the real clip up to its cut.
export function ugcQuote({ swapSeconds, refSeconds, clips = [], resolution, model = UGC_CLIP_MODEL }) {
  const swapSettings = { resolution: UGC_SWAP_RES, aspect_ratio: '9:16', duration: String(Math.ceil(swapSeconds)), edit: true, ref_video_seconds: swapSeconds };
  const swap = creditsPerTask(UGC_SWAP_MODEL, swapSettings);
  const each = clips.map((c) => {
    const s = { resolution, aspect_ratio: '9:16', duration: String(c.seconds), ref_video_seconds: refSeconds };
    return { seconds: Number(c.seconds), billed_seconds: billedSeconds(s), credits: creditsPerTask(model, s) };
  });
  const total = Math.round((swap + each.reduce((a, c) => a + c.credits, 0)) * 100) / 100;
  return { swap: { seconds: Math.ceil(swapSeconds), credits: swap }, clips: each, resolution, model, total };
}
