// The Plan tab's shared rules (PRD create-studio-plan-tab §6, §9.2): which steps a plan has and where it stands, the
// plan JSON the person's AI saves, the labels each step makes, the models each step takes and what a step costs.
// The Worker checks with these and the browser shows the same steps, defaults and estimates, so no Node-only APIs.
// Every function that takes `row` takes the plans table row (§9.1): ad_type, make, speech, hooks, character_ids, the
// step timestamps, and the saved plan JSON in `row.plan`.
import { EDIT_STYLES, STYLE_ALIASES, AD_RATIOS } from './edit-spec.js';
import { MODELS, IMAGE_MODEL_KEYS, VIDEO_MODEL_KEYS, VOICE_MODEL_KEYS, SONG_MODEL_KEYS, SONG_MAX, CREDIT_USD, ELEVEN_USD_PER_CREDIT, OPENAI_REF_USD, creditsPerTask, creditsToUsd, estimateCredits, elevenCreditsFor, routeModel, pickProvider, taskCredits, usdText, creditsText, costText, allowedRatios } from './models.js';
import { rdText, rdFromCost, estimateRd, chargeUsd, IN_HOUSE_ELEVEN_DISCOUNT } from './pricing.js';
import { validateGenerate } from './validate.js';
import { LANGS } from './i18n-core.js';
import { FREE_MODELS, FREE_SHAPE, FREE_TEXT, isFree } from './free-ad.js';
import { isOrganic, organicShape, OrganicError } from './organic-spec.js';

export { isFree, isOrganic };
// Plans whose script the AI writes and saves with the plan: a swipe, and a new member's free ad.
export const writesScript = (row) => row?.kind === 'swipe' || isFree(row);

export const PLAN_LIMITS = {
  nameChars: 80, briefChars: 4000, noteChars: 4000, angleChars: 600, avatarChars: 600, characters: 12, sets: 12, frames: 150, shots: 300, broll: 150,
  voiceParts: 11, voiceChars: 10000, savedCharacters: 100, summaryChars: 600, aboutChars: 600, lineChars: 400, seeChars: 300,
  // A drama's row is a whole scene, so its line holds the scene's numbered shots with their spoken lines.
  sceneChars: 3000,
};
export const TALKING_TYPES = ['ugc', 'talking-head', 'authority', 'podcast', 'vsl'];
// The types whose plan has a start frame for each shot. A drama left this list on 2026-11-14 (D-89): it has none.
export const MANY_FRAME_TYPES = ['animation', 'singing', '3d-explainer', 'hand-drawn'];
// The types made of still pictures only (2026-11-30): a Hand-drawn Stories ad is drawn images that the edit zooms and
// pans (the render spec's still move), never video clips, so its plan stops at the frames: no clips step.
export const STILL_TYPES = ['hand-drawn'];

// ---- A drama is made scene by scene (D-89) -------------------------------------------------------
// One clip per scene of 10 to 15 seconds, made in one pass on Seedance 2.5 from the scene's character sheets and its
// empty set as reference images, with no start frame. The scene's shots are numbered inside its one prompt and the
// model does the cutting. A plan whose clips are 1080p drafts each scene at 480p first and renders that same draft
// up; at 720p and 480p a scene is one pass with no draft (draftsFirst).
export const SCENE_SECONDS = { min: 10, max: 15 };
export const SCENE_MODEL = 'seedance-2-5';
// A scene's draft is made under the scene's label plus this, so it is never taken for the scene's finished clip.
export const draftLabel = (key) => `${key} draft`;

// Every step in its one order, with the timestamp that marks it done.
const STEP_COLUMN = { plan: 'plan_at', voice: 'voice_done_at', cast: 'cast_done_at', frames: 'frames_done_at', clips: 'clips_done_at', broll: 'broll_done_at' };
const STEP_ORDER = Object.keys(STEP_COLUMN);
const STEP_NAME = { plan: 'the plan', voice: 'the voice', cast: 'the characters', frames: 'the start frames', clips: 'the clips', broll: 'the B-roll clips' };
// The picture shape each paid step makes: character sheets are wide, everything after is in the ad's shape (adRatio).
const CAST_RATIO = '16:9';

// ---- The ad's shape and length (2026-12-02, Christian's tasks "Let people pick the aspect ratio" and "Add a custom
// duration slider") ----
// Picked on page 1 and stored as plans.ratio and plans.target_seconds (migration 0050). 9:16 and no length (Auto) are
// what every plan had before, so a plan that never touches them is made exactly as before.
export { AD_RATIOS };
// A free ad keeps its fixed shape (FREE_SHAPE), so it is always 9:16 with no length of its own.
export const adRatio = (row) => (!isFree(row) && AD_RATIOS.includes(row?.ratio) ? row.ratio : '9:16');
// How long a finished ad may be set to: 15 to 90 seconds for an ad, and an organic video's own 8 to 20.
export const AD_SECONDS = { min: 15, max: 90, step: 5 };
export const ORGANIC_SECONDS = { min: 8, max: 20, step: 1 };
export const secondsRange = (row) => (isOrganic(row) ? ORGANIC_SECONDS : AD_SECONDS);
// The length the person set, or null for Auto (the AI decides from the script, as before). A free ad and an image ad
// have none.
export function targetSeconds(row) {
  const t = row?.target_seconds;
  if (t == null || isFree(row) || imageSwipe(row)) return null;
  const r = secondsRange(row);
  return Number.isInteger(t) && t >= r.min && t <= r.max ? t : null;
}
// How far a plan's length may be from the length set: a fifth either way, and never less than 3 seconds.
export const lengthWindow = (t) => { const d = Math.max(3, Math.round(t * 0.2)); return { lo: t - d, hi: t + d }; };
// The shape a video model makes for this ad: the ad's own shape when the model has it; otherwise, for clips made from a
// start frame, 'auto' (the clip takes the frame's shape) when the model has it; otherwise the nearest shape it makes,
// which the edit then crops to the ad's shape. A drama's scenes have no start frame, so they never take 'auto'.
const RATIO_VALUE = (r) => { const [w, h] = r.split(':').map(Number); return w / h; };
export function videoRatio(modelKey, resolution, row) {
  const want = adRatio(row);
  const list = allowedRatios(modelKey, resolution);
  if (!list.length || list.includes(want)) return want;
  if (!scenePlan(row) && list.includes('auto')) return 'auto';
  const fixed = list.filter((r) => r !== 'auto');
  const off = (r) => Math.abs(Math.log(RATIO_VALUE(r) / RATIO_VALUE(want)));
  return fixed.reduce((best, r) => (off(r) < off(best) ? r : best), fixed[0]);
}
// The line the Plan page shows when the picked video model can't make the ad's shape, or null when it can.
export function ratioNote(modelKey, resolution, row) {
  const want = adRatio(row);
  const got = videoRatio(modelKey, resolution, row);
  if (got === want || got === 'auto') return null;
  const m = MODELS[modelKey];
  const better = scenePlan(row) ? null : VIDEO_MODEL_KEYS.find((k) => k !== modelKey && allowedRatios(k, MODELS[k].defaults.resolution).includes(want));
  return `${m?.label || modelKey} can't make ${want} clips, so these clips are made ${got} and your ad is cropped to ${want} when it is edited.${better ? ` Pick ${MODELS[better].label} to make them ${want}.` : ''}`;
}

