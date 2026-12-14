// The Ad Uploader tab (memo create-studio-ad-uploader). It collects a batch and hands it to the person's own AI agent,
// which builds it in Meta as drafts through Meta's connector. The agent never publishes: the person does, in Meta Ads
// Manager, and the tab says so before and after Send as drafts. Nothing here talks to Meta. The batch is saved as a draft
// while it is filled in, so a reload loses nothing, and the 5 second tick only updates the lists and the batch's
// progress, never the form a person is typing in.
import { api, guardGuest } from './api.js';
import { HIDDEN_CODE } from './shared/hide-brands.js';
import { getToken } from './auth.js';
import { LIMITS } from './shared/edit-spec.js';
import { toast } from './grid.js';
import { TELL_LEAD, STILL_LEAD, SENT_TOAST, sayRow, goLine } from './shared/waiting.js';
import { icon } from './icons.js';
import { SETTINGS_LINE, cancelled, UNGROUPED, CTAS, COPY_FIELDS, PLACEMENTS, ATTRIBUTION, ATTRIBUTION_MODELS, CONVERSION_EVENTS, DEFAULT_EVENT, LAUNCH_LIMITS, MEDIA_ACCEPT, MEDIA_FORMAT, MEDIA_TYPES, DRAFTS_LINE, GO_NOTE, SCHEDULE_HINT, adMarks, adReady, adStateLine, audienceSource, batchLine, batchSettled, campaignType, cleanPlan, cleanSettings, copiesAudience, defaultSettings, findAccount, findCampaign, launchProblems, lockNote, needsEndDate, newPlan, setAudience } from './shared/launch-spec.js';
import { keep } from './shared/i18n-core.js';
import { metaCardState } from './shared/meta-connect-spec.js';
import { metaCard } from './meta-card.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ago = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const MARK_NAME = { P: 'Primary text', H: 'Headline', D: 'Description' };
// What the chip on an ad row says: the word, not the letter (F131).
const MARK_WORD = { P: 'Text', H: 'Headline', D: 'Description' };
const META_CONNECTOR = 'https://mcp.facebook.com/ads';
const AGE = { min: 18, max: 65 };
const ageText = (n) => (n >= AGE.max ? `${n}+` : String(n));
const GENDER_TEXT = { all: 'All', men: 'Male', women: 'Female' };

// Every country Meta can target by its two letters, named by the browser. Cuba, Iran, North Korea and Syria are left out.
const REGIONS = new Intl.DisplayNames(['en'], { type: 'region' });
const COUNTRIES = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IS IT JE JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
  .split(' ').map((code) => ({ code, name: REGIONS.of(code) })).sort((a, b) => a.name.localeCompare(b.name));
const countryName = (code) => COUNTRIES.find((c) => c.code === code)?.name || code;

// Checked against Meta's own docs and setup guides on 2026-10-30. A customer's first launch is what proves these.
const CONNECT_APPS = [
  { id: 'claude', label: 'Claude', steps: [
    ['In Claude, open Settings or Customize, then Connectors, and click Add custom connector.'],
    ['Name it Meta Ads and paste this address:', META_CONNECTOR],
    ['Click Add, then Connect, and log in with Facebook. Pick the business portfolios that hold your ad accounts.'],
    ['Start a new chat and make sure the connector is turned on.'],
  ] },
  { id: 'claude-code', label: 'Claude Code', steps: [
    ['In a terminal, run this:', `claude mcp add --transport http --scope user meta-ads ${META_CONNECTOR}`],
    ['Start a new chat, type /mcp, choose meta-ads and log in with Facebook.'],
    ['If the login doesn\'t work, add Meta on claude.ai with the Claude tab\'s steps instead. Claude Code picks it up when you sign in with the same Claude account.'],
  ] },
  // ChatGPT can only add Meta's connector with the member's own Meta developer app, so its tab sends them to Claude, as
  // setup's Meta step does (S18, D-223).
  { id: 'chatgpt', label: 'ChatGPT', note: 'Meta\'s connector works in Claude. ChatGPT can\'t add it yet.', steps: [
    ['Add Rendr to Claude first. Open the account menu behind your initial at the top right, click Settings, pick Claude and follow its steps.'],
    ['Then click the Claude tab above and follow its steps to add Meta.'],
  ] },
  { id: 'codex', label: 'Codex', note: 'Meta hasn\'t published steps for Codex yet, so these are the standard Codex steps. Try one small ad first.', steps: [
    ['In a terminal, run this:', `codex mcp add meta-ads --url ${META_CONNECTOR}`],
    ['Then run this and log in with Facebook:', 'codex mcp login meta-ads'],
    ['Start a new Codex session.'],
  ] },
  { id: 'other', label: 'Another agent', note: 'We haven\'t confirmed other agents yet. Any agent that can add a custom connector may work with this address, so try one small ad first.', steps: [
    ['Add a custom connector in your agent and paste this address:', META_CONNECTOR],
    ['Log in with Facebook when it asks.'],
  ] },
];

// keepNames: the options with a value are the account's own Page, Instagram or pixel names (sent back as names), so
// the translator never changes them.
function fill(select, items, value, keepNames = false) {
  select.replaceChildren(...items.map(([v, label]) => { const o = Object.assign(document.createElement('option'), { value: v, textContent: label }); if (keepNames && v) o.setAttribute('translate', 'no'); return o; }));
  select.value = items.some(([v]) => v === value) ? value : items[0]?.[0] ?? '';
}

// A video's cover frame, taken here because Meta needs one on every video ad. A format this browser can't play gives
// none, and the agent uses a thumbnail from Meta instead.
function videoPoster(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url });
    const done = (blob) => { clearTimeout(timer); URL.revokeObjectURL(url); resolve(blob); };
    const timer = setTimeout(() => done(null), 15000);
    v.addEventListener('error', () => done(null));
    v.addEventListener('loadeddata', () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); });
    v.addEventListener('seeked', () => {
      const c = Object.assign(document.createElement('canvas'), { width: v.videoWidth, height: v.videoHeight });
      if (!c.width) { done(null); return; }
      c.getContext('2d').drawImage(v, 0, 0);
      c.toBlob((b) => done(b), 'image/jpeg', 0.9);
    });
  });
}

export class UploaderTab {
  constructor(root) {
    this.selected = new Set();
    this.anchor = null;
    this.root = root;
    this.data = null;
    this.plan = newPlan();
    this.ads = [];
    this.account = '';
    this.view = 'upload';
    this.settingsDirty = false;   // Settings typed and not saved yet: a refresh must not overwrite them
    this.editing = null;       // the ad open in the panel
    this.set = null;           // the ad set open in its settings panel
    this.dropLine = el('div', 'up-drop-line');
    this.sig = '';
    this.app = 'claude';
    this.build();
    setInterval(() => this.tick(), 5000);
    document.addEventListener('cs:tour', (e) => this.onTour(e.detail));
  }

