// "What do you want made?" in the Video Editing tab (Christian 2026-11-15, after a customer said he did not know what to
// type there once his UGC ad was planned): the request is optional, a project sent from a Plan page starts with the
// plan's own request, and tap-to-add phrases write common asks into the box. No DOM here, so the tests import it.
import { LIMITS } from './edit-spec.js';

// Each tap writes its sentence into the box, a second tap takes it out.
export const NOTE_ADDS = [
  ['One ad per hook', 'Make one ad per hook.'],
  ['Product in the last 3 seconds', 'Show the product for the last 3 seconds.'],
  ['Hook text on the first 3 seconds', 'Put hook text on the first 3 seconds.'],
  ['Song quiet underneath', 'Play the song quietly underneath.'],
  ['Under 30 seconds', 'Keep each ad under 30 seconds.'],
];

// The request a project sent from a Plan page starts with, so the person can press Make ads and nothing else.
export function planNote(plan) {
  const n = Number(plan?.hooks) || 1;
  return n > 1
    ? `Make ${n} ads from my plan "${plan.name}", one for each hook, cut the way the plan lays it out.`
    : `Make the ad from my plan "${plan.name}", cut the way the plan lays it out.`;
}

// Takes a tap-to-add sentence out of the request, or puts it at the end.
export function toggleLine(note, line) {
  if (note.includes(line)) return note.replace(line, '').replace(/[ \t]{2,}/g, ' ').trim();
  const kept = note.trim();
  return `${kept}${kept ? ' ' : ''}${line}`.slice(0, LIMITS.noteChars);
}