const AD_TYPES = EDIT_STYLES.map((s) => s.id);

// ---- A swipe (PRD swipe-engine-remake, Swipe Engine milestone 2) ------------------------------------
// A swipe remakes someone else's winning ad (row.reference_ad) for the person's brand. It is a plan of its own kind
// (plans.kind 'swipe'); every rule below that is not about a swipe is unchanged for it. An image swipe (the winning ad
// is a picture) makes finished image ads in the frames step, one per hook, and stops there.
export const isSwipe = (row) => row?.kind === 'swipe';
export const imageSwipe = (row) => isSwipe(row) && row?.reference_ad?.kind === 'image';
// The picture shapes an image ad can be remade in (GPT Image 2 takes all of them at 2K), and the one closest to the
// winner's own width and height. 4:5, the feed shape, when the size is not known.
export const SWIPE_RATIOS = { '1:1': 1, '4:5': 4 / 5, '5:4': 5 / 4, '9:16': 9 / 16, '16:9': 16 / 9, '2:3': 2 / 3, '3:2': 3 / 2, '3:4': 3 / 4, '4:3': 4 / 3 };
export function closestRatio(width, height) {
  const w = Number(width); const h = Number(height);
  if (!(w > 0 && h > 0)) return '4:5';
  const off = (r) => Math.abs(Math.log(SWIPE_RATIOS[r] / (w / h)));
  return Object.keys(SWIPE_RATIOS).reduce((best, r) => (off(r) < off(best) ? r : best), '4:5');
}
// The picture shape a step makes: character sheets are wide, an image swipe's frames are the finished ads in the
// winner's shape, and everything else is in the ad's shape.
const stepRatio = (step, row) => {
  if (step === 'cast') return CAST_RATIO;
  if (step === 'frames' && imageSwipe(row) && SWIPE_RATIOS[row.reference_ad.ratio]) return row.reference_ad.ratio;
  return adRatio(row);
};
// The shape one item of the cast step is made in: a character sheet is wide (the rulebook's rule 8.1), and a drama's set
// is a picture of the ad itself, so it takes the ad's shape (round 5, A10: the member picked 9:16 and the sets came out 16:9).
export const isSetKey = (row, key) => (Array.isArray(row?.plan?.sets) ? row.plan.sets : []).some((s) => String(s?.key || '').toLowerCase() === String(key || '').toLowerCase());
export const castItemRatio = (row, key) => (isSetKey(row, key) ? adRatio(row) : CAST_RATIO);
// What a step is called in a sentence: an image swipe's frames are its image ads.
export const stepName = (row, step) => (step === 'frames' && imageSwipe(row) ? 'the image ads' : STEP_NAME[step]);
const adTypeOf = (row) => {
  const t = STYLE_ALIASES[row?.ad_type] || row?.ad_type;
  return AD_TYPES.includes(t) ? t : null;
};

// A drama plan saved before 2026-11-14 has a start frame for each shot and one clip per shot. It still opens and shows
// everything it made, but no new step is made that way (worker/plans.js askStep): it is rewritten as scenes first.
export const oldDrama = (row) => adTypeOf(row) === 'drama' && Array.isArray(row?.plan?.frames) && row.plan.frames.length > 0;
// A plan whose pictures are its frames, with no clips step (STILL_TYPES).
export const stillsOnly = (row) => STILL_TYPES.includes(adTypeOf(row));
// A drama made scene by scene: every drama that is not one of those older plans, saved yet or not.
export const scenePlan = (row) => adTypeOf(row) === 'drama' && !oldDrama(row);
// The draft labels a step's scenes can have (only a scene plan's clips step has any).
export const draftLabels = (row, step) => (SCENE_DRAFTS && step === 'clips' && scenePlan(row) && Array.isArray(row?.plan?.shots) ? row.plan.shots.map((s) => draftLabel(s.key)) : []);
// Whether each scene is drafted first on these video settings. A draft is made only where KIE can render that same
// draft up to the final, which is 1080p (MODELS finalRes). At 720p and 480p a scene is one pass with no draft: a
// 480p take followed by a new 720p take would be a second roll, not a draft (the owner, 2026-11-14).
// SCENE_DRAFTS is the one switch: false makes every scene one pass at every resolution.
// `makers` (which keys make the clips, as stepEstimate takes them): a draft is KIE's, so it is made only for the team
// and for a member with a KIE key. In house the draft is refused (worker/jobs.js createJob), and each scene is one pass
// at its resolution (r2 billing, 2026-12-06).
export const SCENE_DRAFTS = true;
const draftsOnKie = (makers) => !makers || (Boolean(makers.kie) && !makers.inhouse);
export const draftsFirst = (row, settings, makers = null) => SCENE_DRAFTS && scenePlan(row) && MODELS[SCENE_MODEL].finalRes.includes(settings?.resolution) && draftsOnKie(makers);

// ---- Defaults (§0 decisions 3 to 5) --------------------------------------------------------------

// Seedance 2.5 when the characters talk on screen in a story (drama, or animation where the characters speak);
// Omni for everything else.
export function VIDEO_DEFAULT(row) {
  if (isFree(row)) return { model_key: FREE_MODELS.video.model_key, settings: { aspect_ratio: '9:16', ...FREE_MODELS.video.settings } };
  const t = adTypeOf(row);
  // A plan with a clip longer than Omni makes (10 seconds) starts on Seedance 2.5 too, which goes to 30.
  const rows = [...(Array.isArray(row?.plan?.shots) ? row.plan.shots : []), ...(Array.isArray(row?.plan?.broll) ? row.plan.broll : [])];
  const long = rows.some((r) => Number(r?.seconds) > longestClip('gemini-omni-flash-1-1'));
  if (long || t === 'drama' || (t === 'animation' && row?.speech === 'characters')) {
    return { model_key: 'seedance-2-5', settings: { aspect_ratio: videoRatio('seedance-2-5', '720p', row), resolution: '720p' } };
  }
  return { model_key: 'gemini-omni-flash-1-1', settings: { aspect_ratio: videoRatio('gemini-omni-flash-1-1', '1080p', row), resolution: '1080p' } };
}

