// The Ad Uploader's shared rules (memo create-studio-ad-uploader): what a batch takes, the settings set once per ad
// account, what must be true before Launch Ads, and the exact arguments a person's AI agent passes to Meta's connector.
// The Worker checks with these and the browser shows the same limits, so the two can't disagree.
import { LIMITS } from './edit-spec.js';

export const LAUNCH_LIMITS = {
  // A launch file can be as big as a bin file: over one request's size it goes up in parts (worker/launches.js), and Meta pulls it
  // from its link, so its size never passes through the person's AI agent.
  adsPerBatch: 50, adSets: 20, uploadBytes: LIMITS.uploadBytes, uploadCapText: LIMITS.uploadCapText, posterBytes: 2 * 1024 * 1024,
  primaryChars: 63206, headlineChars: 255, descriptionChars: 255, nameChars: 200, urlChars: 2000, identityChars: 100,
  reasonChars: 500, summaryChars: 1000, countries: 50, accounts: 50, perList: 200, snapshotBytes: 1000000,
};

// The types Meta's connector documents for uploads, and only those, so nothing fails later for its format.
export const MEDIA_TYPES = { 'image/png': 'image', 'image/jpeg': 'image', 'image/gif': 'image', 'video/mp4': 'video', 'video/quicktime': 'video' };
export const MEDIA_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
export const MEDIA_FORMAT = { 'image/png': 'PNG', 'image/jpeg': 'JPG', 'image/gif': 'GIF', 'video/mp4': 'MP4', 'video/quicktime': 'MOV' };
export const MEDIA_ACCEPT = `${Object.keys(MEDIA_TYPES).join(',')},.mov`;

export const CTAS = [
  ['SHOP_NOW', 'Shop Now'], ['BUY_NOW', 'Buy Now'], ['LEARN_MORE', 'Learn More'], ['SIGN_UP', 'Sign Up'], ['ORDER_NOW', 'Order Now'],
  ['ADD_TO_CART', 'Add to Cart'], ['GET_OFFER', 'Get Offer'], ['CONTACT_US', 'Contact Us'], ['NO_BUTTON', 'No Button'],
];
const CTA_IDS = CTAS.map(([id]) => id);
export const DEFAULT_CTA = 'SHOP_NOW';

export const PLACEMENTS = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['audience_network', 'Audience Network'], ['messenger', 'Messenger']];
export const COPY_FIELDS = [['primary_text', 'Primary text'], ['headline', 'Headline'], ['description', 'Description'], ['cta', 'Call to action']];

// Every creative enhancement. The one toggle turns all of them off, relevant comments (inline_comment) included.
// standard_enhancements, cv_transformation and music are left out on purpose: Meta rejects all three.
export const ENHANCEMENTS = ['inline_comment', 'image_touchups', 'image_brightness_and_contrast', 'image_uncrop', 'image_templates', 'image_animation',
  'image_background_gen', 'adapt_to_placement', 'text_optimizations', 'text_translation', 'enhance_cta', 'add_text_overlay', 'description_automation',
  'site_extensions', 'product_extensions', 'reveal_details_over_time', 'show_summary', 'show_destination_blurbs', 'multi_photo_to_video', 'profile_card'];

export const enhancementsOffSpec = () => JSON.stringify({ creative_features_spec: Object.fromEntries(ENHANCEMENTS.map((k) => [k, { enroll_status: 'OPT_OUT' }])) });

export const ATTRIBUTION = { click: [1, 7], engaged: [0, 1], view: [0, 1] };
export function attributionSpec({ click, engaged, view }) {
  const out = [{ event_type: 'CLICK_THROUGH', window_days: click }];
  if (view) out.push({ event_type: 'VIEW_THROUGH', window_days: view });
  if (engaged) out.push({ event_type: 'ENGAGED_VIDEO_VIEW', window_days: engaged });
  return JSON.stringify(out);
}

export const AI_DISCLOSURE = ['OPT_IN', 'OPT_OUT'];

