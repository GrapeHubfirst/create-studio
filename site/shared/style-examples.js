// The example clip on each ad style's card (memo _admin/memos/create_studio_style_examples.md, 2026-11-30): one 5 to
// 10 second clip of the look, muted, 720x1280, made in Create Studio for one product (Smooche), shown in the poster
// grid Christian picked (option A of the memo's mockup). This list is the one place they are named.
//
// The files live in R2 under style-examples/ (uploaded by hand like the tutorials, never in git): <id>.mp4, the clip,
// and <id>.jpg, its poster, for the ids in EDIT_STYLES. The Worker serves only the styles listed here, at
// /style-examples/<id>.mp4 and .jpg (worker/files.js serveStyleExample). To add or replace clips, put the files in one
// folder and run `node scripts/upload-style-examples.mjs <folder>`: it uploads each <id>.mp4 and <id>.jpg pair and
// raises that style's number below (so browsers and Cloudflare's cache fetch the new file); then test, commit and
// deploy. Other has no look of its own, so it never has a clip.
//
// While no style has a clip, the cards stay the text cards they were; once one has, the grid turns into posters and a
// style without a clip shows as a plain textured poster, still pickable (web/style-cards.js).
import { EDIT_STYLES } from './edit-spec.js';

export const STYLE_EXAMPLES = {
  'animation': 3,
  'hand-drawn': 3,
  '3d-explainer': 3,
  'authority': 3,
  'drama': 3,
  'podcast': 3,
  'singing': 3,
  'talking-head': 3,
  'ugc': 3,
  'voiceover-broll': 3,
  'vsl': 3,
  'organic': 3,
};

const listed = (id) => id !== 'other' && Number.isInteger(STYLE_EXAMPLES[id]) && EDIT_STYLES.some((s) => s.id === id);
export const EXAMPLE_IDS = Object.keys(STYLE_EXAMPLES).filter(listed);
export const exampleOf = (id) => (listed(id)
  ? { video: `/style-examples/${id}.mp4?v=${STYLE_EXAMPLES[id]}`, poster: `/style-examples/${id}.jpg?v=${STYLE_EXAMPLES[id]}` }
  : null);
export const hasExamples = () => EXAMPLE_IDS.length > 0;
