// What the Plan tab's "Write my script for me" box and its Worker (worker/script-writer.js) both hold to (D-330, D-331):
// the lengths on offer, the bounds of a custom length, and how much a product description may say. One file, so the box
// and the route can never disagree.

// The three quick lengths in seconds, the one picked when none is, and the bounds of a Custom length (seconds).
export const SCRIPT_SECONDS = [15, 30, 60];
export const SCRIPT_SECONDS_DEFAULT = 30;
export const SCRIPT_SECONDS_MIN = 5;
export const SCRIPT_SECONDS_MAX = 180;
// A product described in words when no brand is picked: at least a few words, at most this many characters.
export const SCRIPT_DESCRIPTION_MIN_WORDS = 3;
export const SCRIPT_DESCRIPTION_CHARS = 600;

// A length as a whole number of seconds inside the bounds, or null.
export function scriptSeconds(v) {
  if (v === '' || v == null || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= SCRIPT_SECONDS_MIN && n <= SCRIPT_SECONDS_MAX ? n : null;
}

// A description as it is kept: spaces tidied, cut to the longest allowed. Whether it has enough words is wordCount's.
export const tidyDescription = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, SCRIPT_DESCRIPTION_CHARS) : '');
export const wordCount = (v) => (String(v || '').trim().match(/\S+/g) || []).length;
export const describedEnough = (v) => wordCount(v) >= SCRIPT_DESCRIPTION_MIN_WORDS;