// GPT Image 2 at Medium; without an OpenAI key it is the KIE twin (same name, no Fidelity), as routeModel decides.
export function IMAGE_DEFAULT(step, hasOpenAI, row = null) {
  if (isFree(row)) return { model_key: FREE_MODELS.image.model_key, settings: { aspect_ratio: stepRatio(step, row) || '9:16', ...FREE_MODELS.image.settings } };
  return { model_key: routeModel('gpt-image-2', hasOpenAI), settings: { aspect_ratio: stepRatio(step, row) || '9:16', resolution: '2K', quality: 'medium' } };
}
export const VOICE_DEFAULT = { model_key: 'eleven-v3', speed: '1' };
export const SONG_DEFAULT = { model_key: 'suno-v6' };

// ---- Steps and where a plan stands (§6) ----------------------------------------------------------

// Always plan, cast, frames, clips; voice for a voiceover or a song; broll for a talking ad with B-roll. A drama has
// no frames step (D-89). Cast is skipped once a saved plan has nothing for it to make (every person is a saved
// character, or nobody recurs).
// Before its plan is saved, a voiceover with B-roll shows voice and no cast, since its pictures rarely repeat a person;
// once saved, the plan decides both.
export function planSteps(row) {
  const plan = row?.plan;
  // An organic video (PRD create-studio-organic-tab): no voice step (its song is uploaded on the plan page, not made),
  // no B-roll; cast only when a person recurs.
  if (isOrganic(row)) return plan && !stepItems(row, 'cast').length ? ['plan', 'frames', 'clips'] : ['plan', 'cast', 'frames', 'clips'];
  // An image swipe: the plan, the characters when a person recurs, and the image ads (the frames step).
  if (imageSwipe(row)) return plan && stepItems(row, 'cast').length ? ['plan', 'cast', 'frames'] : ['plan', 'frames'];
  const brollAd = adTypeOf(row) === 'voiceover-broll';
  const steps = ['plan'];
  if (plan ? ['voiceover', 'song'].includes(plan.voice?.kind) : brollAd) steps.push('voice');
  if (plan ? stepItems(row, 'cast').length : !brollAd) steps.push('cast');
  // A drama made scene by scene has no start frames: its clips are made from the character sheets and the sets.
  if (!scenePlan(row)) steps.push('frames');
  // Hand-drawn Stories: the frames are the ad's pictures, laid straight into the edit, so there is no clips step.
  if (!stillsOnly(row)) steps.push('clips');
  if (TALKING_TYPES.includes(adTypeOf(row)) && row?.make === 'talking_broll') steps.push('broll');
  // Other (a format none of the types fit) has B-roll only when its plan has B-roll rows.
  else if (adTypeOf(row) === 'other' && stepRows(row, 'broll').length) steps.push('broll');
  return steps;
}

// The page a plan is on: script until it has one, then the first of its steps not yet done, then done.
export function planStage(row) {
  if (!row?.script_at) return 'script';
  return planSteps(row).find((s) => !row[STEP_COLUMN[s]]) || 'done';
}

// A yes on a step is allowed only when every earlier step of this plan is done.
export function canAsk(row, step) {
  const steps = planSteps(row);
  if (!steps.includes(step)) return { ok: false, error: "That step isn't part of this plan" };
  const missing = steps.slice(0, steps.indexOf(step)).find((s) => !row?.[STEP_COLUMN[s]]);
  return missing ? { ok: false, error: `Finish ${stepName(row, missing)} first` } : { ok: true };
}

// The timestamp columns a yes or a change on `step` clears: every step after it, in the one order.
export function staleAfter(row, step) {
  const i = STEP_ORDER.indexOf(step);
  return i < 0 ? [] : STEP_ORDER.slice(i + 1).map((s) => STEP_COLUMN[s]);
}

// ---- The plan JSON (§9.2) ------------------------------------------------------------------------

class PlanError extends Error {}
const fail = (msg) => { throw new PlanError(msg); };
const n = (x) => x.toLocaleString('en-US');

// A key like F01 or S120: the prefix, then a number from 1 to max written with at least `pad` digits and no extra zeros.
function seqKey(key, prefix, max, pad) {
  const m = typeof key === 'string' ? new RegExp(`^${prefix}(\\d+)$`).exec(key) : null;
  if (!m) return false;
  const num = Number(m[1]);
  return num >= 1 && num <= max && m[1] === String(num).padStart(pad, '0');
}
const CHARACTER_KEY = /^C([1-9]|1[0-2])[a-z]?$/;
const isFrameKey = (k) => seqKey(k, 'F', 150, 2) || seqKey(k, 'FH', 10, 1) || seqKey(k, 'FB', 150, 2);
const isHookKey = (k) => seqKey(k, 'H', 10, 1);
const isShotKey = (k) => seqKey(k, 'S', 300, 2) || isHookKey(k);
const isBrollKey = (k) => seqKey(k, 'B', 150, 2) || isHookKey(k);
const isVoiceKey = (k, kind) => {
  const base = kind === 'song' ? 'SONG' : 'VO';
  return k === base || (typeof k === 'string' && new RegExp(`^${base}-H([1-9]|10)$`).test(k));
};

function text(v, max, what, min = 1) {
  if (v == null && min === 0) return '';
  if (typeof v !== 'string') fail(`${what} must be text`);
  const s = v.trim();
  if (s.length < min) fail(`${what} is empty`);
  if (s.length > max) fail(`${what} is longer than ${n(max)} characters`);
  return s;
}

// A list in the plan, named in the plural ("start frames").
function rows(v, what, max, min) {
  const list = v == null ? [] : v;
  if (!Array.isArray(list)) fail(`The ${what} must be a list`);
  if (list.length < min) fail(`The plan needs ${what}`);
  if (list.length > max) fail(`The plan can have up to ${n(max)} ${what}`);
  if (list.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) fail(`Every one of the ${what} must be an object`);
  return list;
}

function bool(v, what) {
  if (typeof v !== 'boolean') fail(`${what} must be true or false`);
  return v;
}

// A shot can be as long as the longest clip any video model makes (30 seconds on Seedance 2.5 and Kling 4.0). It was
// 15 until 2026-11-13, which stopped a drama's full-scene Seedance passes. The clips step checks the model picked.
const longestClip = (key) => Math.max(...(MODELS[key]?.durations || ['0']).map(Number));
export const MAX_SHOT_SECONDS = Math.max(...VIDEO_MODEL_KEYS.map(longestClip));
function seconds(v, what) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 1 || v > MAX_SHOT_SECONDS) fail(`${what} must be 1 to ${MAX_SHOT_SECONDS} seconds`);
  return v;
}

