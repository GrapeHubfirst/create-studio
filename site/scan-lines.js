// The live lines while a store link is read (D-173; Christian: "so people know it isn't stuck"): a progress bar and one
// line per part of the reading, each appearing as its part starts and ticked once the next one does. Setup's brand card
// and the Brands tab both show it. The parts are real: Fill from link with ?progress=1 says each one as it starts
// (worker/brands.js linkLines). If no part has been heard for a while (an answer that could not stream), the lines move
// on by themselves at an honest pace, but the last one keeps turning until the reading is really done.
export const SCAN_STAGES = [
  { id: 'page', text: 'Opening your store…' },
  { id: 'product', text: 'Finding your main product…' },
  { id: 'copy', text: 'Scraping your copy…' },
  { id: 'brief', text: 'Writing your brand brief…' },
  { id: 'pictures', text: 'Scraping your pictures…' },
  { id: 'colors', text: 'Scraping your brand colors…' },
];
const STEP_MS = 2600; // how long a line waits for its part before the next line shows on its own

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const TICK = '<svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 7.4l2.6 2.6L11 4.6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// The lines' markup: the store's name, a bar and an empty list the lines come into. `host` is the person's own words.
export function scanHTML(host = '') {
  return `<div class="scan" role="status" aria-live="polite">
    <div class="scan-top"><span class="scan-spin" aria-hidden="true"></span><span class="scan-what">Reading <b translate="no">${esc(host)}</b></span></div>
    <div class="scan-bar" aria-hidden="true"><i></i></div>
    <ol class="scan-lines"></ol>
  </div>`;
}

// How far along the bar is with `at` lines shown (the last of them still running), or 1 when done.
export const scanShare = (at, done = false) => (done ? 1 : Math.min(0.95, Math.max(0.04, (at - 0.5) / SCAN_STAGES.length)));

export class ScanLines {
  constructor(root) {
    this.root = root;
    this.at = 0;        // lines shown
    this.timer = null;
    this.done = false;
  }

  q(s) { return this.root?.querySelector(s); }

  // Draws the lines again into a fresh copy of the markup (the page was redrawn while the reading went on).
  attach(root) {
    this.root = root;
    const n = this.at;
    this.at = 0;
    this.show(n);
    if (this.done) this.root?.querySelector('.scan')?.classList.add('done');
  }

  start(root = this.root) { this.root = root; this.show(1); this.wait(); }

  // A part the Worker said has started.
  stage(id) {
    const i = SCAN_STAGES.findIndex((s) => s.id === id);
    if (i < 0 || this.done) return;
    if (i + 1 > this.at) this.show(i + 1);
    this.wait();
  }

  // The next line on its own, never past the last one, which waits for the real end.
  wait() {
    clearTimeout(this.timer);
    if (this.done || this.at >= SCAN_STAGES.length) return;
    this.timer = setTimeout(() => { this.show(this.at + 1); this.wait(); }, STEP_MS);
  }

  show(n) {
    const list = this.q('.scan-lines');
    if (!list) return;
    while (this.at < n) {
      const s = SCAN_STAGES[this.at];
      const li = document.createElement('li');
      li.dataset.stage = s.id;
      li.innerHTML = `<span class="scan-dot" aria-hidden="true">${TICK}</span><span>${s.text}</span>`;
      list.append(li);
      this.at += 1;
    }
    [...list.children].forEach((li, i) => li.classList.toggle('ok', this.done || i < this.at - 1));
    const bar = this.q('.scan-bar i');
    if (bar) bar.style.transform = `scaleX(${scanShare(this.at, this.done)})`;
  }

  // The reading is done: every line ticked and the bar full.
  finish() {
    clearTimeout(this.timer);
    this.done = true;
    this.root?.querySelector('.scan')?.classList.add('done');
    this.show(SCAN_STAGES.length);
  }

  stop() { clearTimeout(this.timer); this.timer = null; }
}