// What a new ad set optimizes for, as Meta's custom_event_type, and how it counts results.
export const CONVERSION_EVENTS = [
  ['PURCHASE', 'Purchase'], ['INITIATE_CHECKOUT', 'Initiate checkout'], ['ADD_PAYMENT_INFO', 'Add payment info'], ['ADD_TO_CART', 'Add to cart'],
  ['CONTENT_VIEW', 'View content'], ['LEAD', 'Lead'], ['COMPLETE_REGISTRATION', 'Complete registration'],
];
export const DEFAULT_EVENT = 'PURCHASE';
export const ATTRIBUTION_MODELS = [['standard', 'Standard'], ['incremental', 'Incremental']];

export const defaultSettings = () => ({
  page_id: '', page_name: '', instagram_id: '', instagram_name: '', eu_beneficiary: '', eu_payer: '', pixel_id: '', pixel_name: '',
  attribution: { click: 7, engaged: 1, view: 1 },
  placements: { advantage: false, facebook: true, instagram: true, audience_network: false, messenger: false },
  enhancements_off: true, ai_disclosure: '', default_countries: [],
});

export const newPlan = (adAccountId = '') => ({
  ad_account_id: adAccountId, campaign: null, ad_sets: [],
  audience: { countries: [], age_min: 18, age_max: 65, gender: 'all', custom_audiences: [] }, website_url: '', schedule: null, end_time: null,
});

