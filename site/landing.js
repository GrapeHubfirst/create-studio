// The landing page's motion (T-051): scroll reveals, the four product demos and the closing line. Each demo is a short
// loop that runs only while it is on screen and the tab is open, and starts again from its first frame. With reduced
// motion nothing moves: every demo keeps the finished frame written in index.html.
import { QUOTES } from './shared/quotes.js';
import { revealQuote } from './reveal.js';
// The look file is loaded on its own; if it ever fails, the landing page and its demos keep working without it.
let setLook = (l) => { document.documentElement.dataset.look = l; try { localStorage.setItem('cs-theme', l); } catch {} };
let getLook = () => (document.documentElement.dataset.look === 'midnight' ? 'midnight' : 'platinum');
let jelly = () => {};
import('/liquid.js').then((m) => { setLook = m.setLook; getLook = m.getLook; jelly = m.jelly; }).catch(() => {});

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
// Small demo tiles take the shortest lines from the bank (4 words or fewer).
export const SHORT = QUOTES.filter((q) => q.split(/\s+/).length <= 4 && q.length <= 24);
let qi = Math.floor(Math.random() * SHORT.length);
const nextQuote = () => SHORT[qi++ % SHORT.length];

// Liquid (approved 2026-11-11): the two lacquer loops liquid.js puts in the corners of the screen frame the hero here
// instead, so they scroll away with it and never sit behind the copy further down.
const hero = $('.lp-hero');
if (hero) $$('.lq-shape').forEach((s) => hero.prepend(s));

// The look switch in the top bar: Midnight or Platinum, kept in this browser by liquid.js (the same one the studio uses).
const lookBtns = $$('[data-set-look]');
const syncLook = () => lookBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.setLook === getLook())));
lookBtns.forEach((b) => b.addEventListener('click', () => { setLook(b.dataset.setLook); syncLook(); jelly(b, 0.6); }));
syncLook();

// The floating top bar firms up once the page scrolls under it.
const top = $('.lp-top');
// The hero's scroll cue fades once the visitor has started down the page.
const onScroll = () => { top.classList.toggle('scrolled', window.scrollY > 8); document.body.classList.toggle('scrolled-away', window.scrollY > 40); };
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// Scroll reveals: each block rises once.
const rvObserver = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); rvObserver.unobserve(e.target); }
}, { rootMargin: '0px 0px -10% 0px', threshold: 0.08 });
$$('.rv').forEach((el) => (reduce ? el.classList.add('in') : rvObserver.observe(el)));

// ---- The demo runner ---------------------------------------------------------------------------
class Stop extends Error {}
function demo(root, script, onStop = () => {}) {
  if (!root || reduce) return;
  let token = 0; let running = false; let visible = false;
  const start = async () => {
    if (running) return;
    running = true;
    const mine = ++token;
    const wait = (ms) => new Promise((resolve, reject) => setTimeout(() => (mine === token ? resolve() : reject(new Stop())), ms));
    try { for (;;) await script(wait); } catch (e) { if (!(e instanceof Stop)) console.error(e); }
  };
  const stop = () => { running = false; token += 1; onStop(); };
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !document.hidden) start(); else stop();
  }, { threshold: 0.3 }).observe(root);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (visible) start(); });
}

async function type(el, text, wait, speed = 32) {
  el.textContent = '';
  for (const ch of text) { el.textContent += ch; await wait(speed + (ch === ' ' ? 30 : Math.random() * 22)); }
}
const press = async (el, wait) => { el.classList.add('press'); await wait(160); el.classList.remove('press'); };

// A tile being made, as in the app: a short quote with the light band, and a platinum bar; then the picture develops.
function making(tile, ms) {
  tile.classList.remove('done', 'reveal', 'empty');
  tile.style.setProperty('--make', `${ms}ms`);
  void tile.offsetWidth;
  tile.classList.add('making');
  const q = $('.mq', tile);
  if (q) { revealQuote(q, nextQuote(), { loop: true }); fitQuote(q); }
}