function readPlan(plan, row) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) fail('The plan must be an object');
  const L = PLAN_LIMITS;
  const type = adTypeOf(row);
  const characterIds = Array.isArray(row?.character_ids) ? row.character_ids : [];

  const summary = text(plan.summary, L.summaryChars, 'The summary');
  // An image swipe has no voice and no clips: its frames are the finished image ads, one per hook.
  const still = imageSwipe(row);
  const hooks = Number(row?.hooks) || 1;

  const v = plan.voice;
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail('The plan needs a voice');
  if (!['in_clip', 'voiceover', 'song'].includes(v.kind)) fail('The voice kind must be in_clip, voiceover or song');
  if (still && v.kind !== 'in_clip') fail('An image ad has no voice: send voice.kind "in_clip" with no parts');
  if (v.kind === 'in_clip' && Array.isArray(v.parts) && v.parts.length) fail('When people speak in their clips, the voice has no parts');
  if (stillsOnly(row) && v.kind === 'in_clip') fail('A Hand-drawn Stories ad is drawn pictures under one storyteller, with no clips to speak in: send voice.kind "voiceover" with its words');
  const parts = rows(v.parts, 'voice parts', L.voiceParts, v.kind === 'in_clip' ? 0 : 1).map((p) => {
    if (!isVoiceKey(p.key, v.kind)) fail(`Voice part ${p.key} needs a key like ${v.kind === 'song' ? 'SONG or SONG-H1' : 'VO or VO-H1'}`);
    // A song part is one request to the song model, so it takes no more lyrics than the model does.
    return { key: p.key, text: text(p.text, v.kind === 'song' ? Math.min(L.voiceChars, SONG_MAX.lyrics) : L.voiceChars, `The words for ${p.key}`) };
  });
  const voice = { kind: v.kind, parts, style: text(v.style, L.seeChars, 'The voice style', 0) };
  // A voiceover plan may name the voice it is read in (an id from the person's own ElevenLabs voices), so an Auto mode
  // run never has to wait for someone to pick one (D-84). A plan without it is saved exactly as before.
  if (v.voice_id != null) {
    if (v.kind !== 'voiceover') fail('Only a voiceover takes a voice_id');
    if (typeof v.voice_id !== 'string' || !/^[A-Za-z0-9]{1,64}$/.test(v.voice_id)) fail('The voice_id must be a voice id from list_voices');
    voice.voice_id = v.voice_id;
    voice.voice_name = text(v.voice_name, 120, 'The voice name', 0);
  }

  const characters = rows(plan.characters, 'characters', L.characters, 0).map((c) => {
    if (!CHARACTER_KEY.test(c.key ?? '')) fail(`Character ${c.key} needs a key from C1 to C12`);
    const saved = c.saved_ref_id ?? null;
    if (saved !== null && !characterIds.includes(saved)) fail(`Character ${c.key} uses a saved character that isn't picked for this plan`);
    return { key: c.key, name: text(c.name, L.nameChars, `The name of ${c.key}`), about: text(c.about, L.aboutChars, `The look of ${c.key}`), saved_ref_id: saved };
  });
  const characterKeys = new Set(characters.map((c) => c.key));

  const sets = rows(plan.sets, 'sets', L.sets, 0).map((s) => {
    if (!seqKey(s.key, 'L', 12, 1)) fail(`Set ${s.key} needs a key from L1 to L12`);
    return { key: s.key, about: text(s.about, L.aboutChars, `Set ${s.key}`) };
  });
  if (sets.length && type !== 'drama') fail('Sets are only for a drama');
  const setKeys = new Set(sets.map((s) => s.key));

  // A drama is made scene by scene (D-89): no start frames, and each row of shots is one scene.
  const scenes = type === 'drama';
  if (scenes && Array.isArray(plan.frames) && plan.frames.length) {
    fail('A drama has no start frames. Each scene is made in one pass from its character sheets and its set, so send frames as [] and give every scene row its who and its set');
  }
  const frames = rows(plan.frames, 'start frames', L.frames, scenes ? 0 : 1).map((f) => {
    if (!isFrameKey(f.key)) fail(`Frame ${f.key} needs a key like F01, FH1 or FB01`);
    const who = f.who == null ? [] : f.who;
    if (!Array.isArray(who)) fail(`Who is in frame ${f.key} must be a list of character keys`);
    const stranger = who.find((k) => !characterKeys.has(k));
    if (stranger !== undefined) fail(`Frame ${f.key} shows ${stranger}, which isn't a character in the plan`);
    const set = f.set ?? null;
    if (set !== null && !setKeys.has(set)) fail(`Frame ${f.key} is set in ${set}, which isn't a set in the plan`);
    return {
      key: f.key, about: text(f.about, L.aboutChars, `Frame ${f.key}`), who: [...who], set,
      talking: bool(f.talking, `Talking on frame ${f.key}`), product_text: bool(f.product_text, `Product text on frame ${f.key}`),
    };
  });
  if (still) {
    const want = Array.from({ length: hooks }, (_, i) => `FH${i + 1}`);
    if (frames.length !== want.length || want.some((k) => !frames.some((f) => f.key === k))) {
      fail(`An image ad has one frame per hook, keyed ${want.join(', ')}. Each frame is one finished image ad`);
    }
    if (Array.isArray(plan.shots) && plan.shots.length) fail('An image ad has no shots: send shots as [] and put each finished image in frames');
  }
  const frameKeys = new Set(frames.map((f) => f.key));
  const frameOf = (r, kind) => {
    if (!frameKeys.has(r.frame)) fail(`${kind} ${r.key} starts from frame ${r.frame}, which isn't in the plan`);
    return r.frame;
  };

  // Voiceover with B-roll: the clips are the B-roll rows, so shots may be empty and B-roll carries the minimum.
  const brollAd = type === 'voiceover-broll';
  const shots = scenes ? rows(plan.shots, 'scenes', L.shots, 1).map((s) => {
    if (!isShotKey(s.key)) fail(`Scene ${s.key} needs a key like S01 or H1`);
    const who = s.who == null ? [] : s.who;
    if (!Array.isArray(who)) fail(`Who is in scene ${s.key} must be a list of character keys`);
    const stranger = who.find((k) => !characterKeys.has(k));
    if (stranger !== undefined) fail(`Scene ${s.key} shows ${stranger}, which isn't a character in the plan`);
    if (new Set(who).size !== who.length) fail(`Scene ${s.key} lists a character twice`);
    if (!setKeys.has(s.set)) fail(`Scene ${s.key} needs its set: the key of the set it happens in, one of the plan's sets (L1 to L12)`);
    if (typeof s.seconds !== 'number' || !Number.isFinite(s.seconds) || s.seconds < SCENE_SECONDS.min || s.seconds > SCENE_SECONDS.max) {
      fail(`Scene ${s.key} must be ${SCENE_SECONDS.min} to ${SCENE_SECONDS.max} seconds. One pass holds a scene of that length, so split a longer scene into two rows`);
    }
    return {
      key: s.key, line: text(s.line, L.sceneChars, `The shots of ${s.key}`), see: text(s.see, L.seeChars, `What happens in ${s.key}`),
      who: [...who], set: s.set, seconds: s.seconds, talks: bool(s.talks, `Talks in scene ${s.key}`), product: bool(s.product, `Product in scene ${s.key}`),
    };
  }) : rows(still ? [] : plan.shots, 'shots', L.shots, brollAd || still ? 0 : 1).map((s) => {
    if (!isShotKey(s.key)) fail(`Shot ${s.key} needs a key like S01 or H1`);
    return {
      key: s.key, line: text(s.line, L.lineChars, `The line of ${s.key}`, 0), see: text(s.see, L.seeChars, `What we see in ${s.key}`),
      frame: frameOf(s, 'Shot'), seconds: seconds(s.seconds, `Shot ${s.key}`), talks: bool(s.talks, `Talks in shot ${s.key}`),
      // An organic shot names its moment (hook, turn, demo, payoff, proof, cta); its line is the caption shown from it on.
      ...(isOrganic(row) ? { beat: s.beat } : {}),
    };
  });
  // Other copies a winner that may cut away to B-roll, so its plan may have B-roll rows (none needed).
  const brollAllowed = brollAd || row?.make === 'talking_broll' || type === 'other';
  const broll = rows(plan.broll, 'B-roll clips', L.broll, brollAd ? 1 : 0).map((b) => {
    if (!isBrollKey(b.key)) fail(`B-roll ${b.key} needs a key like B01 or H1`);
    return {
      key: b.key, line: text(b.line, L.lineChars, `The line of ${b.key}`, 0), see: text(b.see, L.seeChars, `What we see in ${b.key}`),
      frame: frameOf(b, 'B-roll'), seconds: seconds(b.seconds, `B-roll ${b.key}`),
    };
  });
  if (broll.length && !brollAllowed) fail('B-roll is only for a talking ad with B-roll, or a voiceover with B-roll');
  // Plans no step could make: a voiceover with B-roll makes only its B-roll rows, and a talking ad with B-roll needs some.
  if (brollAd && shots.length) fail('A voiceover with B-roll takes B-roll rows, not shots. Move every shot into broll');
  if (!brollAd && row?.make === 'talking_broll' && !broll.length) fail('This ad is the person talking plus B-roll, so the plan needs at least one B-roll row');

  // Every key becomes a label in one Dashboard project, so no two may match.
  const seen = new Set();
  for (const k of [...parts, ...characters, ...sets, ...frames, ...shots, ...broll].map((r) => r.key)) {
    if (seen.has(k)) fail(`The key ${k} is used twice. Every key in the plan must be different`);
    seen.add(k);
  }

  const used = new Set([...shots, ...broll].map((r) => r.frame));
  const unused = still ? null : frames.find((f) => !used.has(f.key));
  if (unused) fail(`Frame ${unused.key} isn't used by any shot or B-roll clip`);

  if (hooks > 1 && !still) {
    const openings = new Set([...shots, ...broll].map((r) => r.key));
    for (let h = 1; h <= hooks; h++) if (!openings.has(`H${h}`)) fail(`Hook ${h} needs its own opening shot, key H${h}`);
  }

  checkLength(shots, broll, row, hooks);
  if (isFree(row)) checkFreeShape({ voice, characters, sets, frames, shots, broll }, type);
  if (isOrganic(row)) {
    let songs;
    try { songs = organicShape({ voice, sets, frames, shots, broll }, plan, hooks); } catch (e) { if (e instanceof OrganicError) fail(e.message); throw e; }
    return { summary, voice, characters, sets, frames, shots, broll, songs };
  }
  return { summary, voice, characters, sets, frames, shots, broll };
}