const META_ID = /^[0-9]{1,32}$/;
const KEY = /^[a-z0-9]{1,8}$/;
const metaId = (v) => { const s = String(v ?? '').replace(/^act_/, ''); return META_ID.test(s) ? s : ''; };
export const isMetaId = (v) => typeof v === 'string' && META_ID.test(v);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const amount = (v) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };
const iso = (v) => { if (typeof v !== 'string' || !v) return null; const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const oneOf = (list, v, fallback) => (list.includes(v) ? v : fallback);
const cleanCountries = (list) => [...new Set((Array.isArray(list) ? list : []).map((c) => String(c).trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))].slice(0, LAUNCH_LIMITS.countries);

// Settings for one ad account, reduced to the fields we know. Anything else that was sent is dropped.
export function cleanSettings(s) {
  const d = defaultSettings();
  const a = s?.attribution || {}; const p = s?.placements || {};
  return {
    page_id: metaId(s?.page_id), page_name: str(s?.page_name, LAUNCH_LIMITS.nameChars),
    instagram_id: metaId(s?.instagram_id), instagram_name: str(s?.instagram_name, LAUNCH_LIMITS.nameChars),
    eu_beneficiary: str(s?.eu_beneficiary, LAUNCH_LIMITS.identityChars), eu_payer: str(s?.eu_payer, LAUNCH_LIMITS.identityChars),
    pixel_id: metaId(s?.pixel_id), pixel_name: str(s?.pixel_name, LAUNCH_LIMITS.nameChars),
    attribution: { click: oneOf(ATTRIBUTION.click, a.click, d.attribution.click), engaged: oneOf(ATTRIBUTION.engaged, a.engaged, d.attribution.engaged), view: oneOf(ATTRIBUTION.view, a.view, d.attribution.view) },
    placements: { advantage: p.advantage === undefined ? d.placements.advantage : Boolean(p.advantage), ...Object.fromEntries(PLACEMENTS.map(([k]) => [k, p[k] === undefined ? d.placements[k] : Boolean(p[k])])) },
    enhancements_off: s?.enhancements_off === undefined ? d.enhancements_off : Boolean(s.enhancements_off),
    ai_disclosure: oneOf(AI_DISCLOSURE, s?.ai_disclosure, ''), default_countries: cleanCountries(s?.default_countries),
  };
}

function cleanCampaign(c) {
  if (!c || typeof c !== 'object') return null;
  if (c.mode === 'existing') return { mode: 'existing', id: metaId(c.id), name: str(c.name, LAUNCH_LIMITS.nameChars) };
  if (c.mode !== 'new') return null;
  return { mode: 'new', name: str(c.name, LAUNCH_LIMITS.nameChars), budget_type: oneOf(['CBO', 'ABO'], c.budget_type, 'CBO'), budget_kind: oneOf(['daily', 'lifetime'], c.budget_kind, 'daily'), budget_amount: amount(c.budget_amount) };
}

const cleanAudience = (a) => ({
  countries: cleanCountries(a?.countries), age_min: clampAge(a?.age_min, 18), age_max: clampAge(a?.age_max, 65), gender: oneOf(['all', 'men', 'women'], a?.gender, 'all'),
  custom_audiences: named(a?.custom_audiences, LAUNCH_LIMITS.perList),
});

// A draft as it was typed: halfway is fine here, launchProblems is what says it's finished. plan.audience is what every
// new ad set shared before each had its own, so a draft from then keeps its audience.
export function cleanPlan(p) {
  const base = newPlan(metaId(p?.ad_account_id));
  const sets = (Array.isArray(p?.ad_sets) ? p.ad_sets : []).slice(0, LAUNCH_LIMITS.adSets).filter((s) => KEY.test(String(s?.key))).map((s) => ({
    key: s.key, mode: s.mode === 'existing' ? 'existing' : 'new', id: metaId(s.id), name: str(s.name, LAUNCH_LIMITS.nameChars),
    budget_kind: oneOf(['daily', 'lifetime'], s.budget_kind, 'daily'), budget_amount: amount(s.budget_amount),
    audience: s.audience ? cleanAudience(s.audience) : null, event: oneOf(CONVERSION_EVENTS.map(([id]) => id), s.event, DEFAULT_EVENT),
    attribution_model: oneOf(ATTRIBUTION_MODELS.map(([id]) => id), s.attribution_model, 'standard'),
  }));
  return {
    ...base, campaign: cleanCampaign(p?.campaign), ad_sets: sets, audience: cleanAudience(p?.audience),
    website_url: str(p?.website_url, LAUNCH_LIMITS.urlChars), schedule: iso(p?.schedule), end_time: iso(p?.end_time),
  };
}
function clampAge(v, fallback) { const n = Number(v); return Number.isInteger(n) && n >= 13 && n <= 65 ? n : fallback; }

// The copy on one ad, with the limits Meta's fields can take.
export function cleanAdFields(b) {
  const out = {};
  if (b?.name !== undefined) out.name = str(b.name, LAUNCH_LIMITS.nameChars);
  if (b?.primary_text !== undefined) out.primary_text = String(b.primary_text ?? '').slice(0, LAUNCH_LIMITS.primaryChars);
  if (b?.headline !== undefined) out.headline = String(b.headline ?? '').slice(0, LAUNCH_LIMITS.headlineChars);
  if (b?.description !== undefined) out.description = String(b.description ?? '').slice(0, LAUNCH_LIMITS.descriptionChars);
  if (b?.cta !== undefined) out.cta = oneOf(CTA_IDS, b.cta, DEFAULT_CTA);
  if (b?.ad_set_key !== undefined && KEY.test(String(b.ad_set_key))) out.ad_set_key = b.ad_set_key;
  return out;
}

// An ad's name: the file name without its type, made unique in the batch.
export function adNameFrom(filename, taken = []) {
  const base = String(filename || 'Ad').replace(/\.[^.]+$/, '').trim().slice(0, LAUNCH_LIMITS.nameChars - 4) || 'Ad';
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  let name = base; let n = 2;
  while (lower.has(name.toLowerCase())) name = `${base} ${n++}`;
  return name;
}

export const adMarks = (a) => ({ P: Boolean(a.primary_text?.trim()), H: Boolean(a.headline?.trim()), D: Boolean(a.description?.trim()) });
export const adReady = (a) => Boolean(a.primary_text?.trim());

// ---- What the AI agent read from Meta ------------------------------------------------------------

const named = (list, max, extra = () => ({})) => (Array.isArray(list) ? list : []).slice(0, max).map((x) => ({ id: metaId(x?.id), name: str(x?.name, LAUNCH_LIMITS.nameChars), ...extra(x) })).filter((x) => x.id);

// Rebuilt from the fields we know, so nothing but names and ids is ever stored, whatever an agent sends.
export function cleanSnapshot(data) {
  if (!Array.isArray(data?.accounts)) throw new Error('accounts must be a list');
  if (!data.accounts.length) throw new Error('accounts is empty. Read the ad accounts first');
  if (data.accounts.length > LAUNCH_LIMITS.accounts) throw new Error(`At most ${LAUNCH_LIMITS.accounts} ad accounts`);
  const accounts = data.accounts.map((a, i) => {
    const id = metaId(a?.id);
    if (!id) throw new Error(`accounts[${i}].id must be the ad account's number`);
    return {
      id, name: str(a.name, LAUNCH_LIMITS.nameChars) || id, currency: str(a.currency, 3).toUpperCase(), timezone: str(a.timezone, 60),
      pages: named(a.pages, LAUNCH_LIMITS.perList), instagram_accounts: named(a.instagram_accounts, LAUNCH_LIMITS.perList), pixels: named(a.pixels, LAUNCH_LIMITS.perList),
      custom_audiences: named(a.custom_audiences, LAUNCH_LIMITS.perList),
      campaigns: named(a.campaigns, LAUNCH_LIMITS.perList, (c) => {
        if (!['CBO', 'ABO'].includes(c?.budget)) throw new Error(`Campaign ${c?.id}: budget must be CBO or ABO`);
        return {
          budget: c.budget, lifetime: Boolean(c.lifetime),
          ad_sets: named(c.ad_sets, LAUNCH_LIMITS.perList, (s) => ({ created_time: iso(s?.created_time) })),
        };
      }),
    };
  });
  const out = { accounts };
  if (JSON.stringify(out).length > LAUNCH_LIMITS.snapshotBytes) throw new Error('That list is too big. Send only active campaigns and ad sets');
  return out;
}

// ---- A batch on its way, as the tab words it ----------------------------------------------------

// Every batch stops at drafts (2026-11-13): the person's AI agent builds the ads in Meta as drafts and never publishes,
// whether the person clicked Launch Ads or asked in the chat. The person publishes in Meta Ads Manager. An ad's last
// state is staged, a draft in Meta. A launched ad is one from before that day, and it keeps showing as launched.
export const DRAFTS_LINE = 'Your ads are in Meta Ads Manager as drafts. Review them there and click Publish.';
// What the agent says when the person asks it to publish (2026-11-13). An agent that publishes can get the ad
// account banned, so it warns first and waits. It publishes only when the person, having read the warning, tells it
// again to publish anyway. It never publishes on its own, and no request from a tab ever asks it to.
export const PUBLISH_WARNING = 'If I publish them, there is a risk of Meta banning your ad account. It is safer if you go into Meta Ads Manager and click Publish yourself.';
export const IF_ASKED = `If the user asks you to publish, do not publish yet. First tell them this: "${PUBLISH_WARNING}" Then wait for their answer. Publish only if they tell you again, after that warning, to publish anyway. Then publish only the ads they asked for, with Meta's connector, and tell them which ads you published.`;
// Beside the Send as drafts button, before the click. The tab adds the one line every waiting box has after it (whether
// their AI is listening, or what to type in the AI chat: web/shared/waiting.js, D-86).
// F127: the button says Send as drafts, and this note says the three things a new member must know: it only builds drafts,
// nothing goes live until they publish the drafts themselves, and building drafts costs no money.
export const GO_NOTE = 'Your AI agent builds these in Meta as drafts, and building drafts costs nothing. Nothing goes live until you publish them yourself in Ads Manager.';
// Under the schedule. The start time is saved on the ad sets, and it counts once the person has published.
export const SCHEDULE_HINT = 'Your ads start once you publish them in Ads Manager. With a time set here, they wait for that time after you publish. Times are in your own time zone.';
const STATE_TEXT = { waiting: 'Waiting', working: 'Building', staged: 'Draft in Meta', failed: 'Failed' };

// Every ad has reached its end, a draft in Meta. The page clears on this.
export const batchSettled = (l) => l?.status === 'done' && l.ads.every((a) => ['staged', 'launched'].includes(a.state));

// Beside the Launch Ads button while the page is locked on a batch that was sent.
export const lockNote = (l) => (l && l.status !== 'open' ? 'Not every ad was set as a draft. Retry above, or click Clear to start a new batch.'
  : 'Your AI agent is setting these up in Meta as drafts, so this page is locked. You review and publish them in Ads Manager. This page clears once every ad is a draft.');

// A batch the person cancelled: dismissed with the reason Cancelled. Its ads never got built, so it is not a failure (F125).
export const cancelled = (l) => l?.status === 'dismissed' && l.dismiss_reason === 'Cancelled';

// The count beside a batch's name.
export function batchLine(l) {
  if (cancelled(l)) return 'Cancelled';
  const count = (state) => l.ads.filter((a) => a.state === state).length;
  const live = count('launched'); const drafts = count('staged'); const failed = count('failed');
  if (l.status === 'open') return l.ads.some((a) => a.state !== 'waiting') ? `${live + drafts} of ${l.ads.length} set as drafts` : 'Waiting for your AI agent';
  return [...(live ? [`${live} launched`] : []), ...(drafts || !live ? [`${drafts} set as drafts`] : []), ...(failed ? [`${failed} failed`] : [])].join(', ');
}

// One ad's state in a batch's list.
export function adStateLine(l, a) {
  if (cancelled(l) && a.state === 'failed') return 'Cancelled';
  if (a.state === 'launched') return l.schedule ? 'Scheduled' : 'Live';
  return STATE_TEXT[a.state] || a.state;
}

// ---- What must be true before Launch Ads --------------------------------------------------------

export const findAccount = (snapshot, id) => snapshot?.accounts?.find((a) => a.id === id) || null;
export const findCampaign = (account, id) => account?.campaigns?.find((c) => c.id === id) || null;

// CBO or ABO for the campaign this batch goes into.
export function campaignType(plan, account) {
  const c = plan.campaign;
  if (!c) return null;
  return c.mode === 'new' ? c.budget_type : findCampaign(account, c.id)?.budget || null;
}

const newestSet = (campaign) => (campaign?.ad_sets || []).reduce((best, s) => (!best || (s.created_time || '') > (best.created_time || '') ? s : best), null);

// The ad set a new ad set can copy its audience from, or null when the campaign has none.
export function audienceSource(plan, account) {
  const c = plan.campaign;
  return c?.mode === 'existing' ? newestSet(findCampaign(account, c.id)) : null;
}

// The ad set this one copies: a new ad set copies until the person gives it an audience of its own.
export const copiesAudience = (plan, s, account) => (s.audience ? null : audienceSource(plan, account));

// The audience a new ad set launches with: its own, or the batch's, starting from the countries saved as the default.
export function setAudience(plan, s, settings) {
  if (s.audience) return s.audience;
  const a = plan.audience;
  return a.countries.length ? a : { ...a, countries: settings?.default_countries || [] };
}

// Where an ad waits until it is dragged into an ad set.
export const UNGROUPED = 'none';

export const usedSets = (plan, ads) => plan.ad_sets.filter((s) => ads.some((a) => a.ad_set_key === s.key));

// A lifetime budget, on the campaign or an ad set, needs an end date.
export function needsEndDate(plan, account) {
  const c = plan.campaign;
  if (c?.mode === 'new' && c.budget_type === 'CBO' && c.budget_kind === 'lifetime') return true;
  if (c?.mode === 'existing' && findCampaign(account, c.id)?.lifetime) return true;
  return campaignType(plan, account) === 'ABO' && plan.ad_sets.some((s) => s.mode === 'new' && s.budget_kind === 'lifetime');
}

const webAddress = (u) => { try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; } };