// A word never breaks across lines: each word is its own inline block (reveal.js), and the quote's size comes down
// until its longest word fits inside the tile.
export function fitQuote(q) {
  q.style.fontSize = '';
  const box = q.parentElement;
  const room = box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft) - parseFloat(getComputedStyle(box).paddingRight) - 2;
  const widest = Math.max(...$$('.qw', q).map((w) => w.getBoundingClientRect().width), 0);
  if (!widest || widest <= room) return;
  const size = parseFloat(getComputedStyle(q).fontSize);
  q.style.fontSize = `${Math.max(6, Math.floor((size * room) / widest * 2) / 2)}px`;
}
function developed(tile) {
  tile.classList.remove('making', 'empty');
  tile.classList.add('done', 'reveal');
}
function emptyTile(tile) { tile.classList.remove('making', 'done', 'reveal'); tile.classList.add('empty'); }

const pic = (name) => `/landing/${name}.webp`;

// ---- 2. Video editing: clips into the bin, a style picked, the 3 finished ads play -----------------------
// The ads are the real clips, muted, playing only while the demo is on screen. Each ad's caption follows its
// spoken line (the times in data-cues, from the clip's own audio).
const styleList = $$('[data-stylelist] li');
const adVideos = $$('#demo-edit .ad video');
function playAds() {
  for (const v of adVideos) {
    if (!v.getAttribute('src')) { v.preload = 'auto'; v.src = v.dataset.src; }
    v.currentTime = 0;
    v.play().catch(() => {});
  }
}
function pauseAds() { adVideos.forEach((v) => v.pause()); }
function captionLoop() {
  for (const ad of $$('#demo-edit .ad')) {
    const v = $('video', ad); const cap = $('.cap', ad);
    if (!v.getAttribute('src') || v.paused) continue;
    ad._cues ||= JSON.parse(ad.dataset.cues);
    const line = ad._cues.filter(([t]) => v.currentTime >= t).pop()?.[1] || '';
    if (cap.textContent !== line) { cap.textContent = line; cap.classList.remove('pop'); void cap.offsetWidth; if (line) cap.classList.add('pop'); }
  }
  if (adVideos.some((v) => !v.paused)) requestAnimationFrame(captionLoop);
}
demo($('#demo-edit'), async (wait) => {
  const root = $('#demo-edit');
  const cards = $$('.sc', root);
  root._n = (root._n ?? 5) + 1;
  const pick = root._n % cards.length;
  const items = $$('.bi', root);
  const count = $('[data-count]', root);
  const name = $('[data-stylename]', root);
  const note = $('[data-note]', root);
  const go = $('[data-go]', root);
  const status = $('[data-status]', root);
  const ads = $$('.ad', root);

  pauseAds();
  items.forEach((b) => b.classList.add('off'));
  count.textContent = '0 items';
  cards.forEach((c) => c.classList.remove('on'));
  name.textContent = 'Pick one';
  note.textContent = '';
  status.textContent = '';
  ads.forEach((a) => { a.classList.remove('done', 'making'); $('.cap', a).textContent = ''; });
  await wait(400);

  for (const [i, b] of items.entries()) { b.classList.remove('off'); count.textContent = `${i + 1} item${i ? 's' : ''}`; await wait(230); }
  await wait(350);
  // Walk to the pick, the way a finger does.
  for (let i = Math.max(0, pick - 2); i <= pick; i += 1) {
    cards.forEach((c) => c.classList.remove('on'));
    cards[i].classList.add('on');
    await wait(i === pick ? 0 : 160);
  }
  name.textContent = cards[pick].textContent;
  styleList.forEach((li, i) => li.classList.toggle('on', i === pick));
  await wait(450);
  await type(note, 'Make one ad from each clip, captioned.', wait, 22);
  await wait(300);
  await press(go, wait);
  status.textContent = 'Your AI is editing';
  for (const [i, a] of ads.entries()) { a.style.setProperty('--make', `${2000 + i * 300}ms`); void a.offsetWidth; a.classList.add('making'); }
  await wait(2600);
  for (const a of ads) { a.classList.remove('making'); a.classList.add('done'); }
  status.textContent = '3 ads ready';
  playAds();
  requestAnimationFrame(captionLoop);
  await wait(8200); // each ad plays twice through
}, pauseAds);

