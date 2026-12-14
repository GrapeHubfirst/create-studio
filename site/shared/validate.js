// Validates a Generate request. Runs in the browser and again in the Worker (which also checks
// reference ownership and expiry against the database).
import { MODELS, allowedRatios, backgroundAllowed, BACKGROUNDS, FIDELITY, SONG_MODES, SONG_DURATIONS, SONG_MAX, STYLE_MAX, VOICE_SPEEDS } from './models.js';
import { STYLE_IDS } from './styles.js';
import { mentionNumbers } from './mentions.js';

export function validateGenerate(req) {
  const errors = [];
  const err = (field, msg) => errors.push({ field, msg });
  const m = MODELS[req?.model_key];
  if (!m) { err('model_key', 'Pick a model'); return { ok: false, errors }; }
  if (m.family === 'upscale') return validateUpscale(req, m);
  if (req.kind !== m.kind) err('kind', `${m.label} makes ${m.kind}s`);
  const s = req.settings || {};
  const prompt = typeof req.prompt_raw === 'string' ? req.prompt_raw.trim() : '';
  if (!prompt) err('prompt_raw', 'Write a prompt');
  if (m.kind === 'audio') { validateAudio(req, m, s, prompt, err); return { ok: errors.length === 0, errors }; }
  const maxPrompt = m.maxPrompt || 20000;
  if (prompt.length > maxPrompt) err('prompt_raw', `${m.label} takes prompts up to ${maxPrompt.toLocaleString('en-US')} characters`);
  if (prompt && m.minPrompt && prompt.length < m.minPrompt) err('prompt_raw', `Write at least ${m.minPrompt} characters`);
  if (!m.resolutions.includes(s.resolution)) err('resolution', `${m.label} does not offer ${s.resolution}`);
  else if (!allowedRatios(req.model_key, s.resolution).includes(s.aspect_ratio)) err('aspect_ratio', `${s.aspect_ratio} is not available at ${s.resolution}`);
  if (s.background != null && s.background !== 'auto') {
    if (!BACKGROUNDS.includes(s.background)) err('background', 'Unknown background');
    else if (!backgroundAllowed(req.model_key, s.resolution)) err('background', `${m.label} has no background option`);
  }
  if (m.fidelity && !FIDELITY.some((f) => f.id === s.quality)) err('quality', 'Pick a fidelity: Low, Medium or High');
  if (!Number.isInteger(req.batch_size) || req.batch_size < 1 || req.batch_size > 5) err('batch_size', 'Batch size is 1 to 5');
  const refs = Array.isArray(req.reference_ids) ? req.reference_ids : [];
  // An image with no id yet is still uploading: the clip would be made, and paid for, without it.
  if (refs.some((id) => typeof id !== 'string' || !id)) err('reference_ids', 'An attached image is still uploading. Try again in a moment');
  if (m.kind === 'image') {
    if (refs.length > m.maxRefs) err('reference_ids', `${m.label} takes up to ${m.maxRefs} reference images`);
    if (new Set(refs).size !== refs.length) err('reference_ids', 'The same image is attached twice');
    const over = mentionNumbers(prompt).filter((n) => n < 1 || n > refs.length);
    if (over.length) err('prompt_raw', `Image ${over[0]} is not attached`);
    if (req.style_id != null && !STYLE_IDS.includes(req.style_id)) err('style_id', 'Unknown style');
    if (req.start_ref_id || req.end_ref_id) err('start_ref_id', 'Start and end frames are for video');
  } else {
    if (!m.durations.includes(String(s.duration))) {
      // Every whole second in a run reads as "4 to 30"; a few picked lengths (Omni 1.1) are listed.
      const n = m.durations.map(Number), run = n.every((d, i) => !i || d === n[i - 1] + 1);
      err('duration', `${m.label} makes ${run ? `${n[0]} to ${n[n.length - 1]}` : m.durations.join(', ')} second videos`);
    }
    // A model with videoRefs (Seedance 2.5) makes a clip from reference images and no start frame: a drama's scene.
    if (refs.length && !m.videoRefs) err('reference_ids', 'Video uses a start frame and an end frame, not reference images');
    else if (refs.length) {
      if (req.start_ref_id || req.end_ref_id) err('reference_ids', `${m.label} takes reference images or a start frame, never both in one clip`);
      if (refs.length > m.videoRefs) err('reference_ids', `${m.label} takes up to ${m.videoRefs} reference images`);
      if (new Set(refs).size !== refs.length) err('reference_ids', 'The same image is attached twice');
    }
    if (req.end_ref_id && !req.start_ref_id) err('end_ref_id', 'An end frame needs a start frame');
    if (m.needsStart && !req.start_ref_id) err('start_ref_id', `${m.label} makes video from a start frame. Add one`);
    if (req.end_ref_id && m.frames !== 'both') err('end_ref_id', `${m.label} takes a start frame only, no end frame`);
    if (req.end_ref_id && m.endMax && Number(s.duration) > m.endMax) err('duration', `With an end frame, ${m.label} makes clips of ${m.endMax} seconds or less`);
    if (req.style_id != null) err('style_id', 'Styles are for images only');
    // The final of a draft is asked for with the scene's own prompt, which names its reference images, and with no
    // images: KIE renders the draft up and reads neither, so the mentions are not checked there.
    const final = Boolean(m.draftRes && s.draft_of);
    const mentions = final ? [] : mentionNumbers(prompt);
    if (mentions.length && !(m.videoRefs && refs.length)) err('prompt_raw', '@Image mentions are for images only');
    else { const over = mentions.filter((n) => n < 1 || n > refs.length); if (over.length) err('prompt_raw', `Image ${over[0]} is not attached`); }
    validateDraft(req, m, s, refs, err);
  }
  return { ok: errors.length === 0, errors };
}

