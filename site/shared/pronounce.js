// Pronunciations (D-155, D-170): a person's own list of words and how each one is said, e.g. melatonin as
// mel-uh-TOH-nin. Every ElevenLabs voiceover they make is read from its text with these words respelled
// (worker/elevenlabs.js runElevenTask), and every clip a video model speaks, and every song from their own lyrics, is
// sent with a pronunciation guide (web/shared/pronounce-guide.js, added in worker/submit.js, the one place KIE and
// KIE jobs are sent). The script, the captions and the prompt saved on the job keep the real spelling. The list is kept as one
// app_settings row per person (worker/pronounce.js). Pure, so the Worker, the page and the tests share it.
import { MODELS } from './models.js';

// The refusals below spell these numbers out, so the translator matches them; change both together.
export const PRONOUNCE_LIMITS = { words: 200, wordChars: 60, sayChars: 120 };

const ESCAPE = /[.*+?^${}()|[\]\\]/g;
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// A word typed in capitals only (ROAS, US, CBD) is an acronym: it matches only in capitals, so "us" in a sentence is
// never read as the country. Any other word matches whatever its case (Melatonin at the start of a line too).
const isAcronym = (w) => /\p{Lu}/u.test(w) && !/\p{Ll}/u.test(w);
const same = (a, b) => (isAcronym(a) ? a === b : a.toLowerCase() === b.toLowerCase());

// The list as it is saved: {words: [{word, say}]}, or {error} with one plain sentence. Rows left empty are dropped.
export function cleanPronunciations(list) {
  if (!Array.isArray(list)) return { error: 'The list of words could not be read. Try again' };
  const words = [];
  for (const x of list) {
    if (x === null || typeof x !== 'object') return { error: 'The list of words could not be read. Try again' };
    const word = squash(x.word);
    const say = squash(x.say);
    if (!word && !say) continue;
    if (!word) return { error: `Add the word that is said as ${say.slice(0, 40)}` };
    if (!say) return { error: `Add how to say ${word.slice(0, 40)}` };
    if (word.length > PRONOUNCE_LIMITS.wordChars) return { error: 'Keep each word under 60 characters' };
    if (say.length > PRONOUNCE_LIMITS.sayChars) return { error: 'Keep each way to say it under 120 characters' };
    if (!/[\p{L}\p{N}]/u.test(word)) return { error: 'Each word needs at least one letter or number' };
    if (words.some((w) => w.word.toLowerCase() === word.toLowerCase())) return { error: `${word.slice(0, 40)} is on the list twice` };
    words.push({ word, say });
  }
  if (words.length > PRONOUNCE_LIMITS.words) return { error: 'Keep the list to 200 words' };
  return { words };
}

// The text with each listed word swapped for how it is said. Whole words only (melatonin, not melatonins), the
// longest first so "ROAS target" wins over "ROAS", in one pass so a respelling is never respelled again.
export function applyPronunciations(text, words) {
  const s = String(text ?? '');
  const list = (Array.isArray(words) ? words : [])
    .filter((w) => w && typeof w.word === 'string' && typeof w.say === 'string' && w.word.trim() && w.say.trim())
    .sort((a, b) => b.word.length - a.word.length);
  if (!s || !list.length) return s;
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list.map((w) => w.word.trim().replace(ESCAPE, '\\$&')).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  return s.replace(re, (m) => list.find((w) => same(w.word.trim(), m))?.say.trim() ?? m);
}

// What a voiceover model is sent: the respelled text, unless respelling pushes it past the model's limit, when the
// real text goes as it is (it was checked against that limit when the job was made).
export function voiceText(text, words, maxChars = Infinity) {
  const said = applyPronunciations(text, words);
  return said.length <= maxChars ? said : String(text ?? '');
}

// ---- The listed words a text says (D-170): what the page underlines and the guide names --------------------

export const validWords = (words) => (Array.isArray(words) ? words : [])
  .filter((w) => w && typeof w.word === 'string' && typeof w.say === 'string' && w.word.trim() && w.say.trim());

// The listed words the text says, each once, in the list's order: [{word, say}]. The same matching as the respelling
// (whole words, a word in capitals only in capitals), so what the page underlines is exactly what is guided.
export function wordsIn(text, words) {
  const s = String(text ?? '');
  const list = validWords(words);
  if (!s || !list.length) return [];
  return list.filter((w) => {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${w.word.trim().replace(ESCAPE, '\\$&')}(?![\\p{L}\\p{N}_])`, 'giu');
    return [...s.matchAll(re)].some((m) => same(w.word.trim(), m[0]));
  }).map((w) => ({ word: w.word.trim(), say: w.say.trim() }));
}