// ---- 3. Images and video: a prompt types itself, Generate, a new image develops at the front ------------
// As in the Image tab: the newest result comes in first and the older ones move along. Every example was made with
// GPT Image 2, so the model stays GPT Image 2 while the product and the style change.
const MAKES = [
  { img: 'halo-3', style: 'Professional', prompt: 'on wet stone, one gold drop falling, warm studio light' },
  { img: 'lull-1', style: 'Native', prompt: 'on a messy nightstand at 3am, lamp light, phone face down' },
  { img: 'arc-2', style: 'Unprofessional', prompt: 'mirror selfie of a man standing tall wearing it' },
  { img: 'lull-3', style: 'Professional', prompt: 'on soft white sheets, navy backdrop, a fine mist' },
  { img: 'halo-1', style: 'Native', prompt: 'on a cluttered bathroom counter, morning light' },
  { img: 'arc-3', style: 'Professional', prompt: 'laid flat in an X on light grey, soft shadow' },
  { img: 'lull-2', style: 'Unprofessional', prompt: 'a husband fast asleep, the bottle on his pillow' },
  { img: 'arc-1', style: 'Native', prompt: 'a man at his home office desk wearing it, back view' },
  { img: 'halo-2', style: 'Unprofessional', prompt: 'car selfie of a woman holding it, no makeup' },
];
demo($('#demo-make'), async (wait) => {
  const root = $('#demo-make');
  root._n = (root._n ?? -1) + 1;
  const at = (k) => MAKES[(((root._n - k) % MAKES.length) + MAKES.length) % MAKES.length];
  const look = at(0);
  const prompt = $('[data-prompt]', root);
  const style = $('[data-style]', root);
  const gen = $('[data-gen]', root);
  const ref = $('[data-ref]', root);
  const tiles = $$('.tl', root);
  const box = prompt.parentElement;

  // The grid before this one: the last 3 results, newest first, with room at the front.
  tiles.forEach((t, i) => { if (i) { $('.ph', t).src = pic(at(i).img); t.classList.remove('making', 'empty', 'reveal'); t.classList.add('done'); } });
  emptyTile(tiles[0]);
  $('.ph', tiles[0]).src = pic(look.img);
  ref.src = pic(`${look.img.split('-')[0]}-3`);
  prompt.textContent = '';
  style.classList.add('swap');
  await wait(250);
  style.textContent = look.style;
  style.classList.remove('swap');
  await wait(300);
  box.classList.add('typing');
  await type(prompt, look.prompt, wait, 28);
  await wait(350);
  box.classList.remove('typing');
  await press(gen, wait);
  making(tiles[0], 1900);
  await wait(2100);
  developed(tiles[0]);
  await wait(3200);
});

// ---- 4. Clean downloads: the AI tags come off one by one ---------------------------------------------
const CLEAN = [['lull-1', '1.1 MB'], ['halo-1', '1.3 MB'], ['arc-1', '1.2 MB']];
demo($('#demo-clean'), async (wait) => {
  const root = $('#demo-clean');
  root._n = (root._n ?? -1) + 1;
  const [img, size] = CLEAN[root._n % CLEAN.length];
  $('.f-thumb .ph', root).src = pic(img);
  $('.f-info span', root).textContent = size;
  const tags = $$('.tag', root);
  const status = $('[data-fstatus]', root);
  const dl = $('[data-dl]', root);
  tags.forEach((t) => t.classList.remove('gone'));
  status.classList.add('wait');
  await wait(1200);
  await press(dl, wait);
  await wait(300);
  for (const t of tags) { t.classList.add('gone'); await wait(380); }
  await wait(250);
  status.classList.remove('wait');
  await wait(3200);
});

// ---- Closing line: each word lights as it reaches the reading line, then the platinum bar wipes in --------
(function closingLine() {
  const head = $('[data-words]');
  if (!head || reduce) return;
  const bar = $('[data-bar]', head);
  const first = head.querySelector('.cl:not([data-bar])');
  first.innerHTML = first.textContent.split(' ').map((w) => `<span class="w">${w}</span>`).join(' ');
  bar.classList.add('wipe');
  const words = $$('.w', first);
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const i = words.indexOf(e.target);
      seen.unobserve(e.target);
      setTimeout(() => {
        e.target.classList.add('lit');
        if (words.every((w) => w.classList.contains('lit'))) setTimeout(() => bar.classList.add('swept'), 220);
      }, i * 110);
    }
  }, { rootMargin: '0px 0px -30% 0px' });
  words.forEach((w) => seen.observe(w));
})();

// ---- Drop-downs: the editing styles, model lists, image styles and feature rows start closed and open on click, at
// every width (Christian, 2026-11-09: the lists made the page too long). Without JavaScript every list shows.
(function dropdowns() {
  const accs = $$('.acc');
  document.body.classList.add('acc-ready');
  const sync = (a) => {
    const open = a.classList.contains('open');
    $('.acc-btn', a).setAttribute('aria-expanded', String(open));
    $('.acc-panel', a).inert = !open;
  };
  for (const a of accs) {
    $('.acc-btn', a).addEventListener('click', () => { a.classList.toggle('open'); sync(a); });
    sync(a);
  }
})();

