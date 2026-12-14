// The tutorial videos (2026-11-19, Christian: "a glass UI container with an X in the top left ... telling them that
// this is the tutorial and they can watch it"). One glass pop-up plays a tab's video; the same pop-up lists every video
// for Tutorial videos in the account menu. Watch tutorial in the page header plays the open tab's video. web/tour.js
// opened a tab's video by itself the first time until D-173 (AUTO_VIDEOS in web/shared/tutorial-videos.js). The list of videos is web/shared/tutorial-videos.js.
import { VIDEOS, SETUP_VIDEO_ON, videoSrc, posterSrc } from './shared/tutorial-videos.js';

const X_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
const PLAY_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';

export class Tutorials {
  constructor({ onClose = () => {} } = {}) {
    this.onClose = onClose;
    const back = Object.assign(document.createElement('div'), { className: 'modal-backdrop tut-back', id: 'tut-modal', hidden: true });
    back.innerHTML = `<div class="tut" role="dialog" aria-modal="true" aria-labelledby="tut-title" aria-describedby="tut-text">
        <button type="button" class="tut-x" id="tut-x" aria-label="Close">${X_ICON}</button>
        <div class="tut-head">
          <span class="caps tut-kicker" id="tut-kicker">Tutorial</span>
          <h2 id="tut-title"></h2>
          <p id="tut-text"></p>
          <button type="button" class="link-btn tut-back-btn" id="tut-all" hidden>‹ All tutorial videos</button>
        </div>
        <div class="tut-frame" id="tut-frame"><video id="tut-video" controls playsinline preload="metadata"></video></div>
        <div class="tut-list" id="tut-list" hidden></div>
      </div>`;
    document.body.append(back);
    this.root = back;
    this.video = back.querySelector('#tut-video');
    back.querySelector('#tut-x').addEventListener('click', () => this.close());
    back.querySelector('#tut-all').addEventListener('click', () => this.list());
    back.addEventListener('click', (e) => { if (e.target === back) this.close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !back.hidden) { e.preventDefault(); this.close(); } });
  }

  // A tab with its own video (the setup video lives on the setup's first page instead).
  has(tab) { return tab !== 'setup' && Boolean(VIDEOS[tab]); }

  // Play one tab's video. fromList shows the way back to the list of all of them.
  open(tab, { fromList = false } = {}) {
    const v = VIDEOS[tab];
    if (!v) return;
    const q = (s) => this.root.querySelector(s);
    q('#tut-kicker').textContent = 'Tutorial';
    q('#tut-title').textContent = tab === 'setup' ? 'Getting started' : `The ${v.title} tab`;
    q('#tut-text').textContent = tab === 'setup'
      ? 'This video walks through the whole setup: your KIE key, then connecting your AI. Watch it whenever you like.'
      : `This is the tutorial for the ${v.title} tab. Watch it to see how everything here works. You can play it again anytime with Watch tutorial at the top of this tab.`;
    q('#tut-all').hidden = !fromList;
    q('#tut-list').hidden = true;
    q('#tut-frame').hidden = false;
    if (this.video.dataset.tab !== tab) {
      this.video.dataset.tab = tab;
      this.video.poster = posterSrc(v);
      this.video.src = videoSrc(v);
    }
    this.show();
  }

  // Tutorial videos in the account menu: every video, each opening in this same pop-up.
  list() {
    this.stop();
    const q = (s) => this.root.querySelector(s);
    q('#tut-kicker').textContent = 'Tutorials';
    q('#tut-title').textContent = 'Tutorial videos';
    q('#tut-text').textContent = 'A short video for each part of Rendr. Pick one to watch.';
    q('#tut-all').hidden = true;
    q('#tut-frame').hidden = true;
    const list = q('#tut-list');
    list.innerHTML = Object.entries(VIDEOS).filter(([tab]) => tab !== 'setup' || SETUP_VIDEO_ON).map(([tab, v]) => `<button type="button" class="tut-card" data-tab="${tab}">
        <span class="tut-thumb"><img src="${posterSrc(v)}" alt="" loading="lazy"><span class="tut-play">${PLAY_ICON}</span></span>
        <span class="tut-name">${v.title}</span></button>`).join('');
    list.querySelectorAll('.tut-card').forEach((b) => b.addEventListener('click', () => this.open(b.dataset.tab, { fromList: true })));
    list.hidden = false;
    this.show();
  }

  show() {
    if (!this.root.hidden) return;
    this.lastFocus = document.activeElement;
    this.root.hidden = false;
    this.root.querySelector('#tut-x').focus({ preventScroll: true });
  }

  stop() { if (!this.video.paused) this.video.pause(); }

  close() {
    if (this.root.hidden) return;
    this.stop();
    this.root.hidden = true;
    this.lastFocus?.focus?.({ preventScroll: true });
    this.onClose();
  }

  get isOpen() { return !this.root.hidden; }
}