// How long each finished ad of a plan runs, one per hook, in plan order: its hook row (H1, H2...) plus every row that
// is not a hook. The rows are the shots, or the B-roll rows when the plan has no shots (a voiceover with B-roll); a
// talking ad's B-roll is laid over its talking shots, so it adds no time.
const HOOK_ROW = /^H\d+$/;
export function adLengths(plan, hooks = 1) {
  const list = (a) => (Array.isArray(a) ? a : []);
  const rows = list(plan?.shots).length ? list(plan.shots) : list(plan?.broll);
  if (!rows.length) return [];
  const secs = (r) => Number(r.seconds) || 0;
  const body = rows.filter((r) => !HOOK_ROW.test(r.key)).reduce((t, r) => t + secs(r), 0);
  const heads = rows.filter((r) => HOOK_ROW.test(r.key)).slice(0, Math.max(1, Number(hooks) || 1));
  return heads.length ? heads.map((h) => ({ key: h.key, seconds: secs(h) + body })) : [{ key: null, seconds: body }];
}

// A plan with a length set on page 1 has every finished ad within lengthWindow of it.
function checkLength(shots, broll, row, hooks) {
  const t = targetSeconds(row);
  if (t == null) return;
  const { lo, hi } = lengthWindow(t);
  for (const ad of adLengths({ shots, broll }, hooks)) {
    if (ad.seconds >= lo && ad.seconds <= hi) continue;
    const what = ad.key ? `With ${ad.key} the ad runs` : 'The ad runs';
    fail(`The user set this ad to about ${t} seconds, so each finished ad runs ${lo} to ${hi} seconds. ${what} ${n(ad.seconds)} seconds: ${ad.seconds > hi ? 'cut or shorten rows (tighten the script if you must, and tell the user what you cut)' : 'add rows or make them longer'}`);
  }
}