// ==== The 2026-11-09 rebuild: Sound familiar, Three steps, Who's making your ads ===========================
// Each pain card loops its own small scene while on screen. With reduced motion every card keeps the frame in index.html.

// 01 Prompting every one: a prompt types, Generate is pressed, the count goes up, and the next prompt starts.
const PROMPTS = [
  'UGC selfie, a woman holding the bottle in her kitchen',
  'same woman, now in her car, morning light',
  'close up of the spray on a nightstand, 3am',
  'husband asleep, the bottle on his pillow',
  'mirror selfie, holding it up, messy bathroom',
];
demo($('#pain-prompt'), async (wait) => {
  const root = $('#pain-prompt');
  const text = $('[data-ptext]', root);
  const box = text.parentElement;
  const gen = $('[data-pgen]', root);
  const n = $('[data-pn]', root);
  let count = 13;
  for (const p of PROMPTS) {
    n.textContent = String(++count);
    n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump');
    box.classList.add('typing');
    await type(text, p, wait, 24);
    box.classList.remove('typing');
    await wait(380);
    await press(gen, wait);
    await wait(700);
  }
  await wait(600);
});

// 03 Hours in the timeline: the playhead walks, each dead space is cut by hand, captions go on, the voice and the song
// land, and the clock keeps running. Then it starts over on the next ad.
demo($('#pain-time'), async (wait) => {
  const root = $('#pain-time');
  const dead = $$('.tk-v .d', root);
  const caps = $$('.tk-c i', root);
  const waves = $$('.tk-w', root);
  const head = $('.tm-head', root);
  const clock = $('[data-tclock]', root);
  const cap = $('[data-tcap]', root);
  const lines = ['I tried everything.', 'Nothing worked.', 'Then this.', 'Week 3.', 'No makeup.'];
  const lane = $('.tk-v', root);
  let mins = 14;
  const tick = (add) => { mins += add; clock.textContent = `${Math.floor(mins / 60) + 2}h ${String(mins % 60).padStart(2, '0')}m`; };
  const moveHead = (f) => {
    const l = lane.getBoundingClientRect(); const r = root.querySelector('.tm-tracks').getBoundingClientRect();
    head.style.left = `${l.left - r.left + l.width * f}px`;
  };
  dead.forEach((d) => d.classList.remove('cut'));
  caps.forEach((c) => c.classList.remove('on'));
  waves.forEach((w) => w.classList.remove('on'));
  cap.textContent = '';
  moveHead(0);
  await wait(500);
  for (const [i, d] of dead.entries()) {
    moveHead((i * 2 + 1.5) / 7);
    await wait(650);
    d.classList.add('cut');
    tick(7 + i * 3);
    await wait(500);
  }
  for (const [i, c] of caps.entries()) {
    moveHead((i + 0.6) / caps.length);
    c.classList.add('on');
    cap.textContent = lines[i]; cap.classList.remove('pop'); void cap.offsetWidth; cap.classList.add('pop');
    tick(6);
    await wait(620);
  }
  waves[0].classList.add('on'); tick(18); await wait(700);
  waves[1].classList.add('on'); tick(23); await wait(700);
  moveHead(1);
  await wait(2200);
});

// 04 Watching the bar: six renders crawl at their own pace and stall, and the count never seems to move.
demo($('#pain-wait'), async (wait) => {
  const root = $('#pain-wait');
  const tiles = $$('.wt', root);
  const st = $('.wt-st', root);
  const pct = tiles.map(() => Math.floor(Math.random() * 30));
  let done = 6;
  for (let step = 0; step < 14; step += 1) {
    tiles.forEach((t, i) => {
      if (Math.random() < 0.45) pct[i] = Math.min(97, pct[i] + Math.ceil(Math.random() * 9));
      $('span', t).textContent = `${pct[i]}%`;
      $('.bar i', t).style.transform = `scaleX(${Math.max(0.03, pct[i] / 100)})`;
    });
    if (step === 9) { done += 1; st.lastChild.textContent = `Generating ${done} of 40`; }
    await wait(700);
  }
  st.lastChild.textContent = 'Generating 6 of 40';
});