const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A draft (settings.draft: true) and the final rendered from one (settings.draft_of: the draft's clip id). Only a
// model with draftRes has them. The Worker also checks that the draft is the person's own finished draft (createJob).
function validateDraft(req, m, s, refs, err) {
  if (s.draft == null && s.draft_of == null) return;
  if (!m.draftRes) { err('draft', `${m.label} has no draft. Leave draft and draft_of out`); return; }
  if (s.draft != null && s.draft !== true) err('draft', 'draft is true, or left out');
  if (s.draft === true && s.draft_of != null) err('draft', 'A clip is a draft or the final of one, not both');
  if (s.draft === true && s.resolution !== m.draftRes) err('resolution', `A draft is always ${m.draftRes}`);
  if (s.draft_of != null) {
    if (typeof s.draft_of !== 'string' || !TASK_ID.test(s.draft_of)) err('draft_of', 'draft_of is the clip id of the finished draft');
    if (!m.finalRes.includes(s.resolution)) err('resolution', `A draft can only be rendered up to ${m.finalRes.join(' or ')}. For another resolution, make the clip again at that resolution`);
    if (refs.length || req.start_ref_id || req.end_ref_id) err('reference_ids', 'The final of a draft takes no images: it is the draft itself, rendered up');
  }
}

// An upscale (PRD create-studio-upscale §9.2): one file of the person's own, named by settings.upscale_of, and no
// prompt, references or frames. The Worker also checks the file is theirs, still there, and in the upscaler's limits
// (worker/upscale.js).
const UPSCALE_SOURCES = ['task', 'ref', 'inbox', 'ad'];
export function validateUpscale(req, m = MODELS[req?.model_key]) {
  const errors = [];
  const err = (field, msg) => errors.push({ field, msg });
  const s = req.settings || {};
  if (req.kind !== m.kind) err('kind', m.kind === 'video' ? 'Pick a clip' : 'Pick an image');
  if (req.batch_size !== 1) err('batch_size', 'An upscale makes one file at a time');
  if (m.option && !m.values.includes(String(s[m.option]))) err(m.option, `${m.label} does not offer ${s[m.option]}`);
  const src = s.upscale_of;
  // Task, ref and inbox ids are all UUIDs (an inbox file's id is crypto.randomUUID(), worker/inbox.js).
  if (!src || typeof src !== 'object' || !UPSCALE_SOURCES.includes(src.type) || typeof src.id !== 'string' || !TASK_ID.test(src.id)) err('upscale_of', 'Pick a file to upscale');
  if ((Array.isArray(req.reference_ids) && req.reference_ids.length) || req.start_ref_id || req.end_ref_id) err('reference_ids', 'An upscale takes only the file it upscales');
  return { ok: errors.length === 0, errors };
}

const VOICE_ID = /^[A-Za-z0-9]{1,64}$/;
const n = (x) => x.toLocaleString('en-US');

// Songs and voiceovers: no references or frames, and limits by Suno mode or ElevenLabs model.
function validateAudio(req, m, s, prompt, err) {
  if (!Number.isInteger(req.batch_size) || req.batch_size < 1 || req.batch_size > 5) err('batch_size', 'Batch size is 1 to 5');
  if ((Array.isArray(req.reference_ids) && req.reference_ids.length) || req.start_ref_id || req.end_ref_id) err('reference_ids', 'Audio takes no images');
  if (req.style_id != null) err('style_id', 'Styles are for images only');
  if (m.family === 'suno') {
    if (!SONG_MODES.includes(s.mode)) { err('mode', 'Pick how the lyrics are made'); return; }
    if (prompt.length > SONG_MAX[s.mode]) err('prompt_raw', `Your ${s.mode === 'lyrics' ? 'lyrics are' : 'description is'} longer than Suno takes: ${n(SONG_MAX[s.mode])} characters`);
    if (s.mode === 'lyrics') {
      const style = typeof s.style === 'string' ? s.style.trim() : '';
      if (!style) err('style', 'Add a style for your lyrics');
      else if (style.length > STYLE_MAX) err('style', `The style is longer than Suno takes: ${n(STYLE_MAX)} characters`);
      if (!['any', 'm', 'f'].includes(s.vocal ?? 'any')) err('vocal', 'Pick Any, Male or Female');
    }
    if (!SONG_DURATIONS.includes(String(s.duration ?? 'auto'))) err('duration', 'Pick a length: Auto, 30s, 1 min, 1.5 min, 2 min or 3 min');
    return;
  }
  if (prompt.length > m.maxPrompt) err('prompt_raw', `Your script is longer than this model takes: ${n(m.maxPrompt)} characters`);
  if (typeof s.voice_id !== 'string' || !VOICE_ID.test(s.voice_id)) err('voice_id', 'Pick a voice first');
  if (!VOICE_SPEEDS.includes(String(s.speed))) err('speed', 'Pick a speed from 0.8 to 1.2');
}
