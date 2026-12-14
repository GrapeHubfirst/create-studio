// The free first ad's fixed rules, shared by the Worker and the page (PRD trial-growth-free-first-ad §9). A new member
// gets one ad made on a separate KIE account: one person talking to the camera, from two starting frames (F01 without
// the product, F02 holding it), as two 15 second clips at 720p (Christian, 2026-11-23). These are test models picked for
// the test, never called lower quality; the member's own KIE key unlocks every model.
import { MODELS } from './models.js';
import { isInHouse } from './pricing.js';

export const FREE_MODELS = {
  image: { model_key: 'nano-banana-pro', settings: { resolution: '2K' } },
  video: { model_key: 'gemini-omni-flash-1-2', settings: { resolution: '720p' } },
};
// What a free job may run: these models at these resolutions, and a clip of at most 15 seconds.
export const FREE_ALLOWED = {
  'nano-banana-pro': { resolutions: ['1K', '2K'] },
  'gemini-omni-flash-1-2': { resolutions: ['720p'], maxSeconds: 15 },
};
// The models a free clip may be made again on when its own model is down at the provider (model-alternatives.js): only
// the free ad's own retry asks for them (`stand_in` on the job), so a member's own request for one is still refused.
export const FREE_STAND_INS = {
  'seedance-2-5': { resolutions: ['720p'], maxSeconds: 15 },
  'kling-4': { resolutions: ['720p'], maxSeconds: 15 },
  'wan-4': { resolutions: ['720p'], maxSeconds: 15 },
};
// The shape of the free ad's plan (checkPlan, the writer's instructions and FREE_AD all say the same).
export const FREE_SHAPE = { characters: 1, frames: 2, shots: 2, shotMax: 15, total: 30 };
// The meter says "Only a few credits left" at or under this many.
export const LOW_LEFT = 60;
export const MAX_WRITER_CALLS = 10;
export const MAX_FREE_RENDERS = 5;
export const FREE_STATUSES = ['writing', 'making', 'editing', 'done', 'stopped', 'spent', 'failed'];
// A free ad still in progress holds back its credits on the trial account (the room check).
export const IN_FLIGHT = ['writing', 'making', 'editing'];

export const isFree = (row) => row?.kind === 'free';

// The words the member reads. House rules: fifth grade words, "you", no dashes, numerals. Credits are KIE credits.
export const FREE_TEXT = {
  models: 'Your free ad uses test models we picked for it: Nano Banana Pro for pictures and Gemini Omni Flash 1.2 for video. Your own KIE key unlocks every model.',
  keyNote: 'Add your own KIE key to use every model. Your free ad runs on test models picked for it.',
  wrongModel: 'Your free ad runs on Nano Banana Pro at 2K and Gemini Omni Flash 1.2 at 720p. Add your own KIE key to use every model',
  used: "You've used your free KIE credits. Add your own KIE key to keep going",
  // A redo that costs more than what is left, while a cheaper one still fits (a clip at 135 with 52 left).
  notEnough: (left, needed, cheaper) => `You have ${left} free KIE credits left, and this redo takes ${needed}.${cheaper ? ' Redo a picture instead, or add' : ' Add'} your own KIE key to keep going`,
  low: 'Only a few credits left',
  paused: 'Free ads are taking a short break. Add your own KIE key to start making now',
  trialEmpty: 'Free credits are taking a short break. Add your own KIE key to keep going, or try again later',
  usedAlready: 'This account already used its free ad',
};

// The same lines for an in-house member (D-225): Rendr pays the providers, so no line names a key, credits or a
// provider. The same keys as FREE_TEXT, plus the free start's own lines.
export const FREE_TEXT_INHOUSE = {
  models: 'Your free ad uses models we picked for it: Nano Banana Pro for pictures and Gemini Omni Flash 1.2 for video.',
  keyNote: 'Your free ad runs on models picked for it. Every other ad can use every model.',
  wrongModel: 'Your free ad runs on Nano Banana Pro at 2K and Gemini Omni Flash 1.2 at 720p. Make a new ad in the Plan tab to use every model',
  used: 'You used up your free ad. Make your next ad in the Plan tab. You see the price before you pay',
  notEnough: (left, needed, cheaper) => `Your free ad doesn't have enough left for this redo.${cheaper ? ' Redo a picture instead, or make a new ad in the Plan tab' : ' Make a new ad in the Plan tab'}`,
  low: 'Almost used up',
  paused: 'Free ads are taking a short break. Make your ad in the Plan tab. You see the price before you pay',
  trialEmpty: 'Free ads are taking a short break. Try again later, or make your ad in the Plan tab',
  usedAlready: 'This account already used its free ad',
  // A second account of the same person (the same email or the same card, D-224).
  startUsed: 'You already got your free ads on another account. Make your first ad in the Plan tab. Everything you make there shows its price before you click.',
  panelLeft: (pct) => `${pct}% of your free ad left`,
  newAd: 'Make a new ad',
  failed: 'Your free ad stopped. Make your next ad in the Plan tab.',
  lossWaiting: 'Your free video ad is still waiting for you.',
  lossUnused: 'Your free video ad, gone before you even used it.',
};

// The free start's words for this account: in-house lines for an in-house account, today's for everyone else.
export const freeText = (account) => (isInHouse(account) ? FREE_TEXT_INHOUSE : FREE_TEXT);

// The member's email as one person: lower case, no "+tag", and for Gmail no dots, so an alias can't take a second ad.
export function emailKey(email) {
  const e = String(email || '').trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1) return e;
  let local = e.slice(0, at).split('+')[0];
  let domain = e.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
}

// Whether a job's model and settings may run on free credits. Returns null when it may, else the reason.
// `text` is the word set (freeText(account)); today's lines by default.
export function freeModelProblem(modelKey, settings = {}, text = FREE_TEXT, standIn = false) {
  const rule = FREE_ALLOWED[modelKey] || (standIn ? FREE_STAND_INS[modelKey] : null);
  if (!rule || !MODELS[modelKey]) return text.wrongModel;
  if (settings.resolution && !rule.resolutions.includes(String(settings.resolution))) return text.wrongModel;
  if (rule.maxSeconds && Number(settings.duration) > rule.maxSeconds) return text.wrongModel;
  return null;
}

// A customer with no KIE key of their own: every model shows greyed with the key pop-up (the Fidelity pattern).
export const needsKieKey = (me) => me?.role === 'customer' && Boolean(me.account) && !me.account.kie_key_last4;