// 05 It all takes forever: the clock runs from 9 AM to 11 PM while the ad count crawls to 3.
demo($('#pain-day'), async (wait) => {
  const root = $('#pain-day');
  const clock = $('[data-dclock]', root);
  const fill = $('[data-dfill]', root);
  const done = $('[data-ddone]', root);
  const fmt = (m) => { const h = Math.floor(m / 60); const mm = String(m % 60).padStart(2, '0'); return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? 'AM' : 'PM'}`; };
  for (let m = 9 * 60; m <= 23 * 60; m += 10) {
    clock.textContent = fmt(m);
    fill.style.transform = `scaleX(${(m - 540) / 840})`;
    done.textContent = String(m >= 23 * 60 ? 3 : m >= 19 * 60 ? 2 : m >= 15 * 60 ? 1 : 0);
    await wait(55);
  }
  await wait(2600);
});

// Three steps: one line is asked, everything is made at once, the finished ads come out with captions.
demo($('#demo-steps'), async (wait) => {
  const root = $('#demo-steps');
  const apps = ['Claude', 'ChatGPT', 'Codex'];
  const asks = ['Make 20 UGC ads for my sleep spray.', 'Make 12 statics for my face serum, 4:5.', 'Make 10 drama ads for my posture brace.'];
  root._n = (root._n ?? -1) + 1;
  const k = root._n % apps.length;
  const say = $('[data-ssay]', root);
  const msg = say.parentElement;
  const tiles = $$('.mm-grid .tl', root);
  const ads = $$('.sa', root);
  const st = $('[data-sast]', root);
  $('[data-sapp]', root).textContent = apps[k];
  say.textContent = '';
  tiles.forEach(emptyTile);
  ads.forEach((a) => a.classList.add('wait'));
  st.classList.add('wait');
  await wait(400);
  msg.classList.add('typing');
  await type(say, asks[k], wait, 26);
  msg.classList.remove('typing');
  await wait(300);
  tiles.forEach((t, i) => making(t, 1500 + i * 40));
  await wait(1700);
  for (const t of tiles) { developed(t); await wait(60); }
  await wait(400);
  for (const a of ads) {
    a.classList.remove('wait');
    const c = $('.cap', a); c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
    await wait(260);
  }
  st.classList.remove('wait');
  await wait(3600);
});

// Who's making your ads: pick a role (click, or the arrow keys), see the tools they run and what changes for them.
(function whoTabs() {
  const tabs = $$('[data-who]');
  if (!tabs.length) return;
  const WHO = [
    { a: 'Makes a week of ads in one sitting.', b: 'Without hiring a team.', art: ['lg-claude', 'lg-gem', 'lg-bd', 'lg-eleven', 'lg-meta'] },
    { a: 'Tests 20 new angles a week.', b: 'Without waiting on creative.', art: ['lg-gpt', 'lg-bd', 'lg-kling', 'lg-gem', 'lg-meta'] },
    { a: 'Runs every client batch from one studio.', b: 'Without adding editors.', art: ['lg-claude', 'lg-gpt', 'lg-bd', 'lg-x', 'lg-meta'] },
    { a: 'Finishes 10 ads in the time 1 used to take.', b: 'Your AI does the cutting and the captions.', art: ['lg-claude', 'lg-eleven', 'lg-bd', 'lg-kling', 'lg-gem'] },
    { a: 'Turns every angle into finished ads.', b: 'Without opening a timeline.', art: ['lg-gpt', 'lg-claude', 'lg-gem', 'lg-x', 'lg-eleven'] },
  ];
  const panel = $('#who-panel');
  const art = $('[data-wart]');
  const a = $('[data-wa]');
  const b = $('[data-wb]');
  const show = (i, focus) => {
    tabs.forEach((t, j) => { t.setAttribute('aria-selected', String(i === j)); t.tabIndex = i === j ? 0 : -1; });
    panel.setAttribute('aria-labelledby', tabs[i].id);
    const w = WHO[i];
    art.innerHTML = w.art.map((id) => `<span><svg><use href="#${id}"/></svg></span>`).join('');
    a.textContent = w.a; b.textContent = w.b;
    for (const el of [art, a, b]) { el.classList.remove('who-in-anim'); void el.offsetWidth; el.classList.add('who-in-anim'); }
    if (focus) tabs[i].focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => { show(i); jelly(t, 0.6); });
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); show((i + d + tabs.length) % tabs.length, true); }
    });
  });
})();