  build() {
    const c = LAUNCH_LIMITS;
    this.root.innerHTML = `
      <div class="up-meta-card" id="up-meta-card"></div>
      <div class="library-bar">
        <div class="segmented" id="up-view">
          <button type="button" data-view="upload" class="on">Upload</button><button type="button" data-view="settings">Settings</button><button type="button" data-view="connect">Connect</button>
        </div>
        <div class="dash-tools">
          <select class="field pick up-account" id="up-account" aria-label="Ad account" hidden></select>
          <button type="button" class="pill-btn ghost" id="up-refresh">Refresh lists</button>
          <span class="muted up-fresh" id="up-fresh"></span>
        </div>
      </div>
      <div class="edit-status up-note" id="up-refresh-status" hidden></div>
      <div id="up-page-upload">
        <div class="up-launches" id="up-launches"></div>
        <div class="edit-layout">
          <section class="edit-ask up-form">
            <div class="up-block" id="up-account-block" hidden><label class="up-label">Ad account<select class="field up-wide" id="up-account-main"></select></label></div>
            <div class="up-block" id="up-campaign-block">
              <div class="edit-head up-head"><strong>Campaign</strong><button type="button" class="link-btn" id="up-new-campaign">New campaign</button></div>
              <select class="field up-wide" id="up-campaign" aria-label="Campaign"></select>
              <div class="up-fields" id="up-campaign-new" hidden>
                <label class="up-label up-span">Campaign name<input class="field" id="up-c-name" maxlength="${c.nameChars}"></label>
                <div class="up-label">Budget type<div class="segmented" id="up-c-type"><button type="button" data-v="CBO">Campaign budget (CBO)</button><button type="button" data-v="ABO">Ad set budgets (ABO)</button></div></div>
                <div class="up-label" id="up-c-kind-wrap">Budget<div class="segmented" id="up-c-kind"><button type="button" data-v="daily">Daily</button><button type="button" data-v="lifetime">Lifetime</button></div></div>
                <label class="up-label" id="up-c-amount-wrap">Amount<input class="field" id="up-c-amount" type="number" min="1" step="0.01" inputmode="decimal"></label>
                <p class="edit-hint up-span" id="up-c-hint"></p>
              </div>
            </div>
            <div class="up-block" id="up-url-block">
              <label class="up-label">Website URL<input class="field" id="up-url" type="url" maxlength="${c.urlChars}" placeholder="https://yourstore.com/product"></label>
            </div>
            <div class="up-block" id="up-schedule-block">
              <label class="up-label">Schedule<input class="field" id="up-schedule" type="datetime-local"></label>
              <p class="edit-hint">${SCHEDULE_HINT}</p>
              <label class="up-label" id="up-end-wrap" hidden>End date<input class="field" id="up-end" type="datetime-local"></label>
            </div>
            <div class="edit-go" id="up-go"><button type="button" class="pill-btn primary" id="up-launch">Send as drafts</button><button type="button" class="pill-btn ghost" id="up-clear">Clear</button><span class="muted" id="up-go-note"></span></div>
            <ul class="up-problems" id="up-problems" hidden></ul>
          </section>
          <section class="edit-bin" id="up-bin">
            <div class="edit-head up-head"><span><strong>Ads</strong> <span class="muted" id="up-count"></span></span><button type="button" class="pill-btn ghost" id="up-add-set">Create Ad Set</button></div>
            <div class="clean-drop up-drop" id="up-drop">
              <p>Drop images and videos here</p>
              <button type="button" class="pill-btn ghost" id="up-choose">Choose files</button>
              <input type="file" id="up-file" multiple accept="${MEDIA_ACCEPT}" hidden>
              <span class="clean-note">PNG, JPG, GIF, MP4 or MOV, up to ${c.uploadCapText} each.</span>
            </div>
            <p class="edit-hint">Click an ad to highlight it. Hold Shift to highlight a run of ads, or Ctrl to pick them one by one, then drag them into an ad set. Drag an ad up or down to change its order. Double click an ad to open it.</p>
            <div class="edit-uploads" id="up-uploads"></div>
            <div class="up-groups" id="up-groups"></div>
          </section>
        </div>
      </div>
      <div id="up-page-settings" hidden>
        <section class="edit-ask up-settings">
          <p class="edit-hint up-settings-for" id="up-s-for"></p>
          <div class="up-fields">
            <label class="up-label">Facebook Page<select class="field" id="up-s-page"></select></label>
            <label class="up-label">Instagram page<select class="field" id="up-s-ig"></select></label>
            <label class="up-label">EU beneficiary name<input class="field" id="up-s-benef" maxlength="${c.identityChars}"></label>
            <label class="up-label">EU payer name<input class="field" id="up-s-payer" maxlength="${c.identityChars}"></label>
            <label class="up-label">Default pixel<select class="field" id="up-s-pixel"></select></label>
            <label class="up-label">AI disclosure<select class="field" id="up-s-ai"><option value="">Not set</option><option value="OPT_IN">Made or edited with AI</option><option value="OPT_OUT">Not made with AI</option></select></label>
          </div>
          <p class="edit-hint">Pixel: Meta uses it to count sales from your ads. Pick the one for your store. EU beneficiary is who the ads are for, and EU payer is who pays for them. Fill both only for ads shown in the EU, and your business name is fine. AI disclosure: leave Not set unless you want your ads labeled.</p>
          <div class="up-sub"><strong>Attribution window</strong>
            <div class="up-fields up-three">
              <label class="up-label">Click<select class="field" id="up-s-click">${ATTRIBUTION.click.map((d) => `<option value="${d}">${d} day${d > 1 ? 's' : ''}</option>`).join('')}</select></label>
              <label class="up-label">Engaged view<select class="field" id="up-s-engaged"><option value="1">1 day</option><option value="0">None</option></select></label>
              <label class="up-label">View-through<select class="field" id="up-s-viewthrough"><option value="1">1 day</option><option value="0">None</option></select></label>
            </div>
            <p class="edit-hint">How long after someone clicks or watches your ad Meta still counts a sale for it. The defaults are safe.</p>
          </div>
          <div class="up-sub"><strong>Placements</strong>
            <label class="up-check"><input type="checkbox" id="up-s-advantage"><span>Advantage+ placements</span></label>
            <p class="edit-hint">On: Meta picks where your ads show. Off: you pick the places below.</p>
            <div class="up-checks" id="up-s-places">${PLACEMENTS.map(([k, l]) => `<label class="up-check"><input type="checkbox" data-place="${k}"><span>${l}</span></label>`).join('')}</div>
          </div>
          <div class="up-sub"><label class="up-check"><input type="checkbox" id="up-s-enh"><span><strong>Turn off creative enhancements</strong><small>Keeps Meta from changing your image, text or call to action. This turns all of them off.</small></span></label></div>
          <div class="edit-go"><button type="button" class="pill-btn primary" id="up-s-save">Save settings</button><span class="muted" id="up-s-msg" role="status"></span></div>
        </section>
      </div>
      <div id="up-page-connect" hidden>
        <section class="edit-ask up-connect">
          <div class="edit-head"><strong>Connect Meta to your AI agent</strong></div>
          <p class="up-p">Your AI agent sets your ads up in Meta as drafts through Meta's own connector, and you publish them in Ads Manager. You log in with Facebook, so Rendr never sees your Meta password or token. Your AI agent also needs Rendr's connector, which you added during setup.</p>
          <div class="asst-tabs" id="up-apps" role="tablist"></div>
          <div class="asst-body" id="up-app-body"></div>
          <p class="edit-hint">Meta's connector is in open beta, so some accounts may not have it yet. Meta still reviews every ad, so try a small ad account first.</p>
          <div class="edit-go"><button type="button" class="pill-btn primary" id="up-load">Load my lists</button><span class="muted">Your AI agent needs to be online. It reads your ad accounts, Pages, Instagram accounts, pixels and active campaigns.</span></div>
        </section>
      </div>
      <div class="modal-backdrop" id="up-ad-modal" hidden>
        <form class="modal up-ad" id="up-ad-form">
          <strong id="up-ad-title" translate="no"></strong>
          <label class="up-label">Ad name<input class="field" id="up-ad-name" maxlength="${c.nameChars}"></label>
          <label class="up-label">Primary text<textarea class="field area" id="up-ad-primary" rows="6"></textarea></label>
          <label class="up-label">Headline<input class="field" id="up-ad-headline" maxlength="${c.headlineChars}"></label>
          <label class="up-label">Description<input class="field" id="up-ad-description" maxlength="${c.descriptionChars}"></label>
          <div class="up-fields">
            <label class="up-label">Call to action<select class="field" id="up-ad-cta">${CTAS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
            <label class="up-label">Ad set<select class="field" id="up-ad-set"></select></label>
          </div>
          <div class="up-copy" id="up-copy">
            <div class="up-copy-row"><label class="up-label">Copy from<select class="field" id="up-copy-from"></select></label><button type="button" class="pill-btn ghost" id="up-copy-from-go">Fill this ad</button></div>
            <div class="up-copy-row"><fieldset class="up-copy-to"><legend class="up-label">Copy to all ads</legend>${COPY_FIELDS.map(([k, l]) => `<label class="up-check"><input type="checkbox" data-copy="${k}" checked><span>${l}</span></label>`).join('')}</fieldset><button type="button" class="pill-btn ghost" id="up-copy-to-go">Copy to all ads</button></div>
          </div>
          <div class="modal-actions"><span class="muted up-saved" id="up-ad-saved" role="status"></span><button class="pill-btn primary" type="submit">Done</button></div>
          <div class="msg" id="up-ad-msg"></div>
        </form>
      </div>
      <div class="modal-backdrop" id="up-a-modal" hidden>
        <form class="modal up-set" id="up-a-form">
          <strong>Ad set settings</strong>
          <p id="up-a-for"></p>
          <label class="up-check" id="up-a-copy-wrap"><input type="checkbox" id="up-a-copy"><span id="up-a-copy-text"></span></label>
          <div class="up-set-audience" id="up-a-audience">
            <section class="up-card">
              <strong>Locations</strong>
              <div class="up-chips" id="up-a-chips"></div>
              <input class="field" id="up-a-country" placeholder="Search countries" autocomplete="off" aria-label="Search countries">
              <div class="up-matches" id="up-a-matches" hidden></div>
              <div class="up-card-foot"><span class="muted" id="up-a-default-msg" role="status"></span><button type="button" class="link-btn" id="up-a-default">Save as default</button></div>
            </section>
            <section class="up-card">
              <div class="up-card-head"><strong>Age range</strong><span class="up-tag" id="up-a-ages"></span></div>
              <div class="up-age"><span class="up-age-track"><i id="up-a-age-fill"></i></span><input type="range" id="up-a-age-min" min="${AGE.min}" max="${AGE.max}" aria-label="Lowest age"><input type="range" id="up-a-age-max" min="${AGE.min}" max="${AGE.max}" aria-label="Highest age"></div>
            </section>
            <section class="up-card">
              <strong>Gender</strong>
              <div class="up-gender" id="up-a-gender"><button type="button" data-g="men">Male</button><button type="button" data-g="women">Female</button></div>
            </section>
          </div>
          <details class="up-more" id="up-a-more">
            <summary>Additional settings</summary>
            <section class="up-card" id="up-a-custom-card">
              <strong>Custom audience</strong>
              <div class="up-chips" id="up-a-custom-chips"></div>
              <select class="field" id="up-a-custom" aria-label="Add a custom audience"></select>
              <p class="edit-hint" id="up-a-custom-hint" hidden>No custom audiences on your list yet. Click Refresh lists to load them.</p>
            </section>
            <label class="up-card up-label">Conversion event<select class="field" id="up-a-event">${CONVERSION_EVENTS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
            <label class="up-card up-label">Attribution model<select class="field" id="up-a-model">${ATTRIBUTION_MODELS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select><span class="edit-hint" id="up-a-model-hint"></span></label>
          </details>
          <div class="modal-actions"><button class="pill-btn primary" type="submit">Done</button></div>
        </form>
      </div>`;

    $('up-view').addEventListener('click', (e) => { const v = e.target.dataset.view; if (v) this.setView(v); });
    for (const s of ['up-account', 'up-account-main']) $(s).addEventListener('change', (e) => { this.pickAccount(e.target.value); });
    $('up-refresh').addEventListener('click', () => this.refreshLists());
    $('up-load').addEventListener('click', () => this.refreshLists());
    $('up-new-campaign').addEventListener('click', () => this.toggleNewCampaign());
    $('up-campaign').addEventListener('change', (e) => this.pickCampaign(e.target.value));
    for (const [id, key] of [['up-c-type', 'budget_type'], ['up-c-kind', 'budget_kind']]) {
      $(id).addEventListener('click', (e) => { const v = e.target.dataset.v; if (v) { this.plan.campaign[key] = v; this.renderForm(); this.savePlan(); } });
    }
    $('up-c-name').addEventListener('input', (e) => { this.plan.campaign.name = e.target.value; this.savePlan(); });
    $('up-c-amount').addEventListener('input', (e) => { this.plan.campaign.budget_amount = e.target.value === '' ? null : Number(e.target.value); this.savePlan(); });
    $('up-url').addEventListener('input', (e) => { this.plan.website_url = e.target.value.trim(); this.savePlan(); });
    $('up-schedule').addEventListener('change', (e) => { this.plan.schedule = e.target.value ? new Date(e.target.value).toISOString() : null; this.savePlan(); });
    $('up-end').addEventListener('change', (e) => { this.plan.end_time = e.target.value ? new Date(e.target.value).toISOString() : null; this.savePlan(); });
    $('up-launch').addEventListener('click', () => this.launch());
    $('up-clear').addEventListener('click', () => this.clearAll());
    $('up-add-set').addEventListener('click', () => this.addSet());
    $('up-choose').addEventListener('click', () => $('up-file').click());
    $('up-file').addEventListener('change', (e) => { this.upload([...e.target.files]); e.target.value = ''; });
    const drop = $('up-drop');
    drop.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); this.upload([...e.dataTransfer.files]); });
    $('up-s-save').addEventListener('click', () => this.saveSettings());
    // Settings the person changed and has not saved stay on screen when they switch views or the lists refresh (F133).
    for (const ev of ['input', 'change']) $('up-page-settings').addEventListener(ev, () => { this.settingsDirty = true; $('up-s-msg').textContent = 'Not saved yet. Click Save settings.'; });
    $('up-s-advantage').addEventListener('change', () => this.showPlaces());
    $('up-ad-form').addEventListener('submit', (e) => { e.preventDefault(); this.closeAd(); });
    $('up-ad-modal').addEventListener('click', (e) => { if (e.target.id === 'up-ad-modal') this.closeAd(); });
    for (const id of ['up-ad-name', 'up-ad-primary', 'up-ad-headline', 'up-ad-description']) $(id).addEventListener('input', () => this.saveAd());
    for (const id of ['up-ad-cta', 'up-ad-set']) $(id).addEventListener('change', () => this.saveAd());
    $('up-copy-from-go').addEventListener('click', () => this.copyFrom());
    $('up-copy-to-go').addEventListener('click', () => this.copyTo());
    $('up-a-form').addEventListener('submit', (e) => { e.preventDefault(); this.closeSet(); });
    $('up-a-modal').addEventListener('click', (e) => { if (e.target.id === 'up-a-modal') this.closeSet(); });
    $('up-a-copy').addEventListener('change', (e) => {
      this.set.audience = e.target.checked ? null : structuredClone(setAudience(this.plan, this.set, this.settings));
      this.renderSet(); this.savePlan();
    });
    const search = $('up-a-country');
    search.addEventListener('input', () => this.showMatches());
    search.addEventListener('focus', () => this.showMatches());
    search.addEventListener('blur', () => { $('up-a-matches').hidden = true; });
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const first = this.countryMatches()[0];
      if (first) this.addCountry(first.code);
    });
    $('up-a-default').addEventListener('click', () => this.saveDefaultCountries());
    for (const [id, key] of [['up-a-age-min', 'age_min'], ['up-a-age-max', 'age_max']]) {
      $(id).addEventListener('input', (e) => {
        const a = this.ownAudience();
        const n = Number(e.target.value);
        a[key] = key === 'age_min' ? Math.min(n, a.age_max) : Math.max(n, a.age_min);
        this.renderAges(a); this.savePlan();
      });
    }
    $('up-a-gender').addEventListener('click', (e) => {
      const side = e.target.dataset.g;
      if (!side) return;
      const a = this.ownAudience();
      // Both on means everyone, and the last one on stays on.
      const on = new Set(a.gender === 'all' ? ['men', 'women'] : [a.gender]);
      if (on.has(side) && on.size > 1) on.delete(side); else on.add(side);
      a.gender = on.size > 1 ? 'all' : [...on][0];
      this.renderGender(a); this.savePlan();
    });
    $('up-a-custom').addEventListener('change', (e) => {
      const row = this.accountRow?.custom_audiences?.find((x) => x.id === e.target.value);
      if (row) this.ownAudience().custom_audiences.push({ id: row.id, name: row.name });
      this.renderCustom(); this.savePlan();
    });
    $('up-a-event').addEventListener('change', (e) => { this.set.event = e.target.value; this.savePlan(); });
    $('up-a-model').addEventListener('change', (e) => { this.set.attribution_model = e.target.value; this.renderModelHint(); this.savePlan(); });
    this.renderApps();
  }

  // ---- Loading ----

  async show() {
    if (this.planTimer) await this.flushPlan().catch(() => {});
    await this.load(true);
    if (!this.data) return;
    if (!this.seenView) { this.seenView = true; this.setView('upload'); }
  }

  async load(first = false) {
    let d;
    try { d = await api('GET', '/api/uploader'); } catch (e) {
      // Hide brands is on: every name here is a Meta account, page or campaign, so the tab says so instead of loading.
      if (e.code === HIDDEN_CODE) {
        if (!this.brandsHidden) { this.brandsHidden = true; const box = document.createElement('div'); box.className = 'empty-note'; box.textContent = e.message; this.root.replaceChildren(box); }
        return;
      }
      if (first) toast(e.message, null, null, { error: true });
      return;
    }
    const hadSnapshot = this.data?.refreshed_at;
    this.data = d;
    if (first) {
      this.account = d.draft?.plan?.ad_account_id || d.snapshot?.accounts?.[0]?.id || '';
      this.plan = d.draft?.plan ? cleanPlan(d.draft.plan) : newPlan(this.account);
      this.plan.ad_account_id ||= this.account;
      this.ads = d.draft?.ads || [];
      // A batch still with the agent stays on screen after a reload, unless the person has started a new one.
      const going = d.draft ? null : d.launches.find((l) => l.status === 'open');
      this.sent = going?.id || null;
      if (going) { this.plan = cleanPlan(going.plan); this.ads = going.ads; this.account = this.plan.ad_account_id || this.account; }
    } else if (d.refreshed_at && d.refreshed_at !== hadSnapshot) {
      this.account ||= d.snapshot?.accounts?.[0]?.id || '';
      this.plan.ad_account_id ||= this.account;
      // The first lists just arrived: settings come next, once per ad account.
      if (!hadSnapshot && this.view === 'connect') this.setView(d.settings[this.account] ? 'upload' : 'settings');
    }
    // The person's AI agent can send the batch on this page from the chat. The page then follows it as if sent here.
    const took = !first && !this.sent && this.ads.length ? d.launches.find((l) => l.status === 'open' && l.ads.some((a) => a.id === this.ads[0].id)) : null;
    if (took) {
      clearTimeout(this.planTimer); this.planTimer = null;
      this.sent = took.id; this.plan = cleanPlan(took.plan); this.ads = took.ads;
      this.renderForm(); this.renderAds();
    }
    this.renderBar();
    this.renderLaunches();
    if (first || d.refreshed_at !== hadSnapshot) { this.renderForm(); this.renderAds(); this.renderSettings(); }
    this.watchSent();
  }

  // A batch that was sent stays on the page, locked, until every ad is a draft in Meta (batchSettled). Then the page
  // clears for the next one. If an ad failed the batch stays too, so the person can see it while they retry, and Clear
  // lets them move on. The note beside the button says, before and after, that the agent only builds drafts and the
  // person publishes them.
  watchSent() {
    const l = this.data.launches.find((x) => x.id === this.sent);
    // A cancelled batch is over too: the form unlocks, and the card stays to say Cancelled (F125).
    if (batchSettled(l) || cancelled(l)) { this.resetForm(); return; }
    this.renderLock(l);
  }

  renderLock(l) {
    const on = Boolean(this.sent);
    for (const n of $('up-go').parentElement.children) if (n.id !== 'up-go') n.inert = on;
    $('up-bin').inert = on;
    $('up-launch').disabled = on;
    $('up-account').disabled = on;
    // Before the click the note ends on the line for the state their AI is in now, written for before anything is sent
    // (web/shared/waiting.js goLine, R22). This runs on every 5 second tick, so the line follows the top bar.
    $('up-go-note').textContent = on ? lockNote(l) : `${GO_NOTE} ${goLine()}`;
  }

  resetForm() {
    this.sent = null;
    this.ads = [];
    this.selected.clear();
    this.plan = newPlan(this.account);
    this.showProblems([]);
    this.renderForm(); this.renderAds(); this.renderLock();
    this.flushPlan().catch(() => {});
  }

  // Clears this page only: the settings set once per ad account stay, and a batch already with the agent carries on.
  async clearAll() {
    if (!confirm(this.sent ? 'Clear this page? Your AI agent keeps working on the batch it already has.' : 'Clear this batch? Your ads, ad sets, campaign, URL and schedule come off this page. Your Settings stay.')) return;
    clearTimeout(this.planTimer);
    this.planTimer = null;
    try {
      await this.orderSaved;
      await api('POST', '/api/launches/draft/clear');
      this.resetForm();
    } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  tick() {
    if (document.hidden || this.root.hidden) return;
    this.load().catch(() => {});
  }

  get accountRow() { return findAccount(this.data?.snapshot, this.account); }
  get settings() { return cleanSettings(this.data?.settings?.[this.account] || defaultSettings()); }

  setView(view) {
    this.view = view;
    for (const b of $('up-view').children) b.classList.toggle('on', b.dataset.view === view);
    this.paintView();
    if (view === 'settings') this.renderSettings();
  }

  // Never linked: the "Connect your Meta account" card is the first thing on the tab and nothing else shows until the
  // member opens the Connect page from it (2026-12-11). Expired: the card comes back above the working tab.
  metaState() { return metaCardState({ tab: 'uploader', accounts: this.data?.snapshot?.accounts || [], request: this.data?.refresh }); }

  paintView() {
    const state = this.view === 'connect' ? null : this.metaState();
    for (const v of ['upload', 'settings', 'connect']) $(`up-page-${v}`).hidden = v !== this.view || (state === 'connect' && v !== 'connect');
    $('up-view').hidden = state === 'connect';
    if (state === this.cardState) return;
    this.cardState = state;
    $('up-meta-card').replaceChildren(...(state ? [metaCard(state, () => this.setView('connect'))] : []));
  }

  pickAccount(id) {
    this.account = id;
    this.plan.ad_account_id = id;
    this.plan.campaign = null;
    this.plan.ad_sets = this.plan.ad_sets.map((s) => ({ ...s, mode: 'new', id: '', audience: s.audience && { ...s.audience, custom_audiences: [] } }));   // custom audiences belong to one ad account
    $('up-account').value = id; $('up-account-main').value = id;
    this.settingsDirty = false;   // another ad account loads its own saved values
    this.savePlan();
    this.renderForm(); this.renderAds(); this.renderSettings();
  }

  // ---- The bar ----

  renderBar() {
    const { snapshot, refreshed_at: at, refresh } = this.data;
    const accounts = snapshot?.accounts || [];
    // Only when the list changed: redrawing an open dropdown every 5 seconds would close it under the person's hand.
    const listSig = JSON.stringify(accounts.map((a) => [a.id, a.name]));
    if (listSig !== this.accountSig) {
      this.accountSig = listSig;
      for (const s of ['up-account', 'up-account-main']) fill($(s), accounts.map((a) => [a.id, a.name]), this.account);
    }
    this.paintView();
    $('up-account').hidden = accounts.length < 2;
    $('up-account-block').hidden = accounts.length < 2;
    $('up-fresh').textContent = at ? `Lists refreshed ${ago(at)}` : 'No lists yet';
    const s = $('up-refresh-status');
    const open = refresh?.status === 'open';
    $('up-refresh').disabled = open;
    $('up-load').disabled = open;
    if (open) {
      s.hidden = false;
      s.replaceChildren(el('strong', '', 'Waiting for your AI agent'),
        el('span', 'muted', Date.now() - Date.parse(refresh.created_at) > 3 * 60000
          ? STILL_LEAD
          : TELL_LEAD));
      const cancel = el('button', 'pill-btn ghost', 'Cancel');
      cancel.type = 'button';
      cancel.addEventListener('click', async () => { try { await api('POST', `/api/launch-requests/${refresh.id}/dismiss`, { reason: 'Cancelled' }); await this.load(); } catch (e) { toast(e.message, null, null, { error: true }); } });
      // The sentence to send sits in its own box with Copy, and Cancel at the far end, as in the Plan and Video Editing tabs.
      s.append(sayRow(refresh.id, cancel));
    } else if (refresh?.status === 'dismissed' && refresh.dismiss_reason !== 'Cancelled') {
      s.hidden = false;
      s.replaceChildren(el('strong', '', 'Your AI agent could not refresh your lists'), el('span', 'muted', refresh.dismiss_reason || ''));
    } else s.hidden = true;
  }

  async refreshLists() {
    try { await api('POST', '/api/uploader/refresh'); toast(SENT_TOAST); await this.load(); } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  // ---- The connect steps ----

  renderApps() {
    $('up-apps').replaceChildren(...CONNECT_APPS.map((a) => {
      const b = el('button', a.id === this.app ? 'on' : '', a.label);
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(a.id === this.app));
      b.addEventListener('click', () => { this.app = a.id; this.renderApps(); });
      return b;
    }));
    const app = CONNECT_APPS.find((a) => a.id === this.app);
    const ol = el('ol', 'steps');
    for (const [say, copy] of app.steps) {
      const li = el('li', '', say);
      if (copy) {
        const row = el('div', 'copy-row');
        const c = el('button', 'pill-btn ghost', 'Copy');
        c.type = 'button';
        c.addEventListener('click', async () => { try { await navigator.clipboard.writeText(copy); c.textContent = 'Copied'; setTimeout(() => { c.textContent = 'Copy'; }, 1400); } catch { c.textContent = 'Select and copy'; } });
        row.append(el('span', '', copy), c);
        li.append(row);
      }
      ol.append(li);
    }
    $('up-app-body').replaceChildren(...(app.note ? [el('p', '', app.note)] : []), ol);
  }

  // ---- Settings ----

  renderSettings() {
    if (this.settingsDirty) return;
    const a = this.accountRow;
    const s = this.settings;
    $('up-s-for').textContent = a ? `Set these once for ${a.name}.` : 'Load your lists on the Connect page first, then set these once per ad account.';
    fill($('up-s-page'), [['', 'Pick a Page'], ...(a?.pages || []).map((p) => [p.id, p.name])], s.page_id, true);
    fill($('up-s-ig'), [['', 'Use Facebook Page'], ...(a?.instagram_accounts || []).map((p) => [p.id, p.name])], s.instagram_id, true);
    fill($('up-s-pixel'), [['', 'Pick a pixel'], ...(a?.pixels || []).map((p) => [p.id, p.name])], s.pixel_id, true);
    $('up-s-benef').value = s.eu_beneficiary;
    $('up-s-payer').value = s.eu_payer;
    $('up-s-ai').value = s.ai_disclosure;
    $('up-s-click').value = String(s.attribution.click);
    $('up-s-engaged').value = String(s.attribution.engaged);
    $('up-s-viewthrough').value = String(s.attribution.view);
    $('up-s-advantage').checked = s.placements.advantage;
    for (const box of $('up-s-places').querySelectorAll('input')) box.checked = s.placements[box.dataset.place];
    $('up-s-enh').checked = s.enhancements_off;
    this.showPlaces();
  }

  showPlaces() { $('up-s-places').hidden = $('up-s-advantage').checked; }

  async saveSettings() {
    if (!this.account) { $('up-s-msg').textContent = 'Load your lists first.'; return; }
    const pick = (id) => $(id).selectedOptions[0];
    const places = Object.fromEntries([...$('up-s-places').querySelectorAll('input')].map((b) => [b.dataset.place, b.checked]));
    const settings = {
      page_id: $('up-s-page').value, page_name: $('up-s-page').value ? pick('up-s-page').textContent : '',
      instagram_id: $('up-s-ig').value, instagram_name: $('up-s-ig').value ? pick('up-s-ig').textContent : '',
      pixel_id: $('up-s-pixel').value, pixel_name: $('up-s-pixel').value ? pick('up-s-pixel').textContent : '',
      eu_beneficiary: $('up-s-benef').value, eu_payer: $('up-s-payer').value, ai_disclosure: $('up-s-ai').value,
      attribution: { click: Number($('up-s-click').value), engaged: Number($('up-s-engaged').value), view: Number($('up-s-viewthrough').value) },
      placements: { advantage: $('up-s-advantage').checked, ...places }, enhancements_off: $('up-s-enh').checked, default_countries: this.settings.default_countries,
    };
    try {
      const r = await api('PUT', '/api/uploader/settings', { ad_account_id: this.account, settings });
      this.data.settings[this.account] = r.settings;
      this.settingsDirty = false;
      $('up-s-msg').textContent = 'Saved.';
      this.refreshProblems();
    } catch (e) { $('up-s-msg').textContent = e.message; }
  }

  // ---- The form ----

  // Saved shortly after typing stops. plan is always the source; the server's copy is only for coming back later.
  savePlan() {
    if (this.sent) return;   // that plan is with the agent, and saving would start a new draft
    clearTimeout(this.planTimer);
    this.planTimer = setTimeout(() => this.flushPlan().catch(() => {}), 500);
  }

  async flushPlan() {
    clearTimeout(this.planTimer);
    this.planTimer = null;
    await api('PUT', '/api/launches/draft', { plan: this.plan });
  }

  renderForm() {
    const a = this.accountRow;
    const c = this.plan.campaign;
    const isNew = c?.mode === 'new';
    fill($('up-campaign'), [['', a?.campaigns?.length ? 'Pick an active campaign' : 'No active campaigns on your list'], ...(a?.campaigns || []).map((x) => [x.id, x.name])], c?.mode === 'existing' ? c.id : '');
    $('up-campaign').hidden = isNew;
    $('up-new-campaign').textContent = isNew ? 'Pick an active campaign' : 'New campaign';
    $('up-campaign-new').hidden = !isNew;
    if (isNew) {
      if (document.activeElement !== $('up-c-name')) $('up-c-name').value = c.name || '';
      if (document.activeElement !== $('up-c-amount')) $('up-c-amount').value = c.budget_amount ?? '';
      for (const b of $('up-c-type').children) b.classList.toggle('on', b.dataset.v === c.budget_type);
      for (const b of $('up-c-kind').children) b.classList.toggle('on', b.dataset.v === c.budget_kind);
      const cbo = c.budget_type === 'CBO';
      $('up-c-kind-wrap').hidden = !cbo;
      $('up-c-amount-wrap').hidden = !cbo;
      $('up-c-hint').textContent = cbo ? `CBO: one budget for the whole campaign, in ${a?.currency || 'your account\'s money'}. Meta splits it across your ad sets.` : 'ABO: you set a budget on each new ad set.';
    }
    if (document.activeElement !== $('up-url')) $('up-url').value = this.plan.website_url;
    $('up-schedule').value = this.localTime(this.plan.schedule);
    $('up-end').value = this.localTime(this.plan.end_time);
    $('up-end-wrap').hidden = !needsEndDate(this.plan, a);
    this.refreshProblems();
  }

  localTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  toggleNewCampaign() {
    const isNew = this.plan.campaign?.mode === 'new';
    this.plan.campaign = isNew ? null : { mode: 'new', name: '', budget_type: 'CBO', budget_kind: 'daily', budget_amount: null };
    this.plan.ad_sets = this.plan.ad_sets.map((s) => ({ ...s, mode: 'new', id: '' }));
    this.renderForm(); this.renderAds(); this.savePlan();
    if (!isNew) $('up-c-name').focus();
  }

  pickCampaign(id) {
    const row = findCampaign(this.accountRow, id);
    this.plan.campaign = row ? { mode: 'existing', id: row.id, name: row.name } : null;
    this.plan.ad_sets = this.plan.ad_sets.map((s) => ({ ...s, mode: 'new', id: '' }));
    this.renderForm(); this.renderAds(); this.savePlan();
  }

  // ---- The ads ----

  renderAds() {
    $('up-count').textContent = this.ads.length ? `${this.ads.length} of ${LAUNCH_LIMITS.adsPerBatch}` : '';
    const known = new Set(this.plan.ad_sets.map((s) => s.key));
    const loose = this.ads.filter((a) => !known.has(a.ad_set_key));
    const parts = this.plan.ad_sets.map((s) => this.group(s));
    if (loose.length) parts.push(this.ungrouped(loose));
    else if (!parts.length) parts.push(el('p', 'edit-hint', 'Add your ads, click Create Ad Set, then drag them in.'));
    $('up-groups').replaceChildren(...parts);
    $('up-add-set').disabled = this.plan.ad_sets.length >= LAUNCH_LIMITS.adSets;
    this.refreshProblems();
  }

  // Uploads wait here until they're dragged into an ad set.
  ungrouped(ads) {
    const box = el('div', 'up-group up-loose');
    const head = el('div', 'edit-head');
    head.append(el('strong', '', 'Ungrouped'));
    const list = el('div', 'up-rows');
    list.append(...ads.map((a) => this.row(a)));
    box.append(head, list);
    this.dropTarget(box, UNGROUPED);
    return box;
  }

  dropTarget(box, key) {
    const list = box.querySelector('.up-rows');
    box.addEventListener('dragover', (e) => {
      const t = [...e.dataTransfer.types];
      if (!t.includes('text/x-cs-ad') && !t.includes('Files')) return;
      e.preventDefault(); box.classList.add('over');
      if (!t.includes('text/x-cs-ad')) return;
      const before = this.rowAt(list, e.clientY);
      if (this.dropLine.parentNode !== list || this.dropLine.nextElementSibling !== before) list.insertBefore(this.dropLine, before);
    });
    box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) { box.classList.remove('over'); this.dropLine.remove(); } });
    box.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation(); box.classList.remove('over'); this.dropLine.remove();
      const ids = e.dataTransfer.getData('text/x-cs-ad');
      if (ids) this.placeAds(ids.split(','), key, this.rowAt(list, e.clientY)?.dataset.id); else this.upload([...e.dataTransfer.files], key);
    });
  }

  // The row a drop lands above: the first one, leaving out the ads being dragged, whose middle is below the cursor.
  rowAt(list, y) {
    return [...list.querySelectorAll('.up-row:not(.dragging)')].find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; }) || null;
  }

  // Dropped ads keep the order they had between them. Below the last row, they go last in that group.
  placeAds(ids, key, beforeId) {
    const moving = this.ads.filter((a) => ids.includes(a.id));
    const rest = this.ads.filter((a) => !ids.includes(a.id));
    for (const a of moving) a.ad_set_key = key;
    let at = rest.findIndex((a) => a.id === beforeId);
    if (at < 0) at = rest.findLastIndex((a) => a.ad_set_key === key) + 1 || rest.length;
    rest.splice(at, 0, ...moving);
    this.ads = rest;
    this.selected.clear();
    this.renderAds();
    this.saveOrder();
  }

  // One at a time and in order, so a quick second drag can't land before the first.
  saveOrder() {
    const ads = this.ads.map(({ id, ad_set_key }) => ({ id, ad_set_key }));
    this.orderSaved = (this.orderSaved || Promise.resolve()).then(() => api('POST', '/api/launches/draft/order', { ads })).catch((e) => toast(e.message, null, null, { error: true }));
  }

  group(s) {
    const box = el('div', 'up-group');
    box.dataset.key = s.key;
    const head = el('div', 'up-group-head');
    const live = findCampaign(this.accountRow, this.plan.campaign?.id)?.ad_sets || [];
    const pick = el('select', 'field pick');
    pick.setAttribute('aria-label', 'Ad set');
    fill(pick, [['', 'Create new ad set'], ...live.map((x) => [x.id, x.name])], s.mode === 'existing' ? s.id : '');
    pick.addEventListener('change', () => {
      const row = live.find((x) => x.id === pick.value);
      Object.assign(s, row ? { mode: 'existing', id: row.id, name: row.name } : { mode: 'new', id: '', name: s.mode === 'existing' ? '' : s.name });
      this.renderForm(); this.renderAds(); this.savePlan();
    });
    head.append(pick);
    if (s.mode === 'new') {
      const name = el('input', 'field pick');
      Object.assign(name, { value: s.name, placeholder: 'Ad set name', maxLength: LAUNCH_LIMITS.nameChars });
      name.setAttribute('aria-label', 'Ad set name');
      name.addEventListener('input', () => { s.name = name.value; this.savePlan(); });
      head.append(name);
      if (campaignType(this.plan, this.accountRow) === 'ABO') {
        const kind = el('select', 'field pick');
        kind.setAttribute('aria-label', 'Ad set budget type');
        fill(kind, [['daily', 'Daily'], ['lifetime', 'Lifetime']], s.budget_kind);
        kind.addEventListener('change', () => { s.budget_kind = kind.value; this.renderForm(); this.savePlan(); });
        const money = el('input', 'field pick');
        Object.assign(money, { type: 'number', min: 1, step: '0.01', placeholder: 'Budget', value: s.budget_amount ?? '' });
        money.setAttribute('aria-label', 'Ad set budget');
        money.addEventListener('input', () => { s.budget_amount = money.value === '' ? null : Number(money.value); this.savePlan(); });
        head.append(kind, money);
      }
    }
    if (s.mode === 'new') {
      const gear = el('button', 'pill-btn ghost', 'Settings');
      gear.type = 'button';
      gear.setAttribute('aria-label', `Settings for ${s.name || 'this ad set'}`);
      gear.addEventListener('click', () => this.openSet(s));
      head.append(gear);
    }
    const ads = this.ads.filter((a) => a.ad_set_key === s.key);
    const x = el('button', 'pill-btn ghost danger', 'Remove');
    x.type = 'button';
    x.title = 'Remove this ad set. Its ads go back to Ungrouped';
    x.addEventListener('click', () => {
      this.plan.ad_sets = this.plan.ad_sets.filter((g) => g !== s);
      for (const a of ads) this.moveAd(a.id, UNGROUPED);
      this.renderForm(); this.renderAds(); this.savePlan();
    });
    head.append(x);
    const list = el('div', 'up-rows');
    list.append(...ads.map((a) => this.row(a)));
    if (!ads.length) list.append(el('p', 'edit-hint', 'Drag ads here, or drop files here.'));
    box.append(head);
    if (s.mode === 'new') box.append(el('p', 'up-set-sum', this.setSummary(s)));
    box.append(list);
    this.dropTarget(box, s.key);
    return box;
  }

  // What this ad set launches with, on one line.
  setSummary(s) {
    const source = copiesAudience(this.plan, s, this.accountRow);
    const au = setAudience(this.plan, s, this.settings);
    const custom = au.custom_audiences?.length || 0;
    const parts = source ? [`Copies the audience of ${source.name}`] : [au.countries.join(', ') || 'No country yet', `${au.age_min} - ${ageText(au.age_max)}`, GENDER_TEXT[au.gender]];
    if (!source && custom) parts.push(custom === 1 ? '1 custom audience' : `${custom} custom audiences`);
    parts.push(CONVERSION_EVENTS.find(([id]) => id === s.event)?.[1] || s.event);
    if (s.attribution_model !== 'standard') parts.push(`${ATTRIBUTION_MODELS.find(([id]) => id === s.attribution_model)?.[1]} attribution`);
    return parts.join(' · ');
  }

  row(a) {
    const row = el('div', 'up-row');
    row.draggable = true;
    row.dataset.id = a.id;
    row.classList.toggle('selected', this.selected.has(a.id));
    // Dragging a selected ad takes every selected ad with it; dragging any other ad takes just that one.
    row.addEventListener('dragstart', (e) => {
      if (!this.selected.has(a.id)) { this.selected = new Set([a.id]); this.paintSelection(); }
      e.dataTransfer.setData('text/x-cs-ad', [...this.selected].join(','));
      e.dataTransfer.effectAllowed = 'move';
      for (const r of $('up-groups').querySelectorAll('.up-row.selected')) r.classList.add('dragging');
    });
    row.addEventListener('dragend', () => { this.dropLine.remove(); for (const r of $('up-groups').querySelectorAll('.up-row.dragging')) r.classList.remove('dragging'); });
    const open = el('button', 'up-row-main');
    open.type = 'button';
    // One click highlights, two open it. Shift takes the range from the last click, Ctrl or Cmd adds one ad at a time.
    open.addEventListener('mousedown', (e) => { if (e.shiftKey) e.preventDefault(); });
    open.addEventListener('click', (e) => this.selectAd(a, e));
    open.addEventListener('dblclick', () => this.openAd(a));
    const thumb = el('span', 'up-thumb');
    if (a.thumb_url) thumb.append(Object.assign(document.createElement('img'), { src: a.thumb_url, alt: '', loading: 'lazy' }));
    else thumb.textContent = a.kind === 'video' ? 'Video' : 'Image';
    const info = el('span', 'up-info');
    info.append(keep(el('span', 'name', a.name)), el('span', 'sub', `${mb(a.bytes)} · ${MEDIA_FORMAT[a.mime] || a.kind}`));
    const ready = adReady(a);
    const status = el('span', `up-status${ready ? '' : ' todo'}`, a.expired ? 'File deleted' : ready ? 'Ready' : 'Needs text');
    const marks = el('span', 'up-marks');
    for (const [k, on] of Object.entries(adMarks(a))) {
      const m = el('span', `up-mark${on ? ' on' : ''}`);
      if (on) m.append(el('span', 'up-mark-check', '✓'));
      m.append(el('span', '', MARK_WORD[k]));
      m.title = `${MARK_NAME[k]}: ${on ? 'filled in' : 'empty'}`;
      m.setAttribute('aria-label', m.title);
      marks.append(m);
    }
    open.append(thumb, info, status, marks);
    const edit = el('button', 'pill-btn ghost', 'Edit');
    edit.type = 'button';
    edit.setAttribute('aria-label', `Edit ${a.name}`);
    edit.addEventListener('click', () => this.openAd(a));
    const del = el('button', 'up-del');
    del.type = 'button'; del.title = 'Delete'; del.setAttribute('aria-label', `Delete ${a.name}`); del.innerHTML = icon('trash', 16);
    del.addEventListener('click', () => this.removeAd(a));
    row.append(open, edit, del);
    return row;
  }

  selectAd(a, e) {
    const order = this.ads.map((x) => x.id);
    if (e.shiftKey && this.anchor && order.includes(this.anchor)) {
      const [from, to] = [order.indexOf(this.anchor), order.indexOf(a.id)].sort((x, y) => x - y);
      this.selected = new Set(order.slice(from, to + 1));
    } else if (e.ctrlKey || e.metaKey) {
      if (!this.selected.delete(a.id)) this.selected.add(a.id);
      this.anchor = a.id;
    } else {
      this.selected = new Set([a.id]);
      this.anchor = a.id;
    }
    this.paintSelection();
  }

  // In place, not a redraw: a redraw between the two clicks of a double click would lose the second one.
  paintSelection() {
    for (const r of $('up-groups').querySelectorAll('.up-row')) r.classList.toggle('selected', this.selected.has(r.dataset.id));
  }

  addSet() {
    const used = new Set(this.plan.ad_sets.map((s) => s.key));
    let n = this.plan.ad_sets.length + 1;
    while (used.has(`a${n}`)) n += 1;
    const last = this.plan.ad_sets.findLast((s) => s.mode === 'new');   // a new ad set starts with the last one's settings
    this.plan.ad_sets.push({ key: `a${n}`, mode: 'new', id: '', name: `Ad set ${n}`, budget_kind: 'daily', budget_amount: null, audience: last?.audience ? structuredClone(last.audience) : null, event: last?.event || DEFAULT_EVENT, attribution_model: last?.attribution_model || 'standard' });
    this.renderForm(); this.renderAds(); this.savePlan();
  }

  // ---- One ad set's settings ----

  openSet(s) {
    this.set = s;
    $('up-a-for').textContent = `Configuring ${s.name || 'your new ad set'}`;
    $('up-a-default-msg').textContent = '';
    $('up-a-country').value = '';
    $('up-a-more').open = s.event !== DEFAULT_EVENT || s.attribution_model !== 'standard' || Boolean(s.audience?.custom_audiences?.length);
    this.renderSet();
    $('up-a-modal').hidden = false;
  }

  closeSet() {
    $('up-a-modal').hidden = true;
    this.set = null;
    this.renderAds();
    this.savePlan();
  }

  // The first change to an audience gives this ad set its own, starting from what the panel shows.
  ownAudience() {
    this.set.audience ||= structuredClone(setAudience(this.plan, this.set, this.settings));
    return this.set.audience;
  }

  renderSet() {
    const s = this.set;
    const source = audienceSource(this.plan, this.accountRow);
    const copying = Boolean(copiesAudience(this.plan, s, this.accountRow));
    $('up-a-copy-wrap').hidden = !source;
    $('up-a-copy').checked = copying;
    if (source) $('up-a-copy-text').textContent = `Copy the audience of ${source.name}, the newest ad set in this campaign`;
    $('up-a-audience').hidden = copying;
    $('up-a-custom-card').hidden = copying;
    const au = setAudience(this.plan, s, this.settings);
    this.renderCountries(au);
    this.renderAges(au);
    this.renderGender(au);
    this.renderCustom();
    $('up-a-event').value = s.event;
    $('up-a-model').value = s.attribution_model;
    this.renderModelHint();
  }

  chip(text, onRemove) {
    const c = el('span', 'up-chip', text);
    const x = el('button');
    x.type = 'button';
    x.setAttribute('aria-label', `Remove ${text}`);
    x.innerHTML = icon('close', 12);
    x.addEventListener('click', onRemove);
    c.append(x);
    return c;
  }

  renderCountries(au) {
    $('up-a-chips').replaceChildren(...au.countries.map((code) => this.chip(countryName(code), () => {
      const a = this.ownAudience();
      a.countries = a.countries.filter((c) => c !== code);
      this.renderCountries(a); this.savePlan();
    })));
  }

  // Names that start with what was typed come first, and two letters can also be a country's code.
  countryMatches() {
    const q = $('up-a-country').value.trim().toLowerCase();
    if (!q) return [];
    const taken = setAudience(this.plan, this.set, this.settings).countries;
    const rank = (c) => (c.code.toLowerCase() === q ? 0 : c.name.toLowerCase().startsWith(q) ? 1 : 2);
    return COUNTRIES.filter((c) => !taken.includes(c.code) && (c.code.toLowerCase() === q || c.name.toLowerCase().includes(q))).sort((a, b) => rank(a) - rank(b)).slice(0, 6);
  }

  showMatches() {
    const list = this.countryMatches();
    const box = $('up-a-matches');
    box.hidden = !list.length;
    box.replaceChildren(...list.map((c) => {
      const b = keep(el('button', '', c.name));
      b.type = 'button';
      b.addEventListener('mousedown', (e) => e.preventDefault());   // keeps the search box focused
      b.addEventListener('click', () => this.addCountry(c.code));
      return b;
    }));
  }

  addCountry(code) {
    const a = this.ownAudience();
    if (a.countries.length >= LAUNCH_LIMITS.countries) { toast(`An ad set takes at most ${LAUNCH_LIMITS.countries} countries`); return; }
    a.countries = [...a.countries, code];
    $('up-a-country').value = '';
    this.showMatches();
    this.renderCountries(a); this.savePlan();
  }

  async saveDefaultCountries() {
    const msg = $('up-a-default-msg');
    if (!this.account) { msg.textContent = 'Load your lists first.'; return; }
    const default_countries = setAudience(this.plan, this.set, this.settings).countries;
    try {
      const r = await api('PUT', '/api/uploader/settings', { ad_account_id: this.account, settings: { ...this.settings, default_countries } });
      this.data.settings[this.account] = r.settings;
      msg.textContent = 'Saved for new ad sets.';
    } catch (e) { msg.textContent = e.message; }
  }

  renderAges(au) {
    const span = AGE.max - AGE.min;
    const [lo, hi] = [au.age_min, au.age_max].map((n) => Math.min(AGE.max, Math.max(AGE.min, n)));
    $('up-a-age-min').value = lo;
    $('up-a-age-max').value = hi;
    $('up-a-ages').textContent = `${au.age_min} - ${ageText(au.age_max)}`;
    const fill = $('up-a-age-fill');
    fill.style.left = `${((lo - AGE.min) / span) * 100}%`;
    fill.style.right = `${((AGE.max - hi) / span) * 100}%`;
  }

  renderGender(au) {
    for (const b of $('up-a-gender').children) {
      const on = au.gender === 'all' || au.gender === b.dataset.g;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  renderCustom() {
    const chosen = setAudience(this.plan, this.set, this.settings).custom_audiences || [];
    $('up-a-custom-chips').replaceChildren(...chosen.map((x) => this.chip(x.name, () => {
      const a = this.ownAudience();
      a.custom_audiences = a.custom_audiences.filter((y) => y.id !== x.id);
      this.renderCustom(); this.savePlan();
    })));
    const list = this.accountRow?.custom_audiences || [];
    const open = list.filter((x) => !chosen.some((y) => y.id === x.id));
    fill($('up-a-custom'), [['', chosen.length ? 'Add another custom audience' : 'No custom audiences selected'], ...open.map((x) => [x.id, x.name])], '');
    $('up-a-custom').hidden = !list.length;
    $('up-a-custom-hint').hidden = list.length > 0;
  }

  renderModelHint() {
    $('up-a-model-hint').textContent = this.set.attribution_model === 'standard' ? 'Uses the attribution window in Settings.' : 'Meta counts only the sales it thinks your ad caused, and no attribution window is sent.';
  }

  async moveAd(id, key) {
    const a = this.ads.find((x) => x.id === id);
    if (!a || a.ad_set_key === key) return;
    a.ad_set_key = key;
    this.renderAds();
    try { await api('POST', `/api/launch-ads/${id}`, { ad_set_key: key }); } catch (e) { toast(e.message, null, null, { error: true }); }
  }

  async removeAd(a) {
    try { await api('POST', `/api/launch-ads/${a.id}/remove`); } catch (e) { toast(e.message, null, null, { error: true }); return; }
    this.ads = this.ads.filter((x) => x !== a);
    this.selected.delete(a.id);
    this.renderAds();
  }

  // ---- One ad's copy ----

  openAd(a) {
    this.editing = a;
    $('up-ad-title').textContent = a.name;
    $('up-ad-name').value = a.name;
    $('up-ad-primary').value = a.primary_text;
    $('up-ad-headline').value = a.headline;
    $('up-ad-description').value = a.description;
    $('up-ad-cta').value = a.cta;
    fill($('up-ad-set'), [[UNGROUPED, 'Ungrouped'], ...this.plan.ad_sets.map((s) => [s.key, s.name || 'New ad set'])], a.ad_set_key);
    const others = this.ads.filter((x) => x !== a);
    fill($('up-copy-from'), others.length ? others.map((x) => [x.id, x.name]) : [['', 'No other ads yet']], others[0]?.id);
    $('up-copy-from-go').disabled = $('up-copy-to-go').disabled = !others.length;
    $('up-ad-msg').textContent = ''; $('up-ad-saved').textContent = '';
    $('up-ad-modal').hidden = false;
    $('up-ad-primary').focus();
  }

  saveAd() {
    const a = this.editing;
    if (!a) return;
    Object.assign(a, { primary_text: $('up-ad-primary').value, headline: $('up-ad-headline').value, description: $('up-ad-description').value, cta: $('up-ad-cta').value, ad_set_key: $('up-ad-set').value });
    const name = $('up-ad-name').value.trim();
    if (name) a.name = name;
    $('up-ad-title').textContent = a.name;
    clearTimeout(this.adTimer);
    this.adTimer = setTimeout(() => this.flushAd(a), 450);
  }

  async flushAd(a) {
    clearTimeout(this.adTimer);
    this.adTimer = null;
    try {
      await api('POST', `/api/launch-ads/${a.id}`, { name: a.name, primary_text: a.primary_text, headline: a.headline, description: a.description, cta: a.cta, ad_set_key: a.ad_set_key });
      $('up-ad-saved').textContent = 'Saved'; $('up-ad-msg').textContent = '';
    } catch (e) { $('up-ad-msg').textContent = e.message; }
  }

  async closeAd() {
    if (this.adTimer && this.editing) await this.flushAd(this.editing);
    $('up-ad-modal').hidden = true;
    this.editing = null;
    this.renderAds();
  }

  async copyFrom() {
    const a = this.editing; const from = $('up-copy-from').value;
    if (!a || !from) return;
    if (this.adTimer) await this.flushAd(a);
    const fields = COPY_FIELDS.map(([k]) => k);
    try {
      const r = await api('POST', '/api/launches/draft/copy', { from, to: a.id, fields });
      if (r.ads[0]) { Object.assign(a, r.ads[0]); this.openAd(a); }
      $('up-ad-saved').textContent = 'Filled from that ad';
    } catch (e) { $('up-ad-msg').textContent = e.message; }
  }

  async copyTo() {
    const a = this.editing;
    if (!a) return;
    if (this.adTimer) await this.flushAd(a);
    const fields = [...$('up-copy').querySelectorAll('input[data-copy]:checked')].map((b) => b.dataset.copy);
    if (!fields.length) { $('up-ad-msg').textContent = 'Pick what to copy.'; return; }
    // It overwrites those parts on every other ad, blank ones included, and there is no undo, so it asks first (F132).
    const n = this.ads.length - 1;
    if (n < 1) { $('up-ad-msg').textContent = 'You have no other ads yet.'; return; }
    const labels = COPY_FIELDS.filter(([k]) => fields.includes(k)).map(([, l]) => l);
    const names = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}` : labels[0];
    if (!confirm(`Replace the ${names} on your other ${n} ${n === 1 ? 'ad' : 'ads'} with the ones from this ad?`)) return;
    try {
      const r = await api('POST', '/api/launches/draft/copy', { from: a.id, to: 'all', fields });
      for (const row of r.ads) { const x = this.ads.find((y) => y.id === row.id); if (x) Object.assign(x, row); }
      $('up-ad-saved').textContent = `Copied to ${r.updated} ${r.updated === 1 ? 'ad' : 'ads'}`;
    } catch (e) { $('up-ad-msg').textContent = e.message; }
  }

  // ---- Uploads: streamed to the Worker with progress, up to 4 at once ----

  async upload(files, key = UNGROUPED) {
    if (!files.length) return;
    const box = $('up-uploads');
    const jobs = files.map((f) => {
      const row = el('div', 'upload-row');
      const name = keep(el('span', '', f.name));
      const prog = el('span', 'progress-line'); const bar = el('i'); prog.append(bar);
      row.append(name, prog);
      box.append(row);
      return { f, row, bar, name };
    });
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const { f, row, bar, name } = jobs[next++];
        try {
          const type = f.type || (f.name.toLowerCase().endsWith('.mov') ? 'video/quicktime' : '');
          if (!MEDIA_TYPES[type]) throw new Error('Use PNG, JPG, GIF, MP4 or MOV');
          if (f.size > LAUNCH_LIMITS.uploadBytes) throw new Error(`Over ${LAUNCH_LIMITS.uploadCapText}`);
          const { ad } = await this.send(f, type, key, (p) => { bar.style.width = `${Math.round(p * 100)}%`; });
          if (ad.kind === 'video') {
            const poster = await videoPoster(f);
            if (poster) { try { Object.assign(ad, (await api('POST', `/api/launch-ads/${ad.id}/poster`, poster, { contentType: 'image/jpeg' })).ad); } catch {} }
          }
          this.ads.push(ad);
          row.remove();
          this.renderAds();
        } catch (e) { name.textContent = `${f.name}: ${e.message}`; row.classList.add('failed'); const dismiss = el('button', 'link-btn', 'Dismiss'); dismiss.type = 'button'; dismiss.addEventListener('click', () => row.remove()); row.append(dismiss); }
      }
    };
    await this.flushPlan().catch(() => {});
    await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  }

  async send(file, type, key, onProgress) {
    if (file.size > LIMITS.singleUploadBytes) return this.sendParts(file, type, key, onProgress);
    const headers = { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) };
    if (key) headers['X-Ad-Set'] = key;
    return this.xhr('POST', '/api/launches/draft/ads', file, headers, onProgress);
  }

  // Over 95 MB: Cloudflare stops one request at 100 MB, so the file goes up in 50 MB parts that R2 joins, up to 4 at
  // once, the same way the Video Editing bin does it (web/edit.js sendParts).
  async sendParts(file, type, key, onProgress) {
    const start = await api('POST', '/api/launches/draft/uploads', { name: file.name, type, size: file.size, ad_set: key || '' });
    const parts = new Array(start.parts);
    const sent = new Array(start.parts).fill(0);
    let next = 1;
    const worker = async () => {
      while (next <= start.parts) {
        const n = next++;
        const from = (n - 1) * start.part_bytes;
        const piece = file.slice(from, Math.min(from + start.part_bytes, file.size));
        for (let attempt = 1; ; attempt += 1) {
          try {
            const r = await this.xhr('PUT', `/api/launches/draft/uploads/${n}`, piece, { 'X-Upload-Token': start.token }, (p) => {
              sent[n - 1] = p * piece.size;
              onProgress(sent.reduce((s, b) => s + b, 0) / file.size);
            });
            parts[n - 1] = { part: r.part, etag: r.etag };
            break;
          } catch (e) { if (attempt >= 3) throw e; }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, start.parts) }, worker));
    return api('POST', '/api/launches/draft/uploads/complete', { token: start.token, parts });
  }

  async xhr(method, url, payload, headers, onProgress) {
    guardGuest();
    const token = await getToken();
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open(method, url);
      x.setRequestHeader('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
      x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = () => {
        let data = {}; try { data = JSON.parse(x.responseText); } catch {}
        if (x.status >= 200 && x.status < 300) resolve(data); else reject(new Error(data.message || 'The upload did not work. Try again'));
      };
      x.onerror = () => reject(new Error('The upload stopped. Check your connection and try again'));
      x.send(payload);
    });
  }

  // ---- Launch ----

  // A problem that is fixed on the Settings page gets an Open Settings button (F128). `fromServer` is the Worker's own
  // refusal, which the page can't recompute, so it is left alone when the form redraws.
  showProblems(list, fromServer = false) {
    const ul = $('up-problems');
    this.serverProblems = fromServer;
    ul.hidden = !list.length;
    ul.replaceChildren(...list.map((p) => {
      const li = el('li', '', p);
      if (SETTINGS_LINE.test(p)) {
        const b = el('button', 'link-btn', 'Open Settings');
        b.type = 'button';
        b.addEventListener('click', () => { this.setView('settings'); $('up-page-settings').scrollIntoView?.({ block: 'start' }); });
        li.append(' ', b);
      }
      return li;
    }));
  }

  problems() { return launchProblems({ plan: cleanPlan(this.plan), ads: this.ads, settings: this.settings, account: this.accountRow }); }

  // While the list is showing, it follows the form, so a fixed item drops off without another click on the button.
  refreshProblems() { if (!$('up-problems').hidden && !this.serverProblems) this.showProblems(this.problems()); }

  async launch() {
    const btn = $('up-launch');
    const problems = this.problems();
    this.showProblems(problems);
    if (problems.length) return;
    btn.disabled = true;
    try {
      await this.orderSaved;
      await this.flushPlan();
      const { request } = await api('POST', '/api/launches/draft/launch');
      toast(SENT_TOAST);
      this.sent = request.id;
      await this.load();
    } catch (e) {
      this.showProblems(e.code === 'not_ready' ? [e.message] : [], true);
      toast(e.message, null, null, { error: true });
    } finally { btn.disabled = Boolean(this.sent); }
  }

  // A finished batch shows only if it was still with the agent while this page was open, so a reload clears it. Open
  // batches, and batches with a failed ad (they need Retry), always show.
  renderLaunches() {
    const all = this.data?.launches || [];
    this.watched ||= new Set();
    for (const l of all) if (l.status === 'open' || l.id === this.sent) this.watched.add(l.id);
    const list = all.filter((l) => l.status === 'open' || l.ads.some((a) => a.state === 'failed') || this.watched.has(l.id));
    const sig = JSON.stringify(list.map((l) => [l.id, l.status, l.attempt, l.summary, l.ads.map((a) => [a.state, a.fail_reason])]));
    if (sig === this.sig) { this.stampWaiting(); return; }
    this.sig = sig;
    $('up-launches').replaceChildren(...list.map((l) => this.launchCard(l)));
    this.stampWaiting();
  }

  stampWaiting() {
    for (const n of $('up-launches').querySelectorAll('[data-waiting]')) {
      n.textContent = Date.now() - Date.parse(n.dataset.waiting) > 3 * 60000
        ? STILL_LEAD
        : TELL_LEAD;
    }
  }

  launchCard(l) {
    const card = el('section', 'up-launch-card');
    // Every batch ends as drafts in Meta, so a draft counts as done. A launched ad is one from an older batch.
    const drafts = l.ads.filter((a) => a.state === 'staged').length;
    const live = l.ads.filter((a) => a.state === 'launched').length;
    const failed = l.ads.filter((a) => a.state === 'failed').length;
    const head = el('div', 'edit-head');
    head.append(el('strong', '', l.campaign || 'Your batch'), el('span', 'muted', batchLine(l)));
    const prog = el('span', 'progress-line'); const bar = el('i');
    bar.style.width = `${l.ads.length ? Math.round((100 * (live + drafts + failed)) / l.ads.length) : 0}%`;
    prog.append(bar);
    card.append(head, prog);
    // Until the agent starts, the line says to message it, with the sentence to send in its own box with Copy.
    if (l.status === 'open' && !l.ads.some((a) => a.state !== 'waiting')) {
      const w = el('p', 'edit-hint'); w.dataset.waiting = l.launched_at || l.created_at;
      card.append(w, sayRow(l.id));
    }
    if (l.status === 'done' && drafts) {
      card.append(el('p', 'edit-hint', DRAFTS_LINE));
      // The way to the drafts: Ads Manager on this ad account (F126). Not a primary button: the card has none.
      const acct = String(l.plan?.ad_account_id || '').replace(/^act_/, '');
      if (acct) {
        const open = el('a', 'pill-btn ghost', 'Open Ads Manager');
        open.href = `https://adsmanager.facebook.com/adsmanager/manage/ads?act=${acct}`;
        open.target = '_blank'; open.rel = 'noopener';
        card.append(open);
      }
    }
    if (l.summary && l.summary !== DRAFTS_LINE) card.append(el('p', 'edit-hint', l.summary));
    if (l.status === 'dismissed' && l.dismiss_reason && l.dismiss_reason !== 'Cancelled') card.append(el('p', 'edit-hint', `Your AI agent turned this down: ${l.dismiss_reason}`));
    const rows = el('ul', 'up-results');
    for (const a of l.ads) {
      const li = el('li', `up-result state-${a.state}`);
      li.append(keep(el('span', 'name', a.name)), el('span', 'st', adStateLine(l, a)));
      if (a.fail_reason) li.append(el('span', 'why', a.fail_reason));
      rows.append(li);
    }
    card.append(rows);
    const actions = el('div', 'edit-actions');
    if (l.status === 'open') {
      const x = el('button', 'pill-btn ghost', 'Cancel');
      x.type = 'button';
      x.addEventListener('click', async () => { try { await api('POST', `/api/launch-requests/${l.id}/dismiss`, { reason: 'Cancelled' }); toast('Cancelled. You can start a new batch.'); await this.load(); } catch (e) { toast(e.message, null, null, { error: true }); } });
      actions.append(x);
    } else if (failed && !cancelled(l)) {
      const r = el('button', 'pill-btn ghost', failed === 1 ? 'Retry failed ad' : `Retry ${failed} failed ads`);
      r.type = 'button';
      r.addEventListener('click', async () => {
        r.disabled = true;
        try { await api('POST', `/api/launches/${l.id}/retry`); toast('Sent. Ads that are already in Meta stay as they are'); await this.load(); } catch (e) { toast(e.message, null, null, { error: true }); r.disabled = false; }
      });
      actions.append(r);
    }
    if (actions.children.length) card.append(actions);
    return card;
  }

  // The tutorial asks for the screen a step needs.
  onTour(what) {
    if (what === 'uploader:upload') this.setView('upload');
    if (what === 'uploader:open-ad' && this.ads[0] && !this.editing) this.openAd(this.ads[0]);
    if (what === 'uploader:close-ad' && this.editing) this.closeAd();
    if (what === 'end') {
      if (this.editing) this.closeAd();
      if (this.data && !this.data.snapshot) this.setView('connect');   // nothing else works until the lists are in
    }
  }
}
