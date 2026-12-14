// A new customer's first-run setup in four steps, Brand, Key, Connect and Create (D-165, D-178), in the look Christian approved on
// 2026-12-02 (D-169, the prototype: "This looks banging"): a big numbered step bar, one decision per screen, and color
// only from real things (the person's own brand, the engines' logos, real Create Studio ads).
// 1. Brand: paste the store link and the brand builds itself on screen (name, product photos, the store's colors), or
//    "Type my brand in instead" types it in, and "No product yet? Go on without your free ads" goes on with no brand and no free ads. The moment the brand is confirmed, the 10 free ads start on Create Studio's own
//    KIE account (POST /api/setup/ads, worker/setup-flow.js), so they are usually done by step 3.
// 2. Key: KIE. The key box sits right under the card and the key video below it; one good key goes straight on to Connect.
// 3. Connect (D-178): the person's AI assistant, one tab per app (web/assistants.js), claude.ai with a one-click link
//    that fills in Create Studio's connector; "Skip this step" goes on. The free ads keep being made meanwhile.
// 4. Create: "You're all set up." over the 10 free ads filling in live, "Open Studio" to the Image tab, and "Want video
//    ads too?": yes opens the Plan tab with the brand picked (on their own key), no opens their 10 ads.
// Where a person stands is kept on their account (`setup:<profile id>`), so leaving and coming back opens the same
// screen. Team accounts never see it, and a customer from before it who has a key saved is never sent through it
// (setupDone in web/shared/setup-spec.js). A copy without the trial account (a friend's kit) makes the 10 ads on the
// person's own key after one click on a shown price, as before.
import { api } from './api.js';
import { KEY_VIDEOS, SETUP_AD_VIDEO, videoSrc, posterSrc } from './shared/tutorial-videos.js';
import { ScanLines, scanHTML } from './scan-lines.js';
import { SETUP_ADS, ENGINE_IDS, setupStep, canMake, setupSteps, setupStepNames } from './shared/setup-spec.js';
import { rdText, isInHouse } from './shared/pricing.js';
import { FREE_TEXT_INHOUSE } from './shared/free-ad.js';
import { BRAND_LIMITS } from './shared/brand-spec.js';
import { PLAN_LIMITS } from './shared/plan-spec.js';
import { renderAssistants, aiConnection } from './assistants.js';
import { colorEditor } from './brand-colors.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// A person's own words (a brand name, a store address) are never translated by the site.
const own = (s) => `<span translate="no">${esc(s)}</span>`;
const money = (usd) => `$${Number(usd || 0).toFixed(2)}`;
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const reduce = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, reduce() ? Math.min(ms, 40) : ms));
const frame = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : fn());
const POLL_MS = 4000;

const NAMES = { kie: 'KIE' };
// The step bar's words come from setup-spec (setupStepNames): Brand, Key, Connect, Create for a keys member; Brand,
// Connect your AI, Your free ads in house (round 9 R6).
// The KIE key finishes the key step.
// A saved maker key, or an in-house account (Rendr's own AI makes for it, so it never sees the Key step; D-223).
const hasMaker = canMake;
const CHECK = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 7.4l2.6 2.6L11 4.6" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const BACK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
const OUT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M8 7h9v9"/></svg>';
const SPIN = '<span class="su-spin" aria-hidden="true"></span>';

// The Key step's engine (ENGINE_IDS: KIE, the one maker key since round 9, 2026-12-11): the card's line, its real logo,
// the four steps to a key and where its keys are made.
export const ENGINES = {
  kie: {
    line: 'The most settings, like drafts and see-through backgrounds.', logo: '/media/kie.webp', placeholder: 'Your KIE key', open: 'https://kie.ai/api-key',
    steps: [
      'Sign up at <a href="https://kie.ai" target="_blank" rel="noopener">kie.ai</a>.',
      'Go to <a href="https://kie.ai/billing" target="_blank" rel="noopener">kie.ai/billing</a> and buy credits. <b>$5</b> is enough to try everything.',
      'At <a href="https://kie.ai/api-key" target="_blank" rel="noopener">kie.ai/api-key</a>, make a new key. Pick <b>Never</b>, <b>Allow any IP</b> and <b>All Models</b>.',
      'Copy the key, paste it in the box above and click <b>Save key</b>.',
    ],
    note: 'You pay KIE as you go, at its own prices.',
  },
};

