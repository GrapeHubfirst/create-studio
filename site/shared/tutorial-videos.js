// The tutorial videos (2026-11-19, Christian): one per tab, filmed on a customer account with the made-up brand Lull.
// The files live in R2 under tutorials/ (uploaded by hand, never in git: they are 3 to 48 MB) and the Worker serves
// them at /tutorials/<file>.mp4 with a poster at /tutorials/<file>.jpg. Bump VERSION when a file is replaced, so
// browsers and Cloudflare's cache fetch the new one. Setup's Key step plays the key videos below.
export const VERSION = 2;
// Whether a tab's video opens by itself the first time a person opens that tab (remembered in profiles.tour_seen as
// video-<tab>), before its text walkthrough. Off since D-173 (Christian, 2026-12-02: after "Yes, make my video ad" the
// Image video, then the Plan video, then the walkthrough opened; he wants only the walkthrough "right now"). Watch
// tutorial and Tutorial videos still play every video.
export const AUTO_VIDEOS = false;
// The Getting started video is on again (2026-11-30): the 53 s walkthrough filmed by Christian (the key blurred). It was
// off from 2026-11-28 because the old one showed a KIE key. Off hides it on setup's first page
// and in Tutorial videos.
export const SETUP_VIDEO_ON = true;

export const VIDEOS = {
  setup: { title: 'Getting started', file: '01-getting-started' },
  image: { title: 'Image', file: '02-image' },
  video: { title: 'Video', file: '03-video' },
  plan: { title: 'Plan', file: '04-plan' },
  edit: { title: 'Video Editing', file: '05-video-editing' },
  swipe: { title: 'Swipe', file: '06-swipe' },
  brands: { title: 'Brands', file: '07-brands' },
};

// The key videos on setup's Key step, one per engine tab (D-169): how to make that engine's key and paste it. They are
// not tab videos and have no seen part. Swapping a file is its one line below (the files live in R2 under tutorials/
// like the others). A video with `on: false` is not in R2 yet: its tab shows no player at all, and the Worker does not
// serve its name, until its file is uploaded and `on` is set to true.
export const KEY_VIDEOS = {
  // No KIE key video yet (the old one was overwritten in R2 on 2026-12-01): upload tutorials/10-kie-key-only.mp4 and
  // .jpg, then set on: true.
  kie: { title: 'Your KIE key', file: '10-kie-key-only', on: false },
};
// The ad beside setup's "Want video ads too?" (D-173): a Realistic UGC video ad made for Smooche, the blonde woman,
// cut to its first 20 seconds, muted, 540x960 and 1.8 MB for the web. A new name in R2 under tutorials/, never one
// already there.
export const SETUP_AD_VIDEO = { file: '11-smooche-ugc-blonde' };
export const TUTORIAL_FILES = [...Object.values(VIDEOS), ...Object.values(KEY_VIDEOS).filter((v) => v.on), SETUP_AD_VIDEO].map((v) => v.file);
export const videoPart = (tab) => `video-${tab}`;
// The setup video has no part: it sits on the setup's first page instead of opening by itself.
export const VIDEO_PARTS = Object.keys(VIDEOS).filter((t) => t !== 'setup').map(videoPart);
export const videoSrc = (v) => `/tutorials/${v.file}.mp4?v=${VERSION}`;
export const posterSrc = (v) => `/tutorials/${v.file}.jpg?v=${VERSION}`;