// The free ad's fixed shape (PRD trial-growth-free-first-ad §9.6, Christian, 2026-11-23): one UGC ad, one person
// talking to the camera, F01 without the product and F02 holding it, S01 from F01 and S02 from F02, each up to 15
// seconds and 30 in all, no B-roll.
function checkFreeShape(p, type) {
  const S = FREE_SHAPE;
  if (type !== 'ugc') fail('Your free ad is a UGC ad: send ad_type ugc');
  if (p.voice.kind !== 'in_clip') fail('In your free ad the person talks in their own clips: voice.kind is in_clip');
  if (p.characters.length !== S.characters || p.sets.length) fail('Your free ad has exactly one person and no sets');
  if (p.frames.length !== S.frames || p.frames[0].key !== 'F01' || p.frames[1].key !== 'F02') fail('Your free ad has exactly 2 frames: F01, the person without the product, then F02, the same person holding it');
  if (p.frames[0].product_text) fail('F01 shows the person without the product, so product_text is false');
  if (p.shots.length !== S.shots || p.shots[0].frame !== 'F01' || p.shots[1].frame !== 'F02') fail('Your free ad has exactly 2 shots: S01 from F01, then S02 from F02');
  if (p.broll.length) fail('Your free ad has no B-roll');
  const over = p.shots.find((s) => Number(s.seconds) > S.shotMax);
  if (over) fail(`${over.key} is ${over.seconds} seconds. Each shot of your free ad is up to ${S.shotMax} seconds`);
  if (p.shots.reduce((n, s) => n + Number(s.seconds), 0) > S.total) fail(`Your free ad is up to ${S.total} seconds in all`);
}

// Checks the plan the person's AI saves. `value` is the plan with only its known fields, text trimmed.
export function checkPlan(plan, row) {
  try {
    return { ok: true, value: readPlan(plan, row) };
  } catch (e) {
    if (e instanceof PlanError) return { ok: false, error: e.message };
    throw e;
  }
}

// ---- What each step makes ------------------------------------------------------------------------

function stepRows(row, step) {
  const p = row?.plan;
  if (!p) return [];
  const list = (a) => (Array.isArray(a) ? a : []);
  if (step === 'voice') return list(p.voice?.parts);
  if (step === 'cast') return [...list(p.characters).filter((c) => !c.saved_ref_id), ...list(p.sets)];
  if (step === 'frames') return list(p.frames);
  if (step === 'clips') return adTypeOf(row) === 'voiceover-broll' ? list(p.broll) : list(p.shots);
  if (step === 'broll') return list(p.broll);
  return [];
}

// The labels a step makes in the plan's project.
export function stepItems(row, step) {
  return stepRows(row, step).map((r) => r.key);
}

// ---- Models a step takes -------------------------------------------------------------------------

// validateGenerate needs a prompt and, for a start-frame model, a start frame. The real prompts and frames come
// from the AI at make time; these stand-ins let the shared validator check the settings alone.
const STAND_IN_PROMPT = 'plan settings check';
const STAND_IN_FRAME = 'plan-start-frame';
const no = (error) => ({ ok: false, error });
const asObject = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

function voiceModels(models, row) {
  const voice = row?.plan?.voice;
  const parts = Array.isArray(voice?.parts) ? voice.parts : [];
  if (!['voiceover', 'song'].includes(voice?.kind) || !parts.length) return no('This plan has no voiceover or song to make');
  const key = models.model_key;
  let value; let settings;
  if (voice.kind === 'voiceover') {
    if (!VOICE_MODEL_KEYS.includes(key)) return no('Pick an ElevenLabs voice model');
    value = { model_key: key, voice_id: models.voice_id, ...(typeof models.voice_name === 'string' ? { voice_name: models.voice_name.slice(0, 120) } : {}), speed: String(models.speed) };
    settings = { voice_id: value.voice_id, speed: value.speed };
  } else {
    if (!SONG_MODEL_KEYS.includes(key)) return no('Pick a song model');
    value = { model_key: key, style: typeof models.style === 'string' ? models.style.trim() : models.style, vocal: models.vocal ?? 'any' };
    settings = { mode: 'lyrics', style: value.style, vocal: value.vocal, duration: 'auto' };
  }
  // Each part is checked as its own request, so a part longer than the model takes is refused here.
  for (const p of parts) {
    const check = validateGenerate({ kind: 'audio', model_key: key, settings, prompt_raw: p.text, batch_size: 1, reference_ids: [] });
    if (!check.ok) return no(check.errors[0].msg);
  }
  return { ok: true, value };
}

// The models the person picked for a paid step. The picture shape is fixed by the step.
export function checkModels(step, models, row) {
  if (!models || typeof models !== 'object' || Array.isArray(models)) return no('Pick a model for this step');
  const key = models.model_key;
  const m = MODELS[key];
  if (step === 'voice') return voiceModels(models, row);
  // A free ad runs only its two test models (PRD trial-growth-free-first-ad §9.6).
  if (isFree(row) && key !== (step === 'cast' || step === 'frames' ? FREE_MODELS.image : FREE_MODELS.video).model_key) return no(FREE_TEXT.wrongModel);
  if (step === 'cast' || step === 'frames') {
    if (!m || m.kind !== 'image' || !IMAGE_MODEL_KEYS.includes(m.twinOf || key)) return no('Pick an image model');
    const settings = { ...asObject(models.settings), aspect_ratio: stepRatio(step, row) };
    const check = validateGenerate({ kind: 'image', model_key: key, settings, prompt_raw: STAND_IN_PROMPT, batch_size: 1, reference_ids: [] });
    return check.ok ? { ok: true, value: { model_key: key, settings } } : no(check.errors[0].msg);
  }
  if (step === 'clips' || step === 'broll') {
    if (!VIDEO_MODEL_KEYS.includes(key)) return no('Pick a video model');
    // A drama's scenes are made from reference images, which only Seedance 2.5 takes.
    if (scenePlan(row) && key !== SCENE_MODEL) return no(`A drama is made scene by scene on ${MODELS[SCENE_MODEL].label}, the model that makes a scene from the character sheets and the set. Pick ${MODELS[SCENE_MODEL].label}`);
    // A clip longer than this model makes would come back cut short, so the yes is refused with what to pick.
    const over = stepRows(row, step).find((r) => Number(r.seconds) > longestClip(key));
    if (over) return no(`${over.key} is ${over.seconds} seconds and ${m.label} makes clips up to ${longestClip(key)} seconds. Pick a model that goes longer, such as Seedance 2.5 (30 seconds), or ask for a change to the plan`);
    // Each clip's length comes from its row (fitDuration), so the step keeps no duration of its own.
    const { duration, ...rest } = asObject(models.settings);
    const settings = { ...rest, aspect_ratio: videoRatio(key, rest.resolution, row) };
    const check = validateGenerate({
      kind: 'video', model_key: key, settings: { ...settings, duration: m.durations[0] }, prompt_raw: STAND_IN_PROMPT,
      batch_size: 1, reference_ids: [], start_ref_id: STAND_IN_FRAME,
    });
    return check.ok ? { ok: true, value: { model_key: key, settings } } : no(check.errors[0].msg);
  }
  return no("This step doesn't take a model");
}

// ---- What a step costs ---------------------------------------------------------------------------