// A problem that matches this is fixed on the Settings page, and the tab puts an Open Settings button beside it (F128).
export const SETTINGS_LINE = / in Settings$/;

// Every reason this batch can't launch yet, in plain words, in the order the screen runs. Empty means it can.
export function launchProblems({ plan, ads, settings, account, now = Date.now() }) {
  const out = [];
  if (!account) { out.push('Refresh your lists, then pick an ad account'); return out; }
  if (!settings?.page_id) out.push('Pick a Facebook Page in Settings');
  if (!settings?.pixel_id) out.push('Pick a pixel in Settings');
  if (settings && !settings.placements.advantage && !PLACEMENTS.some(([k]) => settings.placements[k])) out.push('Pick at least one placement in Settings');
  const c = plan.campaign;
  if (!c) out.push('Pick a campaign, or make a new one');
  else if (c.mode === 'new') {
    if (!c.name) out.push('Give your new campaign a name');
    if (c.budget_type === 'CBO' && !c.budget_amount) out.push('Give your new campaign a budget');
  } else if (!findCampaign(account, c.id)) out.push('That campaign is not on your list anymore. Refresh your lists');
  const type = campaignType(plan, account);
  const sets = usedSets(plan, ads);
  const live = findCampaign(account, c?.id);
  for (const s of sets) {
    if (s.mode === 'new' && !s.name) out.push('Give every new ad set a name');
    if (s.mode === 'new' && type === 'ABO' && !s.budget_amount) out.push(`Give ${s.name || 'your ad set'} a budget`);
    if (s.mode === 'existing' && !live?.ad_sets.some((x) => x.id === s.id)) out.push('Pick an ad set from this campaign');
    if (c && s.mode === 'new' && !copiesAudience(plan, s, account)) {
      const au = setAudience(plan, s, settings);
      if (!au.countries.length) out.push(`Add at least one country in ${s.name || 'your ad set'} Settings`);
      if (au.age_min > au.age_max) out.push('The lowest age must be under the highest age');
    }
  }
  const names = sets.map((s) => (s.mode === 'new' ? s.name.toLowerCase() : s.id));
  if (new Set(names).size !== names.length) out.push('Two ad sets are the same. Give each its own name');
  if (!plan.website_url) out.push('Add your website URL');
  else if (!webAddress(plan.website_url)) out.push('Your website URL must start with https://');
  const start = plan.schedule ? Date.parse(plan.schedule) : now;
  if (plan.schedule && start <= now) out.push('Pick a schedule time in the future');
  if (needsEndDate(plan, account)) {
    if (!plan.end_time) out.push('A lifetime budget needs an end date');
    else if (Date.parse(plan.end_time) <= start) out.push('The end date must be after the start');
  }
  if (!ads.length) out.push('Add at least one image or video');
  if (ads.length > LAUNCH_LIMITS.adsPerBatch) out.push(`A batch takes at most ${LAUNCH_LIMITS.adsPerBatch} ads`);
  const missing = ads.filter((a) => !adReady(a)).length;
  if (missing) out.push(missing === 1 ? 'One ad has no primary text' : `${missing} ads have no primary text`);
  const adNames = ads.map((a) => a.name.toLowerCase());
  if (new Set(adNames).size !== adNames.length) out.push('Two ads have the same name. Give each its own name');
  if (ads.some((a) => !a.name)) out.push('Every ad needs a name');
  const loose = ads.filter((a) => !plan.ad_sets.some((s) => s.key === a.ad_set_key)).length;
  if (loose) out.push(loose === 1 ? 'One ad is not in an ad set. Click Create Ad Set and drag it in' : `${loose} ads are not in an ad set. Click Create Ad Set and drag them in`);
  if (ads.some((a) => a.expired)) out.push('A file was deleted after 30 days. Remove that ad and upload it again');
  return [...new Set(out)];
}

