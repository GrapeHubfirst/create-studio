// The tutorial: a spotlight on one thing, a small box that explains it, Next and Skip. It runs once per tab per person,
// after the setup wizard, and each part waits until its screen is open (web/shared/tour-steps.js). The seen state is on
// the account, so it follows a person across devices. If that read fails, there is simply no tutorial.
import { api } from './api.js';
import { TOUR, unseenParts } from './shared/tour-steps.js';
import { videoPart, AUTO_VIDEOS } from './shared/tutorial-videos.js';

const POLL_MS = 600;
const WAIT_MS = 2400;   // how long a step behind a click waits for its screen before it is skipped
const PAD = 8;

const visible = (sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
};
const targetsOf = (step) => [].concat(step.target).map(visible);

export class Tour {
  // canStart says whether nothing is in the way: the setup wizard, a modal or the viewer. currentTab is the open tab.
  // videos (web/tutorials.js) plays a tab's tutorial video, which comes before that tab's text walkthrough.
  constructor({ currentTab, canStart, videos = null }) {
    Object.assign(this, { currentTab, canStart, videos });
    this.seen = null;              // null until the account's state has loaded
    this.run = null;               // {tab, part, steps, first, total, at}
    this.build();
    window.addEventListener('resize', () => this.place());
    document.addEventListener('scroll', () => this.place(), { capture: true, passive: true });
    document.addEventListener('keydown', (e) => this.key(e));
  }

  build() {
    const shade = Object.assign(document.createElement('div'), { className: 'tour', hidden: true });
    shade.innerHTML = `<div class="tour-spot" aria-hidden="true"></div>
      <div class="tour-box" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
        <div class="tour-count caps" id="tour-count"></div>
        <strong id="tour-title"></strong>
        <p id="tour-text"></p>
        <div class="tour-actions"><button type="button" class="link-btn" id="tour-skip">Skip</button><button type="button" class="pill-btn primary" id="tour-next">Next</button></div>
      </div>`;
    document.body.append(shade);
    this.root = shade;
    this.spot = shade.querySelector('.tour-spot');
    this.box = shade.querySelector('.tour-box');
    shade.querySelector('#tour-next').addEventListener('click', () => this.next());
    shade.querySelector('#tour-skip').addEventListener('click', () => this.skip());
  }

  // Called once the person's role is known: only then do we know which tabs they have.
  async start() {
    try { this.seen = (await api('GET', '/api/tour')).seen || {}; } catch { return; }
    this.timer = setInterval(() => this.poll(), POLL_MS);
    this.poll();
  }

  // Every half second: look again for a step that is waiting for its screen, or start the next part once its screen is open.
  poll() {
    if (document.hidden || !this.seen) return;
    if (this.run) { if (this.root.hidden) this.show(); return; }
    if (!this.canStart()) return;
    const tab = this.currentTab();
    // A tab's video opens first, once per person, while AUTO_VIDEOS is on; its pop-up is a modal, so the text
    // walkthrough waits until it closes. With it off (D-173) only the walkthrough opens by itself.
    if (AUTO_VIDEOS && this.videos?.has(tab) && !this.seen[videoPart(tab)]) {
      this.seen[videoPart(tab)] = true;
      api('POST', '/api/tour/seen', { parts: [videoPart(tab)] }).catch(() => {});
      this.videos.open(tab);
      return;
    }
    const [next] = unseenParts(tab, this.seen).filter((p) => targetsOf(p.steps[0]).some(Boolean));
    if (next) { this.run = { ...next, tab, at: 0 }; this.show(); }
  }

