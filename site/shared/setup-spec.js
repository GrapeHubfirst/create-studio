// Setup's four steps, Brand, Key, Connect and Create (D-165, D-178), shared by the browser (web/setup.js, web/app.js) and the Worker
// (worker/setup-flow.js, get_setup_status). Where a person stands is one app_settings row, `setup:<profile id>`, so
// leaving and coming back picks up at the same screen and no migration is needed.
import { MODELS, routeModel, estimateCredits, taskCredits, pickProvider, CREDIT_USD } from './models.js';
import { rdFromCost, costUsdFromCredits, isInHouse } from './pricing.js';

// The bar's four steps, in order. Connect (D-178) is the person's AI assistant, right after the key, while the free ads
// are still being made.
export const SETUP_STEPS = ['brand', 'key', 'connect', 'create'];
// What the row may hold: the bar's steps, then 'video' (the 10 ads are made and "Want video ads too?" is showing),
// then 'done'.
export const STORED_STEPS = [...SETUP_STEPS, 'video', 'done'];
// The engines a person can pick on the Key step: KIE, the one maker key, which makes every model (round 9, 2026-12-11).
export const ENGINE_IDS = ['kie'];
// In house (D-223), Rendr pays the providers, so setup has no Key step: Brand, Connect and Create. Connect is a choice
// the member must make, kept on the setup row as `connect_choice`: their own AI, or Rendr's AI.
export const INHOUSE_STEPS = ['brand', 'connect', 'create'];
export const CONNECT_CHOICES = ['own_ai', 'rendr_ai'];
// The step bar's words. In house (round 9 R6, Christian 2026-12-11: "connect the MCP or put in their brands and get their
// free ads") the three steps say what each one is for: Brand, Connect your AI, Your free ads.
export const STEP_NAMES = { brand: 'Brand', key: 'Key', connect: 'Connect', create: 'Create' };
export const INHOUSE_STEP_NAMES = { brand: 'Brand', connect: 'Connect your AI', create: 'Your free ads' };

// The models that write the free first ads' headlines (D-176, D-177). Kept here so scripts can read them without loading
// the Worker. First OpenAI's gpt-5.4-mini with no reasoning on the team's OPENAI_API_KEY (all 10 headlines in 2.7 s,
// measured 2026-12-02), then KIE's gpt-6.1-sol at low effort on the trial key (KIE offers no mini model; about 27 s).
export const SETUP_FAST_MODEL = 'gpt-5.4-mini';
export const SETUP_KIE_MODEL = 'gpt-6.1-sol';
export const SETUP_ADS = 10;
export const SETUP_REFS = 3; // product photos sent with each ad, the brand's first ones

// The image model for the 10 ads: GPT Image 2 at Medium and 1K, square (on its KIE twin without an OpenAI key). Square
// (D-173: a square ad looks right at 1024 pixels); 1K because a square ad looks right at 1024 pixels and
// is made much faster than 2K, and the first ads must land while the person is still on the page.
export function setupImage(hasOpenAI) {
  return { model_key: routeModel('gpt-image-2', hasOpenAI), settings: { aspect_ratio: '1:1', resolution: '1K', quality: 'medium' } };
}

const round2 = (n) => Math.round(n * 100) / 100;

// What the 10 ads cost on this person's keys: where they run (pickProvider: the model's own provider), the credits
// (1 credit = $0.005) and dollars. `makers`: {kie}, a key saved; `hasOpenAI`: an OpenAI key saved; `refCount`: product photos sent with each ad.
// In house (`mode` 'in_house') the quote also carries `rd`, the 10 ads' exact Rendr Dollars (PRD inhouse-ledger-pricing §9.4).
export function setupQuote({ makers = {}, hasOpenAI = false, refCount = 0, mode } = {}) {
  const { model_key, settings } = setupImage(hasOpenAI);
  const m = MODELS[model_key];
  const provider = pickProvider(model_key);
  const each = estimateCredits(model_key, settings, 1, refCount);
  const credits = round2(each * SETUP_ADS);
  return { count: SETUP_ADS, model_key, model_label: m.label, settings, provider, ref_count: refCount, credits, usd: round2(credits * CREDIT_USD), ...(mode === 'in_house' ? { rd: rdFromCost(costUsdFromCredits(each * SETUP_ADS)) } : {}) };
}

// Two quotes are the same price when they differ by under half a cent's worth of credits.
export const sameQuote = (a, b) => Number.isFinite(Number(a)) && Number.isFinite(Number(b)) && Math.abs(Number(a) - Number(b)) < 0.5;

// The Dashboard project the 10 ads land in.
export const setupProject = (brandName) => `${String(brandName || 'My brand').trim().slice(0, 60)} first ads`;

const hasMaker = (a) => Boolean(a?.kie_key_last4);
// Whether this account can make things: a maker key saved, or in house (Rendr's own provider accounts). For an
// own-keys account it is exactly hasMaker, so their setup is unchanged.
export const canMake = (a) => hasMaker(a) || isInHouse(a);
// The bar's steps for this account.
export const setupSteps = (a) => (isInHouse(a) ? [...INHOUSE_STEPS] : [...SETUP_STEPS]);
// The bar's words for this account, by step.
export const setupStepNames = (a) => (isInHouse(a) ? { ...INHOUSE_STEP_NAMES } : { ...STEP_NAMES });
// Home offers the free first ads in its first card (round 9 R6, c) to an in-house member who went through setup and
// skipped the brand: setup is done, no brand, and they said so (`no_brand`). A member switched in house with a plain
// 'done' row, or one whose ads were made, is never offered.
export const offerFreeAdsOnHome = (state, account) => isInHouse(account) && state?.step === 'done' && state?.no_brand === true && !state?.brand_id;

// Whether setup is finished for this customer, so it does not open. `state` is their setup row's value (null when
// they never opened the new setup), `account` their /api/me account, `free` the free first ad's view.
// - Someone who started the new setup is done only when they reach its end ('done'), or once their 10 ads are made
//   and they are past "Want video ads too?".
// - Someone who never opened it (every customer from before it) is done with a maker key saved, as before, so an
//   existing customer is never sent through it.
// - A member who asked for their free first ad has done setup for now, as before (D-120).
// - In house, a member with no row is not done (they have no key to show they are set up). Milestone 11 writes a
//   'done' row for every current member it switches, in the same step as the switch.
export function setupDone(state, account, free = null) {
  if (free?.free_ad) return true;
  if (state && STORED_STEPS.includes(state.step)) return state.step === 'done';
  if (isInHouse(account)) return false;
  return hasMaker(account);
}

// The screen to open on: the stored step, moved back to the key while no maker key is saved (it was removed), and on
// from the key to Connect once one is. A person with no product yet skipped the brand (`no_brand`, D-178).
export function setupStep(state, account) {
  const at = state && STORED_STEPS.includes(state.step) ? state.step : 'brand';
  if (at === 'video' || at === 'done') return at;
  if (at === 'brand' || !(state?.brand_id || state?.no_brand)) return 'brand';
  // In house there is no Key step: canMake is always true, and a stored 'key' reads as Connect.
  if (!canMake(account)) return 'key';
  return at === 'create' ? 'create' : 'connect';
}
