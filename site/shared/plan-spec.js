// The Plan tab's shared rules (PRD create-studio-plan-tab §6, §9.2): which steps a plan has and where it stands, the
// plan JSON the person's AI saves, the labels each step makes, the models each step takes and what a step costs.
// The Worker checks with these and the browser shows the same steps, defaults and estimates, so no Node-only APIs.
// Every function that takes `row` takes the plans table row (§9.1): ad_type, make, speech, hooks, character_ids, the
// step timestamps, and the saved plan JSON in `row.plan`.
import { EDIT_STYLES, STYLE_ALIASES } from './edit-spec.js';
import { MODELS, IMAGE_MODEL_KEYS, VIDEO_MODEL_KEYS, VOICE_MODEL_KEYS, SONG_MODEL_KEYS, SONG_MAX, CREDIT_USD, ELEVEN_USD_PER_CREDIT, OPENAI_REF_USD, creditsPerTask, creditsToUsd, estimateCredits, elevenCreditsFor, routeModel } from './models.js';
import { validateGenerate } from './validate.js';

export const PLAN_LIMITS = {
  nameChars: 80, briefChars: 4000, noteChars: 4000, angleChars: 600, avatarChars: 600, characters: 12, sets: 12, frames: 150, shots: 300, broll: 150,
  voiceParts: 11, voiceChars: 10000, savedCharacters: 100, summaryChars: 600, aboutChars: 600, lineChars: 400, seeChars: 300,
  // A drama's row is a whole scene, so its line holds the scene's numbered shots with their spoken lines.
  sceneChars: 3000,
};
export const TALKING_TYPES = ['ugc', 'talking-head', 'authority', 'podcast', 'vsl'];
// The types whose plan has a start frame for each shot. A drama left this list on 2026-11-14 (D-89): it has none.
export const MANY_FRAME_TYPES = ['animation', 'singing'];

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
// The picture shape each paid step makes: character sheets are wide, everything after is upright.
const STEP_RATIO = { cast: '16:9', frames: '9:16', clips: '9:16', broll: '9:16' };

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
// The picture shape a step makes: an image swipe's frames are the finished ads, in the winner's shape.
const stepRatio = (step, row) => (step === 'frames' && imageSwipe(row) && SWIPE_RATIOS[row.reference_ad.ratio] ? row.reference_ad.ratio : STEP_RATIO[step]);
// What a step is called in a sentence: an image swipe's frames are its image ads.
export const stepName = (row, step) => (step === 'frames' && imageSwipe(row) ? 'the image ads' : STEP_NAME[step]);
const adTypeOf = (row) => {
  const t = STYLE_ALIASES[row?.ad_type] || row?.ad_type;
  return AD_TYPES.includes(t) ? t : null;
};

// A drama plan saved before 2026-11-14 has a start frame for each shot and one clip per shot. It still opens and shows
// everything it made, but no new step is made that way (worker/plans.js askStep): it is rewritten as scenes first.
export const oldDrama = (row) => adTypeOf(row) === 'drama' && Array.isArray(row?.plan?.frames) && row.plan.frames.length > 0;
// A drama made scene by scene: every drama that is not one of those older plans, saved yet or not.
export const scenePlan = (row) => adTypeOf(row) === 'drama' && !oldDrama(row);
// The draft labels a step's scenes can have (only a scene plan's clips step has any).
export const draftLabels = (row, step) => (SCENE_DRAFTS && step === 'clips' && scenePlan(row) && Array.isArray(row?.plan?.shots) ? row.plan.shots.map((s) => draftLabel(s.key)) : []);
// Whether each scene is drafted first on these video settings. A draft is made only where KIE can render that same
// draft up to the final, which is 1080p (MODELS finalRes). At 720p and 480p a scene is one pass with no draft: a
// 480p take followed by a new 720p take would be a second roll, not a draft (the owner, 2026-11-14).
// SCENE_DRAFTS is the one switch: false makes every scene one pass at every resolution.
export const SCENE_DRAFTS = true;
export const draftsFirst = (row, settings) => SCENE_DRAFTS && scenePlan(row) && MODELS[SCENE_MODEL].finalRes.includes(settings?.resolution);

// ---- Defaults (§0 decisions 3 to 5) --------------------------------------------------------------

// Seedance 2.5 when the characters talk on screen in a story (drama, or animation where the characters speak);
// Omni for everything else.
export function VIDEO_DEFAULT(row) {
  const t = adTypeOf(row);
  // A plan with a clip longer than Omni makes (10 seconds) starts on Seedance 2.5 too, which goes to 30.
  const rows = [...(Array.isArray(row?.plan?.shots) ? row.plan.shots : []), ...(Array.isArray(row?.plan?.broll) ? row.plan.broll : [])];
  const long = rows.some((r) => Number(r?.seconds) > longestClip('gemini-omni-flash-1-1'));
  if (long || t === 'drama' || (t === 'animation' && row?.speech === 'characters')) {
    return { model_key: 'seedance-2-5', settings: { aspect_ratio: '9:16', resolution: '720p' } };
  }
  return { model_key: 'gemini-omni-flash-1-1', settings: { aspect_ratio: '9:16', resolution: '1080p' } };
}