// The brand the Brand step shows, from a Brands view ({brand, files, photos}) and, after a link, what the page said.
export function brandOf(v, link = null) {
  let host = link?.host || null;
  if (!host && link?.url) { try { host = new URL(link.url).hostname; } catch { host = null; } }
  return {
    id: v.brand.id, name: v.brand.name, photos: v.photos || [], files: (v.files || []).length,
    colors: (v.brand.colors || []).filter((c) => /^#[0-9A-F]{6}$/i.test(c)).slice(0, 4),
    host: host ? host.replace(/^www\./, '') : null, about: link?.about || null,
  };
}

// The brand card's two tint colors and its text color, from the store's own colors: the darkest two, so the words
// read on them; a light palette gets dark words. Null with no colors (the card keeps the page's own look).
const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export function brandTint(colors = []) {
  if (!colors.length) return null;
  const [deep, mid = deep] = [...colors].sort((a, b) => lum(a) - lum(b));
  return { deep, mid, ink: (lum(deep) + lum(mid)) / 2 < 0.45 ? '#F3F4F8' : '#111113' };
}

// The Key step's demo line (staging only, D-167): team-facing, so kept from the translator.
export const DEMO_LINE = '<p class="su-keynote" id="setup-demo" translate="no"><strong>Staging demo: any key works.</strong> Type anything.</p>';

export class Setup {
  // getAccount/setAccount: the customer's /api/me account. getSetup/setSetup: their setup row (worker/setup-flow.js),
  // or null. getFree and onFreeStarted are kept for app.js; the free first ad is no longer offered from setup (D-169).
  constructor(root, { getAccount, setAccount, getSetup = () => null, setSetup = () => {}, onFinish, onClose, getFree = () => null, onFreeStarted = null }) {
    Object.assign(this, { root, getAccount, setAccount, getSetup, setSetup, onFinish, onClose, getFree, onFreeStarted });
    this.step = 'brand';
    this.phase = 'link'; // Brand: link, reading, found or type
    this.brand = null;   // {id, name, photos, colors, host, about}
    this.ads = null;     // GET /api/setup/ads, or null before it is read
    this.quote = null;   // the priced Create step, on a copy without the trial account
    this.shown = 'kie';
    this.msg = { text: '', err: false };
    this.run = 0;        // bumps on every move, so an old animation stops
  }

  steps() { return setupSteps(this.getAccount()); }

  stepNames() { return setupStepNames(this.getAccount()); }

  inHouse() { return isInHouse(this.getAccount()); }

  // The step is kept on the account at once, so leaving and coming back opens the same screen.
  save(step, extra = {}) {
    this.setSetup({ ...(this.getSetup() || {}), step, ...extra });
    api('PUT', '/api/setup', { step, ...extra }).then((r) => { if (r?.setup) this.setSetup(r.setup); }).catch(() => {});
  }

  // `at` opens a named step instead of the stored one: Home's free ads card (round 9 R6, c) reopens a finished setup on Brand.
  open({ at: want = null } = {}) {
    const a = this.getAccount();
    const state = this.getSetup();
    const at = want && this.steps().includes(want) ? want : setupStep(state, a);
    this.step = at === 'video' || at === 'done' ? 'create' : at;
    if (!state) this.save('brand'); // the row starts the first time setup opens
    this.phase = this.brand && state?.brand_id === this.brand.id ? 'found' : 'link';
    if (state?.brand_id && this.brand?.id !== state.brand_id) this.loadBrand(state.brand_id);
    this.shown = 'kie';
    this.msg = { text: '', err: false };
    this.root.hidden = false;
    document.body.style.overflow = 'hidden';
    this.shell();
    this.render();
    this.loadAds();
  }

  close() { this.stopPoll(); this.root.hidden = true; document.body.style.overflow = ''; this.onClose?.(); }

  get isOpen() { return !this.root.hidden; }

  q(s) { return this.root.querySelector(s); }

  // ---- The frame: the mark, the step bar, the brand chip and one page ----

  shell() {
    this.root.innerHTML = `
      <div class="su-app">
        <div class="su-loop tl" aria-hidden="true"><div class="su-tint"></div><img src="/media/squircle.webp" alt=""></div>
        <div class="su-loop br" aria-hidden="true"><div class="su-tint"></div><img src="/media/squircle.webp" alt=""></div>
        <header class="su-top">
          <span class="logo su-logo"><svg class="mark" width="24" height="24" aria-hidden="true"><use href="#mark"/></svg><span class="word wide">Rendr</span></span>
          <ol class="su-steps" id="su-steps" aria-label="Setup steps">
            <span class="su-pill" aria-hidden="true"></span>
            ${this.steps().map((s, i) => `<li class="su-step" data-step="${s}"><span class="su-n">${i + 1}${CHECK}</span><span class="su-t">${this.stepNames()[s]}</span></li>`).join('')}
          </ol>
          <span class="su-chip" id="su-chip" aria-hidden="true"></span>
        </header>
        <main class="su-page"><section class="su-screen" id="su-screen"></section></main>
        <div class="su-toast" id="su-toast" role="status"><span class="su-tc">${CHECK}</span><span id="su-toast-t"></span></div>
      </div>`;
  }

  bar(animate = false) {
    const steps = this.steps();
    const at = steps.indexOf(this.step);
    const done = Object.fromEntries(steps.map((s, i) => [s, s !== 'create' && (i < at || (s === 'key' && i === at && hasMaker(this.getAccount()) && !this.replacing))]));
    for (const li of this.root.querySelectorAll('.su-step')) {
      const on = li.dataset.step === this.step;
      li.classList.toggle('on', on);
      li.classList.toggle('done', done[li.dataset.step]);
      if (on) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    }
    frame(() => this.placePill(this.q('#su-steps'), this.q('.su-pill'), this.q('.su-step.on'), animate));
    this.chip();
  }

  // The chrome pill stretches across to the new item, then settles (liquid.js's tab pill).
  placePill(bar, pill, item, animate) {
    if (!bar || !pill || !item?.getBoundingClientRect) return;
    const br = bar.getBoundingClientRect(); const r = item.getBoundingClientRect();
    const to = { left: r.left - br.left, width: r.width };
    const from = { left: parseFloat(pill.style.left) || to.left, width: parseFloat(pill.style.width) || 0 };
    pill.style.left = `${to.left}px`; pill.style.width = `${to.width}px`;
    if (!animate || reduce() || !from.width || !pill.animate) return;
    const l = Math.min(from.left, to.left); const w = Math.max(from.left + from.width, to.left + to.width) - l;
    pill.animate([{ left: `${from.left}px`, width: `${from.width}px` }, { left: `${l}px`, width: `${w}px`, offset: 0.35 }, { left: `${to.left}px`, width: `${to.width}px` }], { duration: 720, easing: getComputedStyle(document.documentElement).getPropertyValue('--ease').trim() || 'ease-out' });
  }

  completeStep(name) {
    const li = this.q(`.su-step[data-step="${name}"]`);
    if (!li) return;
    li.classList.add('done', 'pop');
    setTimeout(() => li.classList.remove('pop'), 700);
  }

  chip() {
    const el = this.q('#su-chip');
    if (!el) return;
    const b = this.brand;
    el.classList.toggle('on', Boolean(b && this.step !== 'brand'));
    // The brand's own colors tint what is made for it (the card, the 10 tiles before they start).
    const app = this.q('.su-app');
    const tint = brandTint(b?.colors || []);
    app?.classList.toggle('has-brand', Boolean(tint));
    if (tint) { app.style.setProperty('--su-b1', tint.deep); app.style.setProperty('--su-b2', tint.mid); app.style.setProperty('--su-ink', tint.ink); }
    el.innerHTML = b ? `${b.photos[0] ? `<img src="${esc(b.photos[0].preview_url)}" alt="">` : ''}${own(b.name)}${b.colors.length ? `<span class="su-dots">${b.colors.map((c) => `<i style="background:${c}"></i>`).join('')}</span>` : ''}` : '';
  }

  toast(text) {
    const t = this.q('#su-toast');
    if (!t) return;
    this.q('#su-toast-t').textContent = text;
    t.classList.add('on');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('on'), 2400);
  }

  // A move between steps: the new screen springs in from the side it comes from.
  go(step, dir = 1) {
    this.run += 1;
    this.step = step;
    this.msg = { text: '', err: false };
    this.render(dir);
  }

  render(dir = 0) {
    const screen = this.q('#su-screen');
    if (!screen) return;
    this.stopPoll();
    screen.className = 'su-screen';
    screen.dataset.step = this.step;
    delete screen.dataset.adsStatus;
    if (this.step === 'brand') this.renderBrand(screen);
    else if (this.step === 'key') this.renderKey(screen);
    else if (this.step === 'connect') this.renderConnect(screen);
    else this.renderCreate(screen);
    this.bar(dir !== 0);
    if (dir && !reduce()) screen.classList.add(dir < 0 ? 'su-in-back' : 'su-in');
    screen.scrollTop = 0;
    if (dir) this.q('#setup-title')?.focus({ preventScroll: true });
  }

  // The status line under a form, kept across a redraw.
  say(text, err = false) {
    this.msg = { text, err };
    const el = this.q('#setup-saved');
    if (el) { el.classList.toggle('err', err); el.textContent = text; }
  }

  async loadBrand(id) {
    try { this.brand = brandOf(await api('GET', `/api/brands/${id}`)); if (this.step === 'brand') this.phase = 'found'; }
    catch (e) {
      // The brand was deleted in the Brands tab: the Brand step asks again.
      if (e.status === 404) { this.brand = null; this.save('brand', { brand_id: null }); this.step = 'brand'; this.phase = 'link'; }
    }
    if (this.isOpen) this.render();
  }

  // ---- 1. Brand ----

  renderBrand(screen) {
    if (this.phase === 'type') { this.renderType(screen); return; }
    screen.innerHTML = brandHTML({ phase: this.phase, brand: this.brand, host: this.brand?.host || this.readingHost || '', msg: this.msg, inHouse: this.inHouse() });
    const saved = this.q('#setup-saved');
    if (saved) saved.textContent = this.msg.text || '';
    if (this.phase === 'reading') {
      this.lines?.attach(this.q('.su-showcase'));
      // F31: the read can hang, so the way out is always on screen. The bump of this.run makes scan() drop its late answer.
      this.q('#setup-stop')?.addEventListener('click', () => { this.run += 1; this.lines?.stop(); this.lines = null; this.phase = 'type'; this.msg = { text: '', err: false }; this.render(); });
      return;
    }
    if (this.phase === 'link') {
      this.q('#setup-link-form').addEventListener('submit', (e) => { e.preventDefault(); this.scan(this.q('#setup-link').value.trim()); });
      this.q('#setup-skip').addEventListener('click', () => { this.phase = 'type'; this.msg = { text: '', err: false }; this.render(); });
      this.q('#setup-no-product')?.addEventListener('click', () => this.skipBrand());
      return;
    }
    if (this.phase === 'found') {
      this.paintCard(true);
      this.mountColors();
      this.q('#setup-yes').addEventListener('click', () => this.confirmBrand());
      this.q('#setup-photos').addEventListener('change', (e) => this.addPhotos([...e.target.files]));
      this.q('#setup-other').addEventListener('click', () => {
        this.run += 1;
        // F33: the brand the read made is not kept when it was never confirmed (the setup row is still on Brand), so
        // the Brands page never gets a second "(2)" brand. Fire and forget, so the click stays instant.
        const old = this.brand?.id;
        const unconfirmed = (this.getSetup()?.step || 'brand') === 'brand' && !this.ads?.status;
        this.brand = null; this.phase = 'link'; this.msg = { text: '', err: false }; this.save('brand', { brand_id: null }); this.render();
        if (old && unconfirmed) api('POST', `/api/brands/${old}/delete`).catch(() => {});
      });
    }
  }

  // Shows the card's pieces at once (found), or leaves them for the build to bring in (reading).
  paintCard(all) {
    const card = this.q('#su-card');
    if (!card) return;
    const tint = brandTint(this.brand?.colors || []);
    if (tint) { card.style.setProperty('--su-b1', tint.deep); card.style.setProperty('--su-b2', tint.mid); card.style.setProperty('--su-ink', tint.ink); }
    if (!all) return;
    card.classList.add('s1', 's2');
    if (tint) card.classList.add('tinted');
    for (const el of card.querySelectorAll('.su-sec')) el.classList.add('lit');
    for (const el of card.querySelectorAll('.su-photos img, .su-sw')) el.classList.add('on');
    this.markRows();
  }

  // F26: a row ticks only when something was found. Photos and colors with nothing found read "None found" with no tick.
  markRows() {
    const b = this.brand;
    const found = { 1: true, 2: true, 3: Boolean(b?.photos?.length), 4: Boolean(b?.colors?.length) };
    for (const li of this.root.querySelectorAll('.su-checklist li')) {
      const ok = found[li.dataset.c] !== false;
      li.classList.toggle('ok', ok);
      li.classList.toggle('none', !ok);
    }
  }

  // The card's colors can be changed by hand before the free ads start (D-186): the store's colors stand in the editor
  // (web/brand-colors.js), and each change re-tints the card.
  mountColors() {
    const body = this.q('#su-card .su-cbody');
    if (!body || !this.brand) return;
    let sec = body.querySelector('[data-sec="colors"]');
    if (!sec) {
      sec = document.createElement('div');
      sec.className = 'su-sec lit'; sec.dataset.sec = 'colors';
      sec.innerHTML = '<div class="su-label">Brand colors</div>';
      body.append(sec);
    }
    sec.querySelector('.su-colors')?.remove();
    const id = this.brand.id;
    sec.append(colorEditor({
      brandId: id, colors: this.brand.colors,
      onSaved: (v) => {
        if (this.brand?.id !== id) return;
        this.brand = { ...this.brand, colors: brandOf(v).colors };
        const card = this.q('#su-card');
        const tint = brandTint(this.brand.colors);
        this.paintCard(false);
        card?.classList.toggle('tinted', Boolean(tint));
        if (!tint) for (const p of ['--su-b1', '--su-b2', '--su-ink']) card?.style.removeProperty(p);
        const v4 = this.q('.su-checklist li[data-c="4"] .su-v');
        if (v4) v4.innerHTML = checklistValues(this.brand)[4];
        this.markRows();
      },
      onError: (m) => this.say(m, true),
    }));
  }

  // POST /api/brands/from-link (worker/brands.js fillBrandFromLink): a new brand named from the page, with the page's
  // text as one file, its product photos and its colors. While it reads, the card shows each part of the reading as it
  // happens (web/scan-lines.js, D-173); then the brand builds itself.
  async scan(url) {
    if (!url) { this.q('#setup-link')?.focus(); return; }
    const id = ++this.run;
    this.readingHost = url.replace(/^[a-z]+:\/\//i, '').split('/')[0].replace(/^www\./, '');
    this.brand = null;
    this.phase = 'reading';
    this.msg = { text: '', err: false };
    this.lines?.stop();
    this.lines = new ScanLines(null);
    this.render();
    this.lines.start();
    let view;
    try { view = await api('POST', '/api/brands/from-link?progress=1', { url }, { lines: (o) => { if (id === this.run) this.lines?.stage(o.stage); } }); }
    catch (e) {
      if (id !== this.run) return;
      this.lines?.stop(); this.lines = null;
      this.phase = 'link';
      this.msg = linkRefusedMsg(e);
      this.render();
      const input = this.q('#setup-link'); if (input) input.value = url;
      return;
    }
    if (id !== this.run) {
      // F31: a read the member stopped still made its brand on the server. Delete it with the F33 call, unless it is
      // the brand on screen or the one the setup row holds (the member's own or a confirmed one).
      const late = view?.brand?.id;
      if (late && late !== this.brand?.id && late !== this.getSetup()?.brand_id) api('POST', `/api/brands/${late}/delete`).catch(() => {});
      return;
    }
    const live = () => id === this.run && this.isOpen;
    // Every line ticked and the bar full for a moment, so the end of the reading is seen before the card fills.
    this.lines?.finish();
    await wait(520); if (!live()) return;
    this.lines = null;
    this.brand = brandOf(view, view.link);
    this.save('brand', { brand_id: this.brand.id });
    // The card, now with the real brand in it, builds itself while the list ticks.
    const showcase = this.q('.su-showcase');
    if (showcase) showcase.innerHTML = cardHTML(this.brand);
    const name = this.q('#su-bname');
    if (name) name.textContent = '';
    this.paintCard(false);
    const card = this.q('#su-card');
    const vals = checklistValues(this.brand);
    for (const [n, v] of Object.entries(vals)) { const el = this.q(`.su-checklist li[data-c="${n}"] .su-v`); if (el) el.innerHTML = v; }
    const tick = (n) => this.q(`.su-checklist li[data-c="${n}"]`)?.classList.add('ok');
    const none = (n) => this.q(`.su-checklist li[data-c="${n}"]`)?.classList.add('none');
    await wait(200); if (!live()) return;
    card?.classList.add('s1');
    await wait(380); if (!live()) return;
    if (name) {
      name.innerHTML = '<span class="su-caret"></span>';
      for (const ch of this.brand.name.slice(0, 24)) { name.insertBefore(document.createTextNode(ch), name.lastChild); await wait(80); if (!live()) return; }
      name.textContent = this.brand.name;
    }
    tick(1);
    await wait(200); if (!live()) return;
    card?.classList.add('s2'); tick(2);
    await wait(300); if (!live()) return;
    this.q('[data-sec="photos"]')?.classList.add('lit');
    for (const img of this.root.querySelectorAll('.su-photos img')) { img.classList.add('on'); await wait(120); if (!live()) return; }
    if (this.brand.photos.length) tick(3); else none(3);
    await wait(300); if (!live()) return;
    this.q('[data-sec="colors"]')?.classList.add('lit');
    if (brandTint(this.brand.colors)) card?.classList.add('tinted');
    for (const sw of this.root.querySelectorAll('.su-sw')) { sw.classList.add('on'); await wait(100); if (!live()) return; }
    if (this.brand.colors.length) tick(4); else none(4);
    await wait(550); if (!live()) return;
    this.phase = 'found';
    this.render();
  }

  // "Type my brand in instead": the brand typed in (a name, one sentence, an optional photo), through the Brands routes.
  renderType(screen) {
    screen.innerHTML = typeHTML({ msg: this.msg });
    this.q('#setup-saved').textContent = this.msg.text || '';
    const input = this.q('#setup-brand-photos');
    input.addEventListener('change', () => { const n = input.files.length; this.q('#setup-brand-photos-text').textContent = n === 1 ? input.files[0].name : n ? `${n} photos` : 'Add a product photo (optional)'; });
    this.q('#setup-brand-form').addEventListener('submit', (e) => { e.preventDefault(); this.typeBrand(); });
    const back = () => { this.phase = 'link'; this.msg = { text: '', err: false }; this.render(); };
    this.q('#setup-link-instead').addEventListener('click', back);
    this.q('#setup-type-back').addEventListener('click', back);
    this.q('#setup-no-product')?.addEventListener('click', () => this.skipBrand());
  }

  // "No product yet? Go on without your free ads" (D-178, F28): setup goes on with no brand. The free ads need a product, so none are made,
  // and the last step is "You're set." instead.
  skipBrand() {
    this.run += 1;
    this.brand = null;
    this.save('key', { brand_id: null, no_brand: true });
    this.go(hasMaker(this.getAccount()) ? 'connect' : 'key');
  }

  noBrand() { return !this.brand && !this.ads?.status && this.getSetup()?.no_brand === true; }

  // F29: a photo that fails to upload stops here with its red line and the button live again; the brand the first press
  // made is reused on the retry (this.brand is kept, with the photos that did go up), never made a second time.
  async typeBrand() {
    const name = (this.q('#setup-brand-name')?.value || '').trim();
    const about = (this.q('#setup-brand-about')?.value || '').trim();
    const files = [...(this.q('#setup-brand-photos')?.files || [])];
    if (!name) { this.say('Name your brand first.', true); this.q('#setup-brand-name')?.focus(); return; }
    const bad = files.find((f) => !PHOTO_TYPES.includes(f.type));
    if (bad) { this.say(`${bad.name}: use PNG, JPG or WEBP images.`, true); return; }
    const btn = this.q('#setup-brand-form button[type=submit]'); if (btn) btn.disabled = true;
    this.say('Saving your brand…');
    try {
      const again = this.brand?.id && this.phase === 'type' && this.brand.name === name;
      if (!again) {
        const old = this.brand?.id && this.phase === 'type' ? this.brand.id : null;
        const made = await api('POST', '/api/brands', { name });
        if (about) await api('POST', `/api/brands/${made.id}/files`, { name: 'About the brand', text: about });
        this.brand = { id: made.id, name: made.name, photos: [], colors: [], files: about ? 1 : 0, host: null, about: about || null };
        this.save('brand', { brand_id: made.id });
        if (old) api('POST', `/api/brands/${old}/delete`).catch(() => {}); // the name was changed after a failed try
      }
      if (files.length && !(await this.addPhotos(files, { quiet: true, typed: true }))) { if (btn) btn.disabled = false; return; }
      this.msg = { text: '', err: false };
      this.confirmBrand();
    } catch (e) {
      if (btn) btn.disabled = false;
      this.say(e.message, true);
    }
  }

  // Returns true only when every file went up (F29). The last red line stays on screen when one did not, even if a later
  // file went up; `typed` (the type-in form) adds the next move to the line.
  async addPhotos(files, { quiet = false, typed = false } = {}) {
    if (!this.brand || !files.length) return false;
    const id = this.brand.id;
    this.sent ||= new WeakSet();
    let v = null; let fail = null;
    for (const [i, f] of files.entries()) {
      if (this.sent.has(f)) continue; // went up on an earlier try
      if (!PHOTO_TYPES.includes(f.type)) { fail = `${f.name}: use PNG, JPG or WEBP images.`; this.say(fail, true); continue; }
      if (f.size > BRAND_LIMITS.photoBytes) { fail = `${f.name}: photos can be up to 20 MB.`; this.say(fail, true); continue; }
      this.say(files.length > 1 ? `Uploading ${i + 1} of ${files.length}: ${f.name}` : `Uploading ${f.name}`);
      try { v = await api('POST', `/api/brands/${id}/photos`, f, { contentType: f.type, headers: { 'X-File-Name': encodeURIComponent(f.name) } }); this.sent.add(f); }
      catch (e) { fail = typed ? `${f.name} did not upload. Remove it or pick another photo, then click Save my brand.` : e.message; this.say(fail, true); }
    }
    if (v && this.brand?.id === id) {
      this.brand = { ...brandOf(v), host: this.brand.host, about: this.brand.about };
      if (!this.msg.err) this.msg = { text: '', err: false };
    }
    if (fail) this.say(fail, true);
    if (!quiet) this.render();
    return !fail;
  }

  // The brand is confirmed: the 10 free ads start now on Create Studio's account (they are usually done by step 3),
  // and setup moves on to the key.
  async confirmBrand() {
    const b = this.brand;
    if (!b) return;
    const id = ++this.run;
    this.save('key', { brand_id: b.id, no_brand: false });
    const free = this.ads?.available !== false;
    if (free) {
      // F32: Connect already says the ads are being made, from the first moment, not only when the answer comes back.
      if (!this.ads?.status) this.ads = { ...(this.ads || {}), available: true, status: 'writing', tiles: [], ready: 0 };
      this.startAds(b.id);
    }
    this.completeStep('brand');
    this.toast(free ? 'Brand saved. Your 10 free ads are being made.' : 'Brand saved.');
    await wait(650);
    if (id !== this.run || !this.isOpen) return;
    this.go(hasMaker(this.getAccount()) ? 'connect' : 'key');
  }

  // POST /api/setup/ads: claims the account's one free batch (a second call returns the one already started).
  async startAds(brandId) {
    try { this.ads = await api('POST', '/api/setup/ads', { brand_id: brandId }); }
    catch (e) { this.ads = { ...(this.ads || {}), available: true, status: 'failed', message: e.message, tiles: [], ready: 0 }; }
    if (!this.isOpen) return;
    if (this.step === 'create') this.paintAds();
    else if (this.step === 'connect') this.paintAdsLine();
  }

  // Connect's one line about the free ads, turned into what the answer says without redrawing the step under the member.
  paintAdsLine() {
    const line = adsLineOf(this.noBrand() ? null : this.ads);
    const p = this.q('.su-adsline');
    if (!line) { p?.remove(); return; }
    if (p) p.innerHTML = line; else this.render();
  }

  async loadAds() {
    // A failed read leaves the ads as "not started", so Make my 10 free ads is never left waiting on a read that failed (F215).
    try { this.ads = await api('GET', '/api/setup/ads'); } catch { if (this.ads) return; this.ads = { status: null }; }
    if (this.isOpen && ['create', 'connect'].includes(this.step)) this.render();
  }

  // ---- 2. Key ----

  renderKey(screen) {
    const a = this.getAccount();
    const shown = ENGINE_IDS.includes(this.shown) ? this.shown : ENGINE_IDS[0];
    screen.innerHTML = keyHTML({ account: a, shown, saved: hasMaker(a) && !this.replacing, auto: this.autoGo === true });
    const saved = this.q('#setup-saved');
    if (saved) { saved.textContent = this.msg.text || ''; saved.classList.toggle('err', this.msg.err); }
    this.q('#setup-key-back')?.addEventListener('click', () => this.go('brand', -1));
    for (const b of screen.querySelectorAll('[data-engine]')) {
      b.addEventListener('click', () => {
        if (b.dataset.engine === this.shown) return;
        this.shown = b.dataset.engine;
        this.msg = { text: '', err: false };
        this.renderKeyKeep();
      });
    }
    this.q('#setup-key-form')?.addEventListener('submit', (ev) => { ev.preventDefault(); this.saveKey(shown, this.q('#setup-key').value.trim()); });
    this.q('#setup-key-next')?.addEventListener('click', () => { this.save('connect', { engine: shown }); this.go('connect'); });
    this.q('#setup-key-replace')?.addEventListener('click', () => { this.replacing = true; this.renderKeyKeep(); this.q('#setup-key')?.focus(); });
    frame(() => this.placePill(this.q('.su-tabs'), this.q('.su-tpill'), this.q(`.su-tabs [data-engine="${shown}"]`), false));
  }

  // A redraw of the Key step that keeps the page where it is (picking an engine, a key saved or refused).
  renderKeyKeep() {
    const screen = this.q('#su-screen');
    if (!screen) return;
    const top = screen.scrollTop;
    const was = this.q('.su-tabs .su-tpill');
    const from = was ? { left: was.style.left, width: was.style.width } : null;
    this.renderKey(screen);
    screen.scrollTop = top;
    const pill = this.q('.su-tabs .su-tpill');
    if (pill && from) { pill.style.left = from.left; pill.style.width = from.width; }
    frame(() => this.placePill(this.q('.su-tabs'), this.q('.su-tpill'), this.q(`.su-tabs [data-engine="${this.shown}"]`), true));
    this.bar();
  }

  async saveKey(provider, value) {
    if (!value) { this.q('#setup-key')?.focus(); return; }
    this.q('#su-keybox')?.classList.add('checking');
    const btn = this.q('#setup-key-btn');
    if (btn) { btn.disabled = true; btn.innerHTML = `${SPIN}Checking`; }
    this.say(`Checking with ${NAMES[provider]}…`);
    try {
      const { path, body } = this.keyRequest(provider, value);
      const account = await api('PUT', path, body);
      this.setAccount(account);
      // The staging demo stores the team's KIE key whatever engine was picked, so the KIE card shows it saved.
      if (account.setup_demo) this.shown = 'kie';
      this.msg = { text: '', err: false };
    } catch (e) {
      this.msg = { text: e.message, err: true };
      this.renderKeyKeep();
      return;
    }
    // One good key is enough: on to Connect, never asking for the other one.
    this.replacing = false;
    this.autoGo = true;
    const id = ++this.run;
    this.renderKeyKeep();
    this.completeStep('key');
    this.save('connect', { engine: this.shown });
    await wait(1500);
    this.autoGo = false;
    if (id !== this.run || !this.isOpen) return;
    this.go('connect');
  }

  // Where a key is saved: the Settings route, checked with the provider. Only on the staging demo (D-167: SETUP_DEMO on
  // the staging Worker and a cs-demo- account, which /api/me marks setup_demo) does the Key step's engine key go to
  // setup's demo route, which takes any text.
  keyRequest(provider, value) {
    if (this.getAccount()?.setup_demo && ENGINE_IDS.includes(provider)) return { path: '/api/setup/demo-key', body: { engine: provider, key: value } };
    return { path: '/api/account/keys', body: { [provider]: value } };
  }

  // ---- 3. Connect ----

  // "Connect another AI" (shown only once the AI is connected) opens and closes the folded steps.
  wireAnotherAi() {
    const link = this.q('#setup-connect-another'); const wrap = this.q('#setup-asst-wrap');
    if (!link || !wrap) return;
    link.addEventListener('click', () => { wrap.hidden = !wrap.hidden; link.setAttribute('aria-expanded', String(!wrap.hidden)); });
  }

  renderConnect(screen) {
    const a = this.getAccount();
    if (this.inHouse()) { this.renderConnectInHouse(screen); return; }
    this.shownConnected = aiConnection(a) === 'on';
    screen.innerHTML = connectHTML({ connected: this.shownConnected, ads: this.noBrand() ? null : this.ads });
    renderAssistants(this.q('#setup-asst'));
    this.wireAnotherAi();
    this.q('#setup-connect-back')?.addEventListener('click', () => this.go('key', -1));
    const on = () => { this.completeStep('connect'); this.save('create'); this.go('create'); };
    this.q('#setup-connect-next')?.addEventListener('click', on);
    this.q('#setup-connect-skip')?.addEventListener('click', () => { this.save('create'); this.go('create'); });
  }

  // In-house (D-223, Christian 2026-12-05): two real choices, and since round 9 R6 (Christian 2026-12-11, "connect the MCP
  // ... with Skip for now") a Skip for now that records no choice, so Settings still offers both. The assistant tabs and
  // their numbered steps show from the start (Christian, 2026-12-05: no "Connect your AI" button to click first); "Use
  // Rendr's AI instead" is smaller and says what it costs. Setup is only about the AI: Meta is connected where it is
  // needed, on the Ad Stats and Ad Uploader tabs (Christian, 2026-12-11).
  renderConnectInHouse(screen) {
    const a = this.getAccount();
    const connected = aiConnection(a) === 'on'; // a grant and a call this week, as Settings' badge (web/assistants.js)
    this.shownConnected = connected;
    screen.innerHTML = connectHTML({ connected, ads: this.noBrand() ? null : this.ads, inHouse: true, scale: a?.plan === 'scale' });
    renderAssistants(this.q('#setup-asst'));
    this.wireAnotherAi();
    this.q('#setup-connect-back')?.addEventListener('click', () => { this.phase = this.brand ? 'found' : 'link'; this.go('brand', -1); });
    // "Use Rendr's AI instead" twice: a quiet line under the title, so both choices are on the first screen, and the
    // button with what it costs under the steps.
    const rendr = () => { this.completeStep('connect'); this.save('create', { connect_choice: 'rendr_ai' }); this.go('create'); };
    for (const id of ['#setup-connect-rendr', '#setup-connect-rendr-top']) this.q(id)?.addEventListener('click', rendr);
    const next = () => { this.completeStep('connect'); this.save('create', { connect_choice: 'own_ai' }); this.go('create'); };
    this.q('#setup-connect-next')?.addEventListener('click', next);
    this.q('#setup-connect-skip')?.addEventListener('click', () => { this.save('create'); this.go('create'); });
  }

  // ---- 4. Create ----

  brandName() { return this.brand?.name || String(this.ads?.project || '').replace(/ first ads$/, ''); }

  renderCreate(screen) {
    if (this.noBrand()) { this.renderSet(screen); return; }
    const ads = this.ads;
    if (ads && ads.available === false) { this.renderPriced(screen); return; }
    const inHouse = this.inHouse();
    const free = inHouse ? this.getFree?.() : null;
    const freeVideo = free?.offer === true && !this.videoMsg;
    // The free video is made from the brand's first photo (worker/free-ad.js answers 422 no_photo without one), so a loaded
    // brand with no photo is asked for one first, in the same box (F2). A brand still loading keeps the offer; loadBrand draws again.
    const needPhoto = freeVideo && Boolean(this.brand) && !this.brand.photos?.length;
    // The trial's short break is told above the paid offer, in the calm color: it is not a failed click (F38).
    const paused = free?.paused === true && !this.videoMsg;
    const photoCount = this.brand ? (this.brand.photos?.length || 0) : null;
    screen.innerHTML = createHTML({ ads, brandName: this.brandName(), inHouse, freeVideo, needPhoto, photoCount, videoMsg: this.videoMsg || (paused ? FREE_TEXT_INHOUSE.paused : ''), videoCalm: paused });
    screen.dataset.adsStatus = String(ads?.status ?? '');
    this.q('#setup-create-back')?.addEventListener('click', () => this.go('connect', -1));
    this.q('#setup-make')?.addEventListener('click', () => {
      const id = this.brand?.id || this.getSetup()?.brand_id;
      if (!id) { this.go('brand', -1); return; }
      this.ads = { ...(ads || {}), available: true, status: 'writing', tiles: [], ready: 0 };
      this.render();
      this.startAds(id);
    });
    const toAds = () => this.leave(this.ads?.project_id ? `#dashboard/${this.ads.project_id}` : '#dashboard');
    // F40: the ads are kept on the Dashboard, so the button on the progress row goes there.
    this.q('#setup-open')?.addEventListener('click', toAds);
    this.q('#setup-open-plan')?.addEventListener('click', () => this.leave('#plan'));
    // In house the last step ends on Home (round 9 R6, b): the rail closed and their landing message in the box.
    this.q('#setup-video-no')?.addEventListener('click', () => (inHouse ? this.leave('#home') : toAds()));
    this.q('#setup-video-yes')?.addEventListener('click', () => this.toVideo());
    this.q('#setup-video-free')?.addEventListener('click', () => this.startFreeVideo());
    const pick = this.q('#setup-video-photos');
    this.q('#setup-video-photo')?.addEventListener('click', () => pick?.click());
    pick?.addEventListener('change', async () => {
      const b = this.q('#setup-video-photo');
      if (b) b.disabled = true;
      await this.addPhotos([...pick.files], { quiet: true });
      // renderCreate, not render: render scrolls the step to the top, away from this box at the bottom.
      if (this.brand?.photos?.length) { this.renderCreate(screen); this.chip(); } else if (b) b.disabled = false;
    });
    const v = this.q('.su-more video');
    if (v && !reduce()) v.play?.()?.catch?.(() => {});
    this.poll();
  }

  // No product yet (D-178): no free ads, so the last step says what is ready and opens the studio.
  renderSet(screen) {
    screen.innerHTML = setHTML({ account: this.getAccount(), inHouse: this.inHouse(), rendrAi: this.getSetup()?.connect_choice === 'rendr_ai' });
    this.q('#setup-set-back')?.addEventListener('click', () => this.go('connect', -1));
    this.q('#setup-set-go')?.addEventListener('click', () => this.leave(this.inHouse() ? '#home' : '#image'));
    this.q('#setup-set-brand')?.addEventListener('click', () => { this.phase = 'link'; this.go('brand', -1); });
  }

  // The ads' live state without redrawing the page: the title, the count and each tile as it lands.
  paintAds() {
    const screen = this.q('#su-screen');
    if (!screen || this.step !== 'create') return;
    const ads = this.ads || {};
    if (ads.available === false) return;
    const was = screen.dataset.adsStatus;
    const now = String(ads.status ?? '');
    if (was !== now && !(was === 'making' && now === 'done')) { this.renderCreate(screen); return; }
    screen.dataset.adsStatus = now;
    const n = this.q('#su-prog-n'); if (n) n.textContent = `${ads.ready || 0} of ${SETUP_ADS} ready`;
    const bar = this.q('#su-prog-bar'); if (bar) bar.style.transform = `scaleX(${Math.max(0.02, (ads.ready || 0) / SETUP_ADS)})`;
    if (now === 'done') {
      const h = this.q('#setup-title'); if (h) h.textContent = doneTitle(ads.ready || 0);
      const l = this.q('#su-lede'); if (l && (ads.ready || 0) < SETUP_ADS) l.textContent = missedLede(ads.ready || 0);
    }
    const tiles = [...screen.querySelectorAll('.su-tile')];
    (ads.tiles || []).forEach((t, i) => paintTile(tiles[i], t));
  }

  poll() {
    this.stopPoll();
    const s = this.ads?.status;
    if (!this.isOpen || this.step !== 'create' || !this.ads || this.ads.available === false || !['writing', 'making'].includes(s)) return;
    this.pollT = setTimeout(async () => {
      try { this.ads = await api('GET', '/api/setup/ads'); } catch { /* the next try reads it again */ }
      this.paintAds();
      this.poll();
    }, POLL_MS);
  }

  stopPoll() { clearTimeout(this.pollT); this.pollT = null; }

  // A copy without the trial account: the price on the person's own keys, and one click (D-165 as it was).
  renderPriced(screen) {
    const qt = this.quote;
    screen.innerHTML = `<div class="su-narrow">
      <button type="button" class="su-back" id="setup-create-back">${BACK}Back</button>
      <h1 class="wide" id="setup-title" tabindex="-1">Make your first 10 ads.</h1>
      ${qt ? `<p class="su-lede">Rendr writes 10 image ads for ${own(qt.brand.name)}, each from a different angle. They land on your Dashboard. ${qt.rd != null ? 'They are charged in Rendr Dollars.' : `You pay ${NAMES[qt.provider] || 'your provider'} directly.`}</p>
        ${qt.short && qt.rd == null ? `<p class="su-saved err">Your ${NAMES[qt.short.provider]} balance is ${money(qt.short.have_usd)}, and these ads need ${money(qt.short.need_usd)}. Add credits, then check again.</p>` : ''}
        <div class="su-row su-cact"><button class="su-btn" type="button" id="setup-pay"${qt.short ? ' disabled' : ''}>Make my 10 ads for ${qt.rd != null ? rdText(qt.rd) : money(qt.usd)}</button></div>`
        : '<p class="su-lede">Getting the price…</p>'}
      <div class="su-saved${this.msg.err ? ' err' : ''}" id="setup-saved" role="status"></div></div>`;
    this.q('#setup-saved').textContent = this.msg.text || '';
    this.q('#setup-create-back').addEventListener('click', () => this.go(this.inHouse() ? 'connect' : 'key', -1));
    if (!qt) { if (!this.msg.err) this.loadQuote(); return; }
    this.q('#setup-pay')?.addEventListener('click', () => this.makePriced());
  }

  async loadQuote() {
    const brandId = this.getSetup()?.brand_id || this.brand?.id;
    try { this.quote = await api('GET', `/api/setup/quote?brand_id=${encodeURIComponent(brandId || '')}`); this.msg = { text: '', err: false }; }
    catch (e) { this.msg = { text: e.message, err: true }; }
    if (this.isOpen && this.step === 'create') this.render();
  }

  async makePriced() {
    const qt = this.quote; if (!qt) return;
    const btn = this.q('#setup-pay'); if (btn) btn.disabled = true;
    this.say('Writing your 10 ads. This takes about a minute…');
    try {
      const out = await api('POST', '/api/setup/ads', { brand_id: qt.brand.id, credits: qt.credits });
      this.setSetup(out.setup);
      this.leave(out.project_id ? `#dashboard/${out.project_id}` : '#dashboard');
    } catch (e) {
      if (e.code === 'quote_changed') this.quote = null;
      this.msg = { text: e.message, err: true };
      this.render();
    }
  }

  // Setup is done; the studio opens on the page asked for (web/app.js routes cs:go). The page is opened behind setup
  // before setup closes, so nothing behind it (the Image tab and its tutorial) shows on the way (D-173).
  leave(hash) {
    this.save('done');
    document.dispatchEvent(new CustomEvent('cs:go', { detail: { hash } }));
    this.close();
  }

  // "Yes, make my video ad": a new plan for the brand, opened on page 1 with the brand picked (the Plan tab's own
  // routes). It runs on the person's own key, like every plan.
  async toVideo() {
    const state = this.getSetup() || {};
    const btn = this.q('#setup-video-yes');
    if (btn) btn.disabled = true;
    try {
      const name = `${this.brandName() || 'My'} video ad`.slice(0, PLAN_LIMITS.nameChars);
      const p = await api('POST', '/api/plans', { name, site_language: localStorage.getItem('cs-lang') || 'en' });
      const brandId = state.brand_id || this.brand?.id || this.ads?.brand_id;
      if (brandId) await api('PATCH', `/api/plans/${p.id}`, { brand_id: brandId }).catch(() => {});
      this.leave(`#plan/${p.id}`);
    } catch (e) {
      if (btn) btn.disabled = false;
      this.say(e.message, true);
    }
  }

  // In-house: "Make my free video ad" (S22) starts the free video ad from the brand's first photo (worker/free-ad.js
  // startFreeAd with X-Brand-Id), written by Rendr's own writer (OQ-6), and opens its plan. A refusal (the free start
  // used on another account, or the trial's short break) redraws the section as the priced offer with the reason.
  async startFreeVideo() {
    const state = this.getSetup() || {};
    const brandId = state.brand_id || this.brand?.id || this.ads?.brand_id;
    if (!brandId) { this.go('brand', -1); return; }
    const btn = this.q('#setup-video-free');
    if (btn) btn.disabled = true;
    this.say('Starting your free video ad…');
    try {
      const out = await api('POST', '/api/free-ad', null, { headers: {
        'X-Brand-Id': brandId,
        'X-Product': encodeURIComponent((this.brandName() || 'My product').slice(0, 80)),
        'X-About': encodeURIComponent((this.brand?.about || '').slice(0, 300)),
        'X-Driver': 'studio',
        'X-Language': localStorage.getItem('cs-lang') || 'en',
      } });
      this.save('done');
      this.close();
      this.onFreeStarted?.(out);
    } catch (e) {
      if (btn) btn.disabled = false;
      if ([409, 429].includes(e.status)) { this.videoMsg = e.message; this.render(); return; }
      this.say(e.message, true);
    }
  }

  // Coming back to the tab reads the ads again on Create, and redraws the Key step once a key was saved elsewhere. A
  // step with a form is left alone, so a half-typed link, brand or key survives.
  refresh() {
    if (!this.isOpen) return;
    if (this.step === 'create') this.loadAds();
    // Connect is drawn again only when the connection itself changed. Redrawing on every return to the window rebuilt the
    // step under the person: after Add to Claude opened claude.ai, coming back redrew the page and the steps and their
    // buttons vanished (Christian, 2026-12-05). 
    else if (this.step === 'connect') {
      if ((aiConnection(this.getAccount()) === 'on') !== this.shownConnected) this.render();
    }
    else if (this.step === 'key' && hasMaker(this.getAccount()) && !this.q('#setup-key')?.value) this.render();
  }

  finish() { this.close(); this.onFinish?.(); }
}

// One tile of the 10: dots while it is made (the app's Dot wave draws in every .tile.pending), the ad once it lands.
function paintTile(el, t) {
  if (!el || !t) return;
  if (t.state === 'success' && t.preview_url) {
    if (el.dataset.state === 'success') return;
    el.dataset.state = 'success';
    el.classList.remove('pending');
    el.querySelector('canvas')?.remove();
    const img = new Image();
    img.className = 'su-ad'; img.alt = ''; img.src = t.preview_url;
    img.onload = () => { el.classList.add('ready', 'flash'); setTimeout(() => el.classList.remove('flash'), 900); };
    el.append(img);
  } else if (t.state === 'failed') {
    el.dataset.state = 'failed';
    el.classList.remove('pending');
    el.querySelector('canvas')?.remove();
    el.querySelector('.su-idle')?.remove();
    el.classList.add('failed');
    if (!el.querySelector('.su-fail')) el.insertAdjacentHTML('beforeend', FAILED_CAPTION);
  } else if (!el.classList.contains('pending')) {
    el.dataset.state = t.state;
    el.classList.add('pending');
  }
}

// ---- The pages, as pure functions of what they show (the tests read them) ----

// A tile that was not made keeps its number and says so (F39); the Dashboard has Retry.
const FAILED_CAPTION = '<small class="su-fail">Not made</small>';
const doneTitle = (ready) => (ready >= SETUP_ADS ? 'Your 10 ads are ready.' : ready <= 0 ? 'None of your 10 ads could be made.' : `${ready} of your ${SETUP_ADS} ads are ready.`);
const missedLede = (ready) => `${SETUP_ADS - ready} could not be made. Open your Dashboard and press Retry on them.`;

const checklistValues = (b) => ({
  1: own(b.name), 2: b.about ? 'Found' : 'Saved from your page', 3: b.photos.length ? `${b.photos.length} found` : 'None found', 4: b.colors.length ? `${b.colors.length} found` : 'None found',
});

export function cardHTML(b) {
  const photos = b ? b.photos.slice(0, 4) : [];
  return `<article class="su-card" id="su-card" aria-label="Your brand">
    <div class="su-hero">${photos[0] ? `<img src="${esc(photos[0].preview_url)}" alt="">` : ''}</div>
    <div class="su-cbody">
      <div class="su-name"><strong class="wide" id="su-bname" translate="no">${b ? esc(b.name) : ''}</strong>${b?.host ? `<span class="su-site">${own(b.host)}</span>` : ''}</div>
      ${b?.about ? `<p class="su-about" translate="no">${esc(b.about)}</p>` : ''}
      <div class="su-sec" data-sec="photos"><div class="su-label">Product photos</div>
        <div class="su-photos">${photos.map((p) => `<img src="${esc(p.preview_url)}" alt="">`).join('')}</div></div>
      ${b?.colors?.length ? `<div class="su-sec" data-sec="colors"><div class="su-label">Brand colors</div>
        <div class="su-colors">${b.colors.map((c) => `<div class="su-sw"><i style="background:${c}"></i><span translate="no">${c}</span></div>`).join('')}</div></div>` : ''}
    </div></article>`;
}

// While the store is read: the empty brand card holds the live scan lines (web/scan-lines.js).
export function scanCardHTML(host = '') {
  return `<article class="su-card su-scanning" id="su-card" aria-label="Your brand"><div class="su-hero"></div><div class="su-cbody">${scanHTML(host)}</div></article>`;
}

// What the red line says when the store link is refused. The reader's own words, "Paste the text instead", are written for
// the Brands tab, which has a box to paste into; the Brand step has none (F30). The link under it, "Type my brand in
// instead", is the way on, so the line names it (F27).
export function linkRefusedMsg(e) {
  const unreadable = e?.code === 'link_unreadable' || e?.status === 404;
  return { text: unreadable ? "We couldn't read your store. Check the link and scan again, or type your brand in instead." : e.message, err: true, unreadable };
}

export function brandHTML({ phase = 'link', brand: b = null, host = '', msg = { err: false }, inHouse = false } = {}) {
  const title = phase === 'found' ? 'Is this your brand?' : phase === 'reading' ? 'Reading your store.' : 'Add your brand.';
  const lede = phase === 'found' ? 'Here is what we found on your store. You can change it any time in the Brands tab.'
    : phase === 'reading' ? 'This can take up to a minute. Watch your brand fill in.'
    : 'Paste your store link. We read the page and fill in your brand for you: the name, the product photos and the colors.';
  const vals = b ? checklistValues(b) : {};
  const item = (n, label) => `<li data-c="${n}"><span class="su-tick">${CHECK}</span>${label}<span class="su-v">${vals[n] || ''}</span></li>`;
  const err = msg?.err ? ' err' : '';
  const left = phase === 'link' ? `
      <form class="su-linkbox" id="setup-link-form">
        <svg class="su-ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>
        <input id="setup-link" type="text" inputmode="url" autocomplete="url" autocapitalize="off" spellcheck="false" placeholder="yourstore.com" aria-label="Your store or product link">
        <button class="su-btn" type="submit">Scan my store</button>
      </form>
      <div class="su-saved${err}" id="setup-saved" role="status"></div>
      <div class="su-under"><button type="button" class="su-link" id="setup-skip">Type my brand in instead</button><button type="button" class="su-link" id="setup-no-product">${inHouse ? 'Skip for now' : 'No product yet? Go on without your free ads'}</button></div>` : `
      ${phase === 'found' ? `<div class="su-reading" role="status"><span class="su-found">${CHECK}</span><span>Read ${own(host)}</span></div>` : ''}
      <ul class="su-checklist" aria-label="What we found">
        ${item(1, 'Your brand name')}${item(2, 'What you sell')}${item(3, 'Your product photos')}${item(4, 'Your brand colors')}
      </ul>
      ${phase === 'reading' ? '<button type="button" class="su-link" id="setup-stop">Stop and type it in</button>' : ''}
      ${phase === 'found' ? `<div class="su-confirm">
        ${b && !b.photos.length ? '<p class="su-saved">No product photos found. Add yours below so your ads show your real product.</p>' : ''}
        <button class="su-btn" type="button" id="setup-yes">Yes, this is my brand</button>
        <div class="su-saved${err}" id="setup-saved" role="status"></div>
        <div class="su-row"><label class="su-link" id="setup-add-photos"><input type="file" id="setup-photos" accept="image/png,image/jpeg,image/webp" multiple hidden>${b?.photos?.length ? 'Add more photos' : 'Add product photos'}</label><button type="button" class="su-link" id="setup-other">Use a different link</button></div>
      </div>` : ''}`;
  const right = phase === 'link' ? `<div class="su-fan">
      <div class="su-ads">
        <figure><img src="/landing/halo-ad.webp" alt=""></figure>
        <figure><img src="/landing/arc-ad.webp" alt=""></figure>
        <figure><img src="/landing/lull-ad.webp" alt=""><figcaption>Two sprays. I'm out.</figcaption></figure>
      </div>
      <p class="caps su-cap">Ads made in Rendr. Yours come next.</p>
    </div>` : phase === 'reading' ? scanCardHTML(host) : cardHTML(b);
  return `<div class="su-inner su-split" data-phase="${phase}">
    <div class="su-lcol">
      <h1 class="wide" id="setup-title" tabindex="-1">${title}</h1>
      <p class="su-lede">${lede}</p>
      ${left}
    </div>
    <div class="su-showcase${phase === 'link' ? '' : ' building'}">${right}</div>
  </div>`;
}

export function typeHTML({ msg = { err: false } } = {}) {
  return `<div class="su-narrow">
    <button type="button" class="su-back" id="setup-type-back">${BACK}Back</button>
    <h1 class="wide" id="setup-title" tabindex="-1">Tell us about your brand.</h1>
    <p class="su-lede">Your 10 free ads are written from this. You can add more any time in the Brands tab.</p>
    <form class="su-type" id="setup-brand-form">
      <label class="su-field"><span>Brand or product name</span><input class="field" id="setup-brand-name" maxlength="${BRAND_LIMITS.nameChars}" autocomplete="organization"></label>
      <label class="su-field"><span>What you sell, in one sentence</span><input class="field" id="setup-brand-about" maxlength="300" placeholder="We sell a sleep mask for side sleepers"></label>
      <label class="su-drop" id="setup-photo-drop"><input type="file" id="setup-brand-photos" accept="image/png,image/jpeg,image/webp" multiple hidden>
        <span id="setup-brand-photos-text">Add a product photo (optional)</span></label>
      <div class="su-saved${msg?.err ? ' err' : ''}" id="setup-saved" role="status"></div>
      <div class="su-row"><button class="su-btn" type="submit">Save my brand</button><button type="button" class="su-link" id="setup-link-instead">Paste a link instead</button></div>
      <div class="su-under"><button type="button" class="su-link" id="setup-no-product">No product yet? Go on without your free ads</button></div>
    </form>
  </div>`;
}

export function keyHTML({ account: a = {}, shown = 'kie', saved = false, auto = false } = {}) {
  const e = ENGINES[shown];
  const name = NAMES[shown];
  const v = KEY_VIDEOS[shown];
  const savedName = 'KIE';
  const last4 = a.kie_key_last4 || '';
  const logo = (id, cls) => `<span class="${cls} ${id}"><img src="${ENGINES[id].logo}" alt=""></span>`;
  return `<div class="su-narrow">
    <button type="button" class="su-back" id="setup-key-back">${BACK}Back</button>
    <h1 class="wide" id="setup-title" tabindex="-1">Pick your engine.</h1>
    <p class="su-lede">Your engine makes every image, video and song. You only need one. You pay it directly at its own prices, and we never mark it up.</p>
    <div class="su-engines" role="radiogroup" aria-label="Pick your engine">
      ${ENGINE_IDS.map((id, i) => `<button type="button" class="su-engine${a[`${id}_key_last4`] ? ' connected' : ''}" role="radio" data-engine="${id}" aria-checked="${id === shown}">
        ${logo(id, 'su-logo-tile')}
        <span class="su-etext"><span class="su-nm">${NAMES[id]}${i === 0 ? ' <span class="su-badge">Recommended</span>' : ''}</span>
          <span class="su-ln">${ENGINES[id].line}</span>
          ${a[`${id}_key_last4`] ? `<span class="su-conn">${CHECK}Connected</span>` : ''}</span>
        <span class="su-radio" aria-hidden="true"></span>
      </button>`).join('')}
    </div>
    <div class="su-keybox${saved ? ' saved' : ''}" id="su-keybox">
      ${saved ? `<div class="su-keyok" role="status">
          <span class="su-okc"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4.5 10.5l3.6 3.6L15.5 6.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
          <span class="su-oktext"><b>${savedName} is connected.</b><span>Your key ends in <span translate="no">${esc(last4)}</span>.</span></span>
          ${auto ? `<span class="su-go">${SPIN}Taking you to your free ads</span>` : '<span class="su-go"><button type="button" class="su-link" id="setup-key-replace">Use a different key</button><button class="su-btn" type="button" id="setup-key-next">Next</button></span>'}
        </div>` : `<form id="setup-key-form">
          <label for="setup-key" class="su-keylabel">Paste your ${name} key</label>
          <div class="su-keyrow">
            ${logo(shown, 'su-mini')}
            <input id="setup-key" type="password" autocomplete="off" spellcheck="false" placeholder="${esc(e.placeholder)}">
            <button class="su-btn" type="submit" id="setup-key-btn">Save key</button>
          </div>
        </form>
        <p class="su-keynote" id="setup-saved" role="status"></p>
        <p class="su-keynote">Paste it only here, never in a chat. We check it with ${name} and keep it locked. <a href="/keys-guide.html#${shown}" target="_blank" rel="noopener">The full guide</a>.</p>
        ${a.setup_demo ? DEMO_LINE : ''}`}
    </div>
    <section class="su-guide" aria-labelledby="su-guide-h">
      <div class="su-ghead">
        <h2 class="wide" id="su-guide-h">Get your key in 2 minutes</h2>
        <div class="su-tabs" role="tablist" aria-label="Engine">
          <span class="su-tpill" aria-hidden="true"></span>
          ${ENGINE_IDS.map((id) => `<button type="button" role="tab" data-engine="${id}" aria-selected="${id === shown}">${logo(id, 'su-tlogo')}${NAMES[id]}</button>`).join('')}
        </div>
      </div>
      <ol class="su-nsteps">${e.steps.map((s) => `<li><span>${s}</span></li>`).join('')}</ol>
      <div class="su-gfoot"><p>${e.note}</p><a class="su-ghost" href="${e.open}" target="_blank" rel="noopener">Open ${name} API keys ${OUT}</a></div>
      ${v?.on ? `<figure class="su-video"><div class="su-frame"><video controls playsinline preload="metadata" poster="${posterSrc(v)}" src="${videoSrc(v)}"></video></div>
        <figcaption><b>Watch it once.</b> How to make your ${name} key and paste it here.</figcaption></figure>` : ''}
    </section>
  </div>`;
}

// Connect (D-178): the assistant tabs (web/assistants.js fills #setup-asst), whether it is connected, and the free ads
// still being made behind it.
// Connect's line about the free ads: being made, ready (all of them, or how many), or nothing (F32, F39).
export function adsLineOf(ads) {
  const s = ads?.status;
  if (s === 'done') {
    const n = ads.ready == null ? SETUP_ADS : ads.ready;
    return n >= SETUP_ADS ? 'Your 10 free ads are ready. They are on the next step.'
      : n <= 0 ? 'None of your 10 free ads could be made. The next step shows what to do.'
      : `${n} of your ${SETUP_ADS} free ads are ready. They are on the next step.`;
  }
  return ['writing', 'making'].includes(s) ? `${SPIN}Your 10 free ads are being made while you do this.` : '';
}

// Once the AI is connected the steps fold behind this one quiet link, closed (Christian, 12-11): the page says it is connected and
// shows Next, and a member who wants a second AI opens the same steps (#setup-asst-wrap, wired in Setup.wireAnotherAi).
const anotherAi = `<p class="su-noai su-another"><button type="button" class="su-link" id="setup-connect-another" aria-expanded="false" aria-controls="setup-asst-wrap">Connect another AI</button></p>`;

export function connectHTML({ connected = false, ads = null, inHouse = false, scale = false } = {}) {
  const adsLine = adsLineOf(ads);
  if (inHouse) return connectInHouseHTML({ connected, adsLine, scale });
  return `<div class="su-narrow">
    <button type="button" class="su-back" id="setup-connect-back">${BACK}Back</button>
    <h1 class="wide" id="setup-title" tabindex="-1">Connect your AI.</h1>
    <p class="su-lede">Your AI (Claude, ChatGPT or Codex) plans your video ads, makes the clips you click Regenerate on and edits your ads. Pick the app you use. It takes about 2 minutes.</p>
    ${adsLine ? `<p class="su-adsline" role="status">${adsLine}</p>` : ''}
    <div class="su-keybox${connected ? ' saved' : ''}">
      ${connected ? `<div class="su-keyok" role="status">
          <span class="su-okc"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4.5 10.5l3.6 3.6L15.5 6.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
          <span class="su-oktext"><b>Your AI is connected.</b><span>It can make, fix and edit your ads now.</span></span>
          <span class="su-go"><button class="su-btn" type="button" id="setup-connect-next">Next</button></span>
        </div>` : `<p class="su-keynote" role="status">Not connected yet. This page checks again when you come back to it.</p>
        <div class="su-row su-cfoot"><button type="button" class="su-link" id="setup-connect-skip">Skip this step</button></div>`}
    </div>
    ${connected ? anotherAi : ''}
    <section class="su-guide su-asst" id="setup-asst-wrap" aria-label="Connect your AI"${connected ? ' hidden' : ''}><div id="setup-asst"></div></section>
  </div>`;
}

// The in-house Connect step (PRD inhouse-setup-free-start §9.5 and §9.7, OQ-2 and OQ-3): no key. Not connected: the
// assistant tabs and their numbered steps, open from the start; "Use Rendr's AI instead" is smaller and says what it
// costs (included for 50 ads a month on Scale, charged per ad below it); Skip for now (round 9 R6) goes on to the free
// ads with no choice recorded. Connected: the connected card and Next.
function connectInHouseHTML({ connected, adsLine, scale }) {
  const rendrNote = scale
    ? "Rendr's AI is included in your Scale plan for 50 ads a month."
    : "Rendr's AI writes and plans your ads for you. It costs more than your own AI: each ad it makes is charged to your card at the price shown before you click.";
  const tabs = `<section class="su-guide su-asst" id="setup-asst-wrap" aria-label="Connect your AI"${connected ? ' hidden' : ''}><div id="setup-asst"></div></section>`;
  return `<div class="su-narrow">
    <button type="button" class="su-back" id="setup-connect-back">${BACK}Back</button>
    <h1 class="wide" id="setup-title" tabindex="-1">Connect your AI.</h1>
    <p class="su-lede">Your AI plans your ads, makes them and fixes every glitch for you. It takes about 2 minutes, and connecting it is free.</p>
    ${adsLine ? `<p class="su-adsline" role="status">${adsLine}</p>` : ''}
    ${connected ? '' : `<p class="su-noai">No AI app? <button type="button" class="su-link" id="setup-connect-rendr-top">Use Rendr's AI instead</button></p>`}
    ${connected ? `<div class="su-keybox saved"><div class="su-keyok" role="status">
          <span class="su-okc"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4.5 10.5l3.6 3.6L15.5 6.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
          <span class="su-oktext"><b>Your AI is connected.</b><span>It can make, fix and edit your ads now.</span></span>
        </div></div>
      <div class="su-row su-cact"><button class="su-btn" type="button" id="setup-connect-next">Next</button></div>
      ${anotherAi}
      ${tabs}`
    : `${tabs}
      <p class="su-keynote" role="status">Not connected yet. This page checks again when you come back to it.</p>
      <div class="su-alt">
        <button class="su-ghost" type="button" id="setup-connect-rendr">Use Rendr's AI instead</button>
        <p class="su-altnote">${rendrNote}</p>
        <p class="su-altnote">You can connect your AI any time in Settings.</p>
      </div>
      <div class="su-row su-cfoot"><button type="button" class="su-link" id="setup-connect-skip">Skip for now</button></div>`}
  </div>`;
}

// No product yet (D-178): what is ready, then the studio. In house there is no key, so its row says how billing works
// (S25).
export function setHTML({ account: a = {}, inHouse = false, rendrAi = false } = {}) {
  const key = ['KIE key', a.kie_key_last4];
  const row = (label, value) => `<li><span>${label}</span><b>${value}</b></li>`;
  return `<div class="su-narrow">
    <button type="button" class="su-back" id="setup-set-back">${BACK}Back</button>
    <h1 class="wide" id="setup-title" tabindex="-1">You're set.</h1>
    <p class="su-lede">${inHouse ? 'Everything works now. Describe an image or video, pick a model and press Make. Have a product? Add your brand now to get your free ads.' : "Everything works now. Describe an image or video, pick a model and press Make. Have a product? Add your brand now to get your free ads. You can't get them later."}</p>
    <ul class="su-setlist">
      ${inHouse ? row('Billing', 'Pay only for what you make') : row(key[0], key[1] ? `Ends in <span translate="no">${esc(key[1])}</span>` : 'Not yet')}
      ${row('Your AI', aiConnection(a) === 'on' ? 'Connected' : rendrAi ? "Rendr's AI" : 'Not yet')}
    </ul>
    <div class="su-row"><button class="su-btn" type="button" id="setup-set-go">Start making</button><button type="button" class="su-link" id="setup-set-brand">Add my brand now</button></div>
  </div>`;
}

// The Realistic UGC ad beside "Want video ads too?" (D-173), muted and looping (renderCreate plays it unless motion is
// reduced).
const AD_VIDEO = `<div class="su-vid"><video src="${videoSrc(SETUP_AD_VIDEO)}" poster="${posterSrc(SETUP_AD_VIDEO)}" muted loop playsinline preload="metadata"></video><span>Made in Rendr</span></div>`;

export function createHTML({ ads = null, brandName = '', inHouse = false, freeVideo = false, needPhoto = false, photoCount = null, videoMsg = '', videoCalm = false } = {}) {
  const status = ads?.status || null;
  if (inHouse && status === 'refused') return refusedHTML(ads);
  const started = ['writing', 'making', 'done'].includes(status);
  const ready = ads?.ready || 0;
  const title = status === 'done' ? doneTitle(ready) : status === 'making' ? 'Making your 10 ads.' : status === 'writing' ? 'Writing your 10 ads.' : 'Your first 10 ads.';
  // The photos are named only when the brand has some; a count not known yet says nothing about them (F36). Each line is
  // one whole sentence, so the translator has it whole.
  const photos = photoCount > 0;
  const lede = started
    ? (status === 'done' && ready < SETUP_ADS ? missedLede(ready)
      : photos ? `Each one is written for ${own(brandName)} from a different angle, with your product photos. They are saved on your Dashboard, in ${own(brandName)} first ads.`
      : `Each one is written for ${own(brandName)} from a different angle. They are saved on your Dashboard, in ${own(brandName)} first ads.`)
    : status === 'failed' ? 'Your free ads could not be started.'
    : photos ? `We write 10 image ads for ${own(brandName)}, each from a different angle, and make them with your product photos.`
    : `We write 10 image ads for ${own(brandName)}, each from a different angle.`;
  const tiles = Array.from({ length: SETUP_ADS }, (_, i) => {
    const t = ads?.tiles?.[i];
    if (t?.state === 'success' && t.preview_url) return `<div class="su-tile tile ready" data-state="success"><img class="su-ad" src="${esc(t.preview_url)}" alt=""></div>`;
    if (t?.state === 'failed') return `<div class="su-tile tile failed" data-state="failed"><span class="su-no">${i + 1}</span>${FAILED_CAPTION}</div>`;
    return `<div class="su-tile tile${started ? ' pending' : ''}"><span class="su-idle"></span><span class="su-no">${i + 1}</span></div>`;
  }).join('');
  return `<div class="su-inner">
    ${started ? '' : `<button type="button" class="su-back" id="setup-create-back">${BACK}Back</button>`}
    <div class="su-ctop">
      <p class="su-allset"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>You're all set up.</p>
      <span class="su-free"><i>Free</i>Your first 10 ads are on us</span>
      <h1 class="wide" id="setup-title" tabindex="-1">${title}</h1>
      <p class="su-lede" id="su-lede">${lede}</p>
    </div>
    ${started ? `<div class="su-prog" role="status" aria-live="polite"><b id="su-prog-n">${ready} of ${SETUP_ADS} ready</b><span class="su-bar"><i id="su-prog-bar" style="transform:scaleX(${Math.max(0.02, ready / SETUP_ADS)})"></i></span>
        <span class="su-skip"><button type="button" class="su-btn" id="setup-open">See my ads</button></span></div>`
      : `<div class="su-row su-cact">
        ${status === 'failed' && ads?.message ? `<p class="su-saved err">${esc(ads.message)}</p>` : ''}
        <button class="su-btn" type="button" id="setup-make"${ads === null ? ' disabled' : ''}>${status === 'failed' ? 'Try again' : 'Make my 10 free ads'}</button></div>`}
    <div class="su-grid" aria-label="Your 10 ads">${tiles}</div>
    ${started ? `<section class="su-more" aria-labelledby="su-more-h">
      ${AD_VIDEO}` + `<div class="su-mtext">
        ${inHouse ? videoInHouseHTML({ brandName, freeVideo, needPhoto, videoMsg, videoCalm }) : `<h2 class="wide" id="su-more-h">Want video ads too?</h2>
        <p>The Plan tab turns ${own(brandName)} into a video ad, one step at a time, with your AI agent. It runs on your own key, and you see what each step costs before anything is made.</p>
        <div class="su-row"><button class="su-btn" type="button" id="setup-video-yes">Yes, make my video ad</button><button type="button" class="su-link" id="setup-video-no">No, not yet</button></div>`}
        <div class="su-saved" id="setup-saved" role="status"></div>
      </div>
    </section>` : ''}
  </div>`;
}

// In house, the video offer under the 10 ads: the free video ad (S20 to S22) while the member is offered it (a brand with
// no photo is asked for one first, in the same box, F2), otherwise the Plan tab at the price shown (S23), with the reason
// a free start was refused (red) or paused (calm) above it.
function videoInHouseHTML({ brandName, freeVideo, needPhoto = false, videoMsg, videoCalm = false }) {
  if (freeVideo) return `<h2 class="wide" id="su-more-h">Your first video ad is free too.</h2>
        <p>Rendr makes a 30 second video ad for ${own(brandName)}: a real looking person talks about your product and holds it. It costs you nothing.</p>
        ${needPhoto ? '<p>Add a photo of your product first.</p>' : ''}
        <div class="su-row">${needPhoto ? '<button class="su-btn" type="button" id="setup-video-photo">Add product photos</button><input type="file" id="setup-video-photos" accept="image/png,image/jpeg,image/webp" multiple hidden>' : '<button class="su-btn" type="button" id="setup-video-free">Make my free video ad</button>'}<button type="button" class="su-link" id="setup-video-no">No, not yet</button></div>`;
  return `<h2 class="wide" id="su-more-h">Want video ads too?</h2>
        ${videoMsg ? `<p class="su-saved${videoCalm ? '' : ' err'}">${esc(videoMsg)}</p>` : ''}
        <p>The Plan tab turns ${own(brandName)} into a video ad, one step at a time. You see the price in Rendr Dollars before anything is made.</p>
        <p class="su-keynote">After your free ads, each new thing you make is charged to your card at the price shown.</p>
        <div class="su-row"><button class="su-btn" type="button" id="setup-video-yes">Yes, make my video ad</button><button type="button" class="su-link" id="setup-video-no">No, not yet</button></div>`;
}

// In house, a free start already used on another account (D-224, S24): no free ads, and the studio is one click away.
function refusedHTML(ads) {
  return `<div class="su-inner">
    <div class="su-ctop">
      <h1 class="wide" id="setup-title" tabindex="-1">Your free ads were already used.</h1>
      <p class="su-lede">${esc(ads?.message || FREE_TEXT_INHOUSE.startUsed)}</p>
    </div>
    <div class="su-row su-cact"><button class="su-btn" type="button" id="setup-open-plan">Make my first ad</button></div>
  </div>`;
}