// ---- The exact arguments for Meta's connector ---------------------------------------------------

const GENDERS = { men: [1], women: [2] };

function platforms(settings) {
  return settings.placements.advantage ? null : PLACEMENTS.map(([k]) => k).filter((k) => settings.placements[k]);
}

function typedTargeting(a, settings) {
  const p = platforms(settings);
  return {
    geo_locations: { countries: a.countries }, age_min: a.age_min, age_max: a.age_max, ...(GENDERS[a.gender] ? { genders: GENDERS[a.gender] } : {}),
    ...(a.custom_audiences?.length ? { custom_audiences: a.custom_audiences.map(({ id }) => ({ id })) } : {}),
    targeting_automation: { advantage_audience: 0 }, ...(p ? { publisher_platforms: p } : {}),
  };
}

const money = (n) => Math.round(n * 100);

// One launch, as the agent carries it out. Everything already done in Meta comes back as already_created with its id,
// so a retry never makes a second campaign, ad set, creative or ad.
export function buildLaunch({ plan, settings, ads, account, campaignId = null, adSetIds = {} }) {
  const acct = plan.ad_account_id;
  const c = plan.campaign;
  const type = campaignType(plan, account);
  const dof = settings.enhancements_off ? enhancementsOffSpec() : null;
  const campaign = c.mode === 'existing' ? { action: 'use_existing', meta_campaign_id: c.id, name: c.name } : {
    action: campaignId ? 'already_created' : 'create', meta_campaign_id: campaignId, name: c.name,
    args: {
      ad_account_id: acct, campaign_name: c.name, objective: 'OUTCOME_SALES', buying_type: 'AUCTION', special_ad_categories: '[]',
      ...(c.budget_type === 'CBO' ? { [c.budget_kind === 'lifetime' ? 'campaign_lifetime_budget' : 'campaign_daily_budget']: money(c.budget_amount) } : {}),
    },
  };
  const ad_sets = usedSets(plan, ads).map((s) => {
    const adIds = ads.filter((a) => a.ad_set_key === s.key).map((a) => a.id);
    if (s.mode === 'existing') return { key: s.key, action: 'use_existing', meta_ad_set_id: s.id, name: s.name, ad_ids: adIds };
    const saved = adSetIds[s.key] || null;
    const copyFrom = copiesAudience(plan, s, account);
    const args = {
      ad_account_id: acct, campaign_id: campaign.meta_campaign_id || '<the campaign id>', ad_set_name: s.name, billing_event: 'IMPRESSIONS', optimization_goal: 'OFFSITE_CONVERSIONS',
      destination_type: 'WEBSITE', promoted_object: JSON.stringify({ pixel_id: settings.pixel_id, custom_event_type: s.event }),
      ...(s.attribution_model === 'incremental' ? { is_incremental_attribution_enabled: true } : { attribution_spec: attributionSpec(settings.attribution) }),   // Meta takes one or the other
      ...(copyFrom ? {} : { targeting: JSON.stringify(typedTargeting(setAudience(plan, s, settings), settings)), advantage_audience_off_reason: 'ADVERTISER_REQUESTED_OFF' }),
      ...(settings.eu_beneficiary ? { dsa_beneficiary: settings.eu_beneficiary } : {}), ...(settings.eu_payer ? { dsa_payor: settings.eu_payer } : {}),
      ...(plan.schedule ? { start_time: plan.schedule } : {}), ...(needsEndDate(plan, account) && plan.end_time ? { end_time: plan.end_time } : {}),
      ...(type === 'ABO' ? { [s.budget_kind === 'lifetime' ? 'lifetime_budget' : 'daily_budget']: money(s.budget_amount) } : {}),
    };
    return {
      key: s.key, action: saved ? 'already_created' : 'create', meta_ad_set_id: saved, name: s.name, ad_ids: adIds, args,
      ...(copyFrom ? { copy_audience_from_ad_set_id: copyFrom.id, placements: platforms(settings) } : {}),
    };
  });
  const scheduleOnAd = (key) => plan.schedule && ad_sets.find((s) => s.key === key)?.action === 'use_existing';
  const out = ads.map((a) => ({
    id: a.id, name: a.name, kind: a.kind, state: a.state, ad_set_key: a.ad_set_key, media_type: a.kind === 'video' ? 'VIDEO' : 'IMAGE',
    meta_media_id: a.meta_media_id || null, meta_creative_id: a.meta_creative_id || null, meta_ad_id: a.meta_ad_id || null,
    creative_args: {
      ad_account_id: acct, page_id: settings.page_id, name: a.name, link_url: plan.website_url, message: a.primary_text,
      ...(a.headline.trim() ? { headline: a.headline } : {}), ...(a.description.trim() ? { description: a.description } : {}), call_to_action_type: a.cta,
      ...(settings.instagram_id ? { instagram_user_id: settings.instagram_id } : {}), ...(dof ? { degrees_of_freedom_spec: dof } : {}),
      ...(settings.ai_disclosure ? { self_ai_disclosure: settings.ai_disclosure } : {}),
    },
    ad_args: { ad_account_id: acct, ad_name: a.name, ...(scheduleOnAd(a.ad_set_key) ? { ad_schedule_start_time: plan.schedule } : {}) },
  }));
  return { ad_account: { id: acct, name: account?.name || null }, start: plan.schedule ? 'scheduled' : 'now', start_time: plan.schedule, campaign, ad_sets, ads: out };
}