// GPT Image 2 at Medium; without an OpenAI key it is the KIE twin (same name, no Fidelity), as routeModel decides.
export function IMAGE_DEFAULT(step, hasOpenAI, row = null) {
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
  // An image swipe: the plan, the characters when a person recurs, and the image ads (the frames step).
  if (imageSwipe(row)) return plan && stepItems(row, 'cast').length ? ['plan', 'cast', 'frames'] : ['plan', 'frames'];
  const brollAd = adTypeOf(row) === 'voiceover-broll';
  const steps = ['plan'];
  if (plan ? ['voiceover', 'song'].includes(plan.voice?.kind) : brollAd) steps.push('voice');
  if (plan ? stepItems(row, 'cast').length : !brollAd) steps.push('cast');
  // A drama made scene by scene has no start frames: its clips are made from the character sheets and the sets.
  if (!scenePlan(row)) steps.push('frames');
  steps.push('clips');
  if (TALKING_TYPES.includes(adTypeOf(row)) && row?.make === 'talking_broll') steps.push('broll');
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
    };
  });
  const brollAllowed = brollAd || row?.make === 'talking_broll';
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

  return { summary, voice, characters, sets, frames, shots, broll };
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
    const settings = { ...rest, aspect_ratio: STEP_RATIO[step] };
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

// The estimate shown before a yes: KIE credits, or ElevenLabs credits (field elevenlabs_chars) for an ElevenLabs voiceover. Takes the
// models as checkModels returns them. `only`, when given, is the labels still to make (the rest already have a tile).
export function stepEstimate(row, step, models, only = null) {
  const key = models?.model_key;
  const m = MODELS[key];
  const settings = asObject(models?.settings);
  const keep = only ? new Set([...only].map((k) => String(k).toLowerCase())) : null;
  const list = stepRows(row, step).filter((r) => !keep || keep.has(String(r.key).toLowerCase()));
  if (step === 'voice') {
    if (m?.provider === 'elevenlabs') return { elevenlabs_chars: sum(list, (p) => elevenCreditsFor(key, p.text)) };
    return { credits: round(sum(list, () => creditsPerTask(key, settings))) };
  }
  if (step === 'cast') return { credits: round(sum(list, () => estimateCredits(key, settings, 1))) };
  if (step === 'frames') {
    return {
      credits: round(sum(list, (f) => {
        const refs = frameRefs(row, f);
        return estimateCredits(key, f.product_text && m?.fidelity ? { ...settings, quality: 'high' } : settings, 1, refs);
      })),
    };
  }
  if (step === 'clips' || step === 'broll') {
    const finals = sum(list, (r) => creditsPerTask(key, { ...settings, duration: fitDuration(key, r.seconds) }));
    // A drama's scene at 1080p is drafted at 480p before its final, so the estimate is the draft plus the final for
    // each scene still to make. draft_credits is the drafts' share of that total, for the line under the estimate.
    if (step === 'clips' && key === SCENE_MODEL && draftsFirst(row, settings)) {
      const drafts = sum(list, (r) => creditsPerTask(key, { ...settings, resolution: m.draftRes, duration: fitDuration(key, r.seconds) }));
      return { credits: round(finals + drafts), draft_credits: round(drafts) };
    }
    return { credits: round(finals) };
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
export const AUTO_REDO_NOTE = 'A redo of something that fails its check costs extra, so the final cost can be higher.';

// The paid steps an Auto mode run makes: every step of the saved plan that is not done yet, in the plan's order.
// Empty until the plan is saved, and again once everything is made.
export function autoSteps(row) {
  if (!row?.plan || !row?.plan_at) return [];
  return planSteps(row).filter((s) => s !== 'plan' && !row[STEP_COLUMN[s]]);
}

// One total for a whole run, from each step's estimate (stepEstimate) and the model it runs on. KIE credits, dollars
// on the person's own OpenAI account and ElevenLabs credits are three different bills, so the total is in dollars
// and each bill stands beside it.
export function autoTotal(estimates, models) {
  let credits = 0; let openaiUsd = 0; let chars = 0;
  for (const [step, est] of Object.entries(estimates || {})) {
    if (est?.elevenlabs_chars != null) chars += est.elevenlabs_chars;
    else if (MODELS[models?.[step]?.model_key]?.provider === 'openai') openaiUsd += creditsToUsd(est?.credits || 0);
    else credits += est?.credits || 0;
  }
  return {
    usd: round(credits * CREDIT_USD + openaiUsd + chars * ELEVEN_USD_PER_CREDIT),
    credits: round(credits), openai_usd: round(openaiUsd), elevenlabs_chars: chars,
  };
}