const round = (x) => Math.round(x * 100) / 100;
const sum = (list, f) => list.reduce((t, r) => t + f(r), 0);

// The smallest length the model makes at or above the row's seconds, else its longest.
export function fitDuration(modelKey, secs) {
  const lengths = [...(MODELS[modelKey]?.durations || [])].sort((a, b) => Number(a) - Number(b));
  return lengths.find((d) => Number(d) >= Number(secs)) ?? lengths[lengths.length - 1];
}

// OpenAI bills every reference image as input tokens: about 2.4 credits ($0.012) each (staging frames 2026-11-12;
// 2,900 live images 2026-11-17). creditsPerTask counts it since 2026-11-17 (models.js OPENAI_REF_USD), so the plan adds
// nothing of its own any more. The KIE twin is a flat price and gets none.
export const OPENAI_CREDITS_PER_REF = OPENAI_REF_USD / CREDIT_USD;

// The references a start frame is made with: its characters' sheets, its scene, and the product photo on a frame that
// shows the product's text. The browser's plan has `product`, the table row `product_ref_id`.
const frameRefs = (row, f) => (Array.isArray(f.who) ? f.who.length : 0) + (f.set ? 1 : 0)
  + ((row?.product_ref_id || row?.product) && f.product_text ? 1 : 0);
// The references a drama's scene is made from (worker/plan-recipe.js): its characters' sheets, its set, and the product
// photo when the scene shows the product.
const sceneRefs = (row, s) => (Array.isArray(s.who) ? s.who.length : 0) + (s.set ? 1 : 0)
  + ((row?.product_ref_id || row?.product) && s.product ? 1 : 0);

// The estimate shown before a yes: credits (1 = $0.005), or ElevenLabs credits (field elevenlabs_chars) for an ElevenLabs voiceover. Takes the
// models as checkModels returns them. `only`, when given, is the labels still to make (the rest already have a tile).
// `makers` ({kie, inhouse}: which keys a customer has) only marks an in-house account (drafts, the voiceover's discount);
// every clip is priced on its model's provider. A plan's clips are made from start frames, a drama's scenes
// from references.
export function stepEstimate(row, step, models, only = null, makers = null) {
  const key = models?.model_key;
  const m = MODELS[key];
  const settings = asObject(models?.settings);
  const keep = only ? new Set([...only].map((k) => String(k).toLowerCase())) : null;
  const list = stepRows(row, step).filter((r) => !keep || keep.has(String(r.key).toLowerCase()));
  // Each piece is priced where createJob will run it (models.js pickProvider with the account's makers): Sume's own price
  // for the six models it serves in house, else the KIE price the step's own arithmetic gives (round 9, 2026-12-11).
  const per = (s, kie, refs = 0) => (pickProvider(key, s, makers || {}) === 'sume' ? creditsPerTask(key, s, refs, '', undefined, 'sume') : kie());
  if (step === 'voice') {
    // In house (makers.inhouse) a voiceover is read on the team's ElevenLabs key at the team discount and quoted part by
    // part for its script (worker/jobs.js createJob, taskQuote), so it is priced here the same way (r2 billing, 2026-12-06).
    // Everyone else keeps their ElevenLabs credits.
    if (m?.provider === 'elevenlabs' && makers?.inhouse) {
      return { credits: round(sum(list, (p) => {
        const prompt = String(p.text || '').trim();
        return taskCredits(key, settings, pickProvider(key, settings, makers), { prompt, elevenDiscount: IN_HOUSE_ELEVEN_DISCOUNT });
      })) };
    }
    if (m?.provider === 'elevenlabs') return { elevenlabs_chars: sum(list, (p) => elevenCreditsFor(key, p.text)) };
    return { credits: round(sum(list, () => per(settings, () => creditsPerTask(key, settings)))) };
  }
  if (step === 'cast') return { credits: round(sum(list, () => per(settings, () => estimateCredits(key, settings, 1)))) };
  if (step === 'frames') {
    return {
      credits: round(sum(list, (f) => {
        const refs = frameRefs(row, f);
        const s = f.product_text && m?.fidelity ? { ...settings, quality: 'high' } : settings;
        return per(s, () => estimateCredits(key, s, 1, refs), refs);
      })),
    };
  }
  if (step === 'clips' && scenePlan(row)) {
    // A drama's scene is made from references (sceneRefs) with no start frame, so it is priced that way, on the provider
    // createJob sends it to (r2 billing, 2026-12-06: a median drama showed R$48.62 for R$40.89 of work). Where drafts are made (draftsFirst), each scene is its 480p draft
    // from the references and then that same draft rendered up with no references (draft_of, which here only marks the
    // render-up so it is priced where createJob runs it: KIE). draft_credits is the drafts' share of the total, for the
    // line under the estimate.
    const drafting = key === SCENE_MODEL && draftsFirst(row, settings, makers);
    let drafts = 0;
    const scenes = sum(list, (r) => {
      const refs = sceneRefs(row, r);
      const duration = fitDuration(key, r.seconds);
      if (!drafting) { const s = { ...settings, duration }; return per(s, () => creditsPerTask(key, s, refs), refs); }
      const draft = { ...settings, resolution: m.draftRes, duration, draft: true };
      drafts += per(draft, () => creditsPerTask(key, draft, refs), refs);
      const final = { ...settings, duration, draft_of: 'the draft' };
      return per(final, () => creditsPerTask(key, final));
    });
    return drafting ? { credits: round(scenes + drafts), draft_credits: round(drafts) } : { credits: round(scenes) };
  }
  if (step === 'clips' || step === 'broll') {
    // Every other clip is made from its start frame.
    return { credits: round(sum(list, (r) => { const s = { ...settings, duration: fitDuration(key, r.seconds) }; return per(s, () => creditsPerTask(key, s), 0, true); })) };
  }
  return { credits: 0 };
}

// ---- Auto mode: one yes for every step still to make ---------------------------------------------

// How often one label may be made inside one Auto mode run: its first take and one redo. Tries count the takes that
// failed to generate too (a refusal, an empty balance), so a label that keeps failing stops the run instead of looping.
export const AUTO_TAKES = 2;
export const AUTO_TRIES = 5;

// The total prices each missing label once, and the yes also covers one redo of anything that fails its check. Said
// in these words wherever the total is shown: under it in the yes box, and to the person's AI beside auto_run's total.
// `most` is the most the run can cost, in the money the page uses (totalCost): each label is made at most AUTO_TAKES
// times (worker/auto.js), so a run never costs more than AUTO_TAKES times its total, and a take that fails to generate
// costs nothing. The member reads a limit, not an open "can be higher" (F3).
export const autoRedoNote = (most) => `A redo of something that fails its check costs extra. The most you pay in all is ${most}.`;

