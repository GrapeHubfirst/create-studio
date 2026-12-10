// The tutorial videos (2026-11-19, Christian): one per tab, filmed on a customer account with the made-up brand Lull.
// The files live in R2 under tutorials/ (uploaded by hand, never in git: they are 3 to 48 MB) and the Worker serves
// them at /tutorials/<file>.mp4 with a poster at /tutorials/<file>.jpg. Bump VERSION when a file is replaced, so
// browsers and Cloudflare's cache fetch the new one. Each tab's video opens by itself once per person (remembered in
// profiles.tour_seen as video-<tab>), before that tab's text walkthrough; setup shows the Getting started one.
export const VERSION = 1;

export const VIDEOS = {
  setup: { title: 'Getting started', file: '01-getting-started' },
  image: { title: 'Image', file: '02-image' },
  video: { title: 'Video', file: '03-video' },
  plan: { title: 'Plan', file: '04-plan' },
  edit: { title: 'Video Editing', file: '05-video-editing' },
  swipe: { title: 'Swipe', file: '06-swipe' },
  brands: { title: 'Brands', file: '07-brands' },
};

export const TUTORIAL_FILES = Object.values(VIDEOS).map((v) => v.file);
export const videoPart = (tab) => `video-${tab}`;
// The setup video has no part: it sits on the setup's first page instead of opening by itself.
export const VIDEO_PARTS = Object.keys(VIDEOS).filter((t) => t !== 'setup').map(videoPart);
export const videoSrc = (v) => `/tutorials/${v.file}.mp4?v=${VERSION}`;
export const posterSrc = (v) => `/tutorials/${v.file}.jpg?v=${VERSION}`;