  show() {
    const r = this.run;
    const { steps, at, first, total } = r;
    const step = steps[at];
    if (step.before && !this.fired?.has(at)) {
      (this.fired ||= new Set()).add(at);
      document.dispatchEvent(new CustomEvent('cs:tour', { detail: step.before }));
    }
    const els = targetsOf(step).filter(Boolean);
    if (!els.length) {
      this.root.hidden = true;
      // A step behind a click (`before`) gets a moment while the page opens its screen. Any other step with nothing on
      // screen is skipped, and so is one whose screen never came, so a run never sits hidden and blocks the rest.
      r.since ||= Date.now();
      if (step.before && Date.now() - r.since < WAIT_MS) return;
      r.since = 0;
      if (at < steps.length - 1) { r.at += 1; this.show(); } else this.done([r.part]);
      return;
    }
    r.since = 0;
    this.root.hidden = false;
    this.root.querySelector('#tour-count').textContent = `Step ${first + at + 1} of ${total}`;
    this.root.querySelector('#tour-title').textContent = step.title;
    this.root.querySelector('#tour-text').textContent = step.text;
    const lastOverall = first + at + 1 === total;
    const lastHere = at === steps.length - 1;
    this.root.querySelector('#tour-next').textContent = lastOverall ? 'Done' : lastHere ? 'Got it' : 'Next';
    els[0].scrollIntoView({ block: 'center', inline: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    this.place();
    setTimeout(() => this.place(), 320);          // after a smooth scroll settles
    this.root.querySelector('#tour-next').focus({ preventScroll: true });
  }

  // The spotlight around the target, and the box beside it. On phones the CSS holds the box at the bottom of the screen.
  place() {
    if (!this.run || this.root.hidden) return;
    const els = targetsOf(this.run.steps[this.run.at]).filter(Boolean);
    if (!els.length) return;
    const rects = els.map((e) => e.getBoundingClientRect());
    const left = Math.min(...rects.map((r) => r.left)) - PAD;
    const top = Math.min(...rects.map((r) => r.top)) - PAD;
    const right = Math.max(...rects.map((r) => r.right)) + PAD;
    const bottom = Math.max(...rects.map((r) => r.bottom)) + PAD;
    Object.assign(this.spot.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    if (innerWidth <= 860) { this.box.style.left = this.box.style.top = ''; return; }
    const b = this.box.getBoundingClientRect();
    const below = bottom + 14 + b.height < innerHeight;
    const y = below ? bottom + 14 : Math.max(14, top - b.height - 14);
    const x = Math.min(innerWidth - b.width - 14, Math.max(14, left));
    Object.assign(this.box.style, { left: `${x}px`, top: `${y}px` });
  }

  next() {
    const r = this.run;
    if (!r) return;
    if (r.at < r.steps.length - 1) { r.at += 1; this.show(); return; }
    this.done([r.part]);
  }

  // Skip closes this tab's tutorial, every part of it, so a skipped tab doesn't come back when its next screen opens.
  skip() {
    const r = this.run;
    if (r) this.done(unseenParts(r.tab, this.seen).map((p) => p.part));
  }

  // One call for all the parts, so two writes can't overwrite each other.
  done(parts) {
    for (const p of parts) this.seen[p] = true;
    this.run = null;
    this.fired = null;
    this.root.hidden = true;
    document.dispatchEvent(new CustomEvent('cs:tour', { detail: 'end' }));
    api('POST', '/api/tour/seen', { parts }).catch(() => {});
  }

  key(e) {
    if (!this.run || this.root.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); this.skip(); return; }
    if (e.key !== 'Tab') return;
    const a = this.root.querySelector('#tour-skip'); const b = this.root.querySelector('#tour-next');
    e.preventDefault();
    (document.activeElement === a ? b : a).focus();
  }

  // Show tutorial in the account menu: forget everything and start from the tab that has one.
  async replay() {
    await api('POST', '/api/tour/reset');
    // The videos already watched stay watched (the Worker keeps them too): this replays the text walkthrough only.
    this.seen = Object.fromEntries(Object.entries(this.seen || {}).filter(([k]) => k.startsWith('video-')));
    this.run = null;
    this.fired = null;
    this.root.hidden = true;
    if (!this.timer) { this.timer = setInterval(() => this.poll(), POLL_MS); }
    this.poll();
  }

  static has(tab) { return Boolean(TOUR[tab]); }
}