// The paid steps an Auto mode run makes: every step of the saved plan that is not done yet, in the plan's order.
// Empty until the plan is saved, and again once everything is made.
export function autoSteps(row) {
  if (!row?.plan || !row?.plan_at) return [];
  return planSteps(row).filter((s) => s !== 'plan' && !row[STEP_COLUMN[s]]);
}

// One total for a whole run, from each step's estimate (stepEstimate) and the model it runs on. KIE credits, dollars
// on the person's own OpenAI account and ElevenLabs credits are three different bills, so the total is in dollars
// and each bill stands beside it.
// In house (`inHouse`) the total also has `rd`: the sum of each step's exact R$ (estimateRd), the very figure the
// Worker charges for Make ad (worker/plans.js quoteRun, usage-billing.js admitRun). It is never worked out from the
// rounded `usd`, which could put the button a cent away from the charge (r2 billing review, 2026-12-07).
export const estimatesRd = (estimates) => Math.round(Object.values(estimates || {}).reduce((n, e) => n + (e ? estimateRd(e) : 0), 0) * 1e6) / 1e6;
export function autoTotal(estimates, models, { inHouse = false } = {}) {
  let credits = 0; let openaiUsd = 0; let chars = 0;
  for (const [step, est] of Object.entries(estimates || {})) {
    if (est?.elevenlabs_chars != null) chars += est.elevenlabs_chars;
    else if (MODELS[models?.[step]?.model_key]?.provider === 'openai') openaiUsd += creditsToUsd(est?.credits || 0);
    else credits += est?.credits || 0;
  }
  return {
    usd: round(credits * CREDIT_USD + openaiUsd + chars * ELEVEN_USD_PER_CREDIT),
    credits: round(credits), openai_usd: round(openaiUsd), elevenlabs_chars: chars,
    ...(inHouse ? { rd: estimatesRd(estimates) } : {}),
  };
}

// ---- How a price reads (2026-12-02, Christian: "Show clearly what each ad will cost, in dollars and in credits") ----

// One step's estimate (stepEstimate) as the page shows it: `amount` is the price, `where` the bill it lands on. KIE
// credits read "$4.20 · 840 credits" (costText). OpenAI images are billed in dollars, so those show dollars only
// (`where`, when given, names another bill). An ElevenLabs voiceover is ElevenLabs credits, with
// their dollars beside them.
// In house (`mode` 'in_house') a step is one Rendr Dollars figure, on no bill of the person's own.
export function stepCost(est, provider, where = null, mode) {
  if (mode === 'in_house') return { amount: rdText(estimateRd(est)), where: 'Rendr Dollars' };
  if (est?.elevenlabs_chars != null) return { amount: `${usdText(est.elevenlabs_chars * ELEVEN_USD_PER_CREDIT)} · ${creditsText(est.elevenlabs_chars)} ElevenLabs credits`, where: '' };
  const credits = est?.credits || 0;
  if (provider === 'openai') return { amount: usdText(creditsToUsd(credits)), where: 'on your OpenAI account' };
  if (where) return { amount: usdText(creditsToUsd(credits)), where };
  return { amount: costText(credits), where: 'from your KIE balance' };
}

// A whole ad's total (autoTotal) as the Auto mode yes box and the plan page show it. All on KIE it reads like a step:
// "About $4.20 · 840 credits", from the KIE balance. With OpenAI dollars or ElevenLabs credits in it,
// the dollars are the total of every bill ("in all" when there is more than one) and `bills` names each, the KIE part
// in KIE credits. `ads` is how many finished ads the plan makes (one per hook); over one, `perAd` is the total shared
// evenly between them.
// In house (`mode` 'in_house') the total is one Rendr Dollars figure (the voiceover at the team discount for its script,
// stepEstimate), on one bill ("Rendr Dollars"); `bills` stays empty when nothing is left to pay for, as the page expects.
// ElevenLabs credits in a total already carry the discount (elevenCreditsFor), so it is never taken off again.
// totalRd is that figure, which the Make ad button shows and its yes pays (web/plan.js, r2 billing): the total's own
// `rd` (autoTotal in house) when it has one, so the button shows the R$ the Worker charges.
export const totalRd = (total) => (total?.rd != null ? Number(total.rd) : rdFromCost(total?.usd || 0));
export function totalCost(total, { ads = 1, where = null, mode } = {}) {
  if (mode === 'in_house') {
    const k = Math.max(1, Math.floor(Number(ads) || 1));
    const rd = totalRd(total);
    const owed = Boolean(total.credits || total.openai_usd || total.elevenlabs_chars);
    return { main: `About ${rdText(rd)}`, bills: owed ? ['Rendr Dollars'] : [], perAd: k > 1 && owed ? `${k} ads, about ${rdText(rd / k)} each` : '', most: owed ? rdText(chargeUsd(rd) * AUTO_TAKES) : '' };
  }
  const kieOnly = total.credits > 0 && !total.openai_usd && !total.elevenlabs_chars && !where;
  const bills = kieOnly ? ['from your KIE balance'] : [
    total.credits ? (where ? `${usdText(creditsToUsd(total.credits))} ${where}` : `${creditsText(total.credits)} KIE credits`) : '',
    total.openai_usd ? `${usdText(total.openai_usd)} on your OpenAI account` : '',
    total.elevenlabs_chars ? `${creditsText(total.elevenlabs_chars)} ElevenLabs credits` : '',
  ].filter(Boolean);
  const n = Math.max(1, Math.floor(Number(ads) || 1));
  const main = kieOnly ? `About ${costText(total.credits)}` : bills.length > 1 ? `About ${usdText(total.usd)} in all` : `About ${usdText(total.usd)}`;
  const perAd = n > 1 && bills.length ? `${n} ads, about ${kieOnly ? costText(total.credits / n) : usdText(total.usd / n)} each` : '';
  // The most a run can cost is exactly AUTO_TAKES times the figure `main` shows, worked out in whole cents.
  const shown = kieOnly ? creditsToUsd(total.credits) : total.usd;
  return { main, bills, perAd, most: bills.length ? usdText((Math.round((shown || 0) * 100) * AUTO_TAKES) / 100) : '' };
}

// ---- The ad's language (2026-11-26, Christian: "a language selector ... then all their clips will be generated in that
// language, and any voiceovers or songs") ----
// Picked per plan, swipe and free ad from the site's 17 languages (supabase/migrations/0037). The page shows each in its
// own name (LANGS); what the AI is told is in worker/language.js.
export const AD_LANGUAGE_CODES = LANGS.map((l) => l.code);
