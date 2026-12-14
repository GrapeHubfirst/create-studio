// The Organic tab's shared rules (PRD create-studio-organic-tab §5, §9.2): the hook kinds a person picks from, the
// endings, page 1's answers and the shape of an organic plan. The page, the Worker and the tests read the same lists,
// so no Node-only APIs. The hook kinds come from 45 viral organic product videos Christian picked (2026-11-26,
// direct-response/video-scripts/organic-viral/organic_viral_formula.md in his workspace); the recipe the AI follows
// (get_edit_recipe 'organic') names the same ids.

export const isOrganic = (row) => row?.kind === 'organic';

// What the viewer sees in the first second and a half. Each line is under 100 characters, plain words, no dashes.
export const HOOK_KINDS = [
  { id: 'fail', title: 'The fail', line: 'Someone does it the old way and it goes wrong, like a fall into the Christmas tree.' },
  { id: 'store_find', title: 'The store find', line: "A shopper's jaw drops, grins or laughs at the product on a store shelf." },
  { id: 'scramble', title: 'The scramble', line: 'Shoppers fight over the last boxes.' },
  { id: 'mystery_reveal', title: 'The mystery reveal', line: 'A bag, cloth, box or plastic comes off to show the product.' },
  { id: 'mystery_device', title: 'The mystery device', line: 'An unknown gadget is set down and switched on, and the effect appears.' },
  { id: 'prototype', title: 'The prototype fail', line: 'A cheap homemade version breaks, then the real product shows up.' },
  { id: 'throw', title: 'The throw', line: 'The box gets tossed straight at the camera.' },
  { id: 'misdirection', title: 'The misdirection', line: 'Shown from behind or hidden, then the turn reveals the product.' },
  { id: 'at_work', title: 'The weird thing at work', line: 'Someone uses the product at work while people stare.' },
  { id: 'mini_twin', title: 'The mini twin', line: 'A small copy sits in front of the real thing, then gets uncovered.' },
  { id: 'fake_collab', title: 'The fake collab', line: 'The product shown as a collab between a luxury brand and a cheap one.' },
  { id: 'problem', title: 'The problem', line: 'The pain happens on camera, like the cat wrecking the tree.' },
];
export const HOOK_IDS = HOOK_KINDS.map((k) => k.id);

// How the video ends: "Comment WORD if you want one", "Link in bio", or no CTA (the video loops). null lets the AI pick.
export const CTA_KINDS = ['comment', 'link', 'none'];

// The moments of an organic video, in order. Every hook row is a hook; the body has exactly one payoff.
export const BEATS = ['hook', 'turn', 'demo', 'payoff', 'proof', 'cta'];

export const ORGANIC_LIMITS = {
  hookKinds: 3, ctaWord: 20, hooksDefault: 3,
  songs: 3, songTitle: 80, songWhy: 200, songDrop: 120,
  shotMin: 2, shotMax: 8, adMin: 8, adMax: 20, bodyMin: 3, bodyMax: 8,
};

export class OrganicError extends Error {}
const bad = (msg) => { throw new OrganicError(msg); };

// The answers page 1 holds (local: what the person last picked, saved or not) laid over a view from the server
// (2026-12-02). Each save sends the whole object, and every reply (an earlier save's, the 5-second poll's) carries
// what the server had when it answered, so without this a reply to a quick hook pick wiped "Comment a word" before
// its word was typed, and the ending saved with no call to action. Until the plan is made. Changes the view in place.
export function keepOrganicAnswers(view, local) {
  if (!local || !view?.plan || !isOrganic(view.plan) || view.plan.plan_at) return view;
  view.plan.organic = { ...(view.plan.organic || {}), ...local };
  return view;
}

// Page 1's answers, as the page sends them (the whole object each time). Returns the clean object or throws an
// OrganicError in plain words.
export function checkOrganicAnswers(o, hooks) {
  if (o == null || typeof o !== 'object' || Array.isArray(o)) bad('The organic answers must be an object');
  const n = Number(hooks) || 1;
  const kinds = o.hook_kinds == null ? [] : o.hook_kinds;
  if (!Array.isArray(kinds)) bad('hook_kinds must be a list of hook kind ids');
  const unknown = kinds.find((k) => !HOOK_IDS.includes(k));
  if (unknown !== undefined) bad(`${String(unknown).slice(0, 40)} is not a hook kind. Pick from: ${HOOK_IDS.join(', ')}`);
  if (new Set(kinds).size !== kinds.length) bad('Each hook kind can be picked once');
  if (kinds.length > ORGANIC_LIMITS.hookKinds) bad(`Pick up to ${ORGANIC_LIMITS.hookKinds} hook kinds`);
  if (kinds.length > n) bad(`Pick up to ${n} hook kinds, one per hook`);
  const cta = o.cta ?? null;
  if (cta !== null && !CTA_KINDS.includes(cta)) bad('The ending must be comment, link, none, or empty to let the AI pick');
  let word = typeof o.cta_word === 'string' ? o.cta_word.trim() : '';
  if (cta === 'comment') {
    if (!new RegExp(`^[A-Za-z0-9]{1,${ORGANIC_LIMITS.ctaWord}}$`).test(word)) bad(`Type the word people comment: one word of letters or numbers, up to ${ORGANIC_LIMITS.ctaWord}`);
  } else word = '';
  return { hook_kinds: [...kinds], cta, cta_word: word };
}

const str = (v, max, what, min = 1) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min) bad(`${what} is missing`);
  if (s.length > max) bad(`${what} is longer than ${max} characters`);
  return s;
};

// The organic shape on top of the plan readPlan has already checked (p has voice, sets, frames, shots with beat,
// broll). raw is the plan as sent, for its songs. Returns the clean songs, or throws an OrganicError.
export function organicShape(p, raw, hooks) {
  const L = ORGANIC_LIMITS;
  const n = Number(hooks) || 1;
  if (p.voice.kind !== 'in_clip') bad('An organic video has no voiceover or song track: send voice.kind "in_clip" with no parts. Songs go in songs');
  if (p.sets.length) bad('An organic video has no sets');
  if (p.broll.length) bad('An organic video has no B-roll rows: put every clip in shots');
  const hookRows = p.shots.filter((s) => /^H\d+$/.test(s.key));
  const body = p.shots.filter((s) => !/^H\d+$/.test(s.key));
  const want = Array.from({ length: n }, (_, i) => `H${i + 1}`);
  if (hookRows.length !== n || want.some((k) => !hookRows.some((s) => s.key === k))) bad(`This video has ${n} ${n === 1 ? 'hook' : 'hooks'}, so its plan has exactly the hook rows ${want.join(', ')}`);
  for (const s of p.shots) {
    if (!BEATS.includes(s.beat)) bad(`Shot ${s.key} needs its beat: one of ${BEATS.join(', ')}`);
    if (s.seconds < L.shotMin || s.seconds > L.shotMax) bad(`Shot ${s.key} is ${s.seconds} seconds. Each shot of an organic video is ${L.shotMin} to ${L.shotMax} seconds`);
  }
  const notHook = hookRows.find((s) => s.beat !== 'hook');
  if (notHook) bad(`Shot ${notHook.key} opens the video, so its beat is hook`);
  const hookInBody = body.find((s) => s.beat === 'hook');
  if (hookInBody) bad(`Shot ${hookInBody.key} is not a hook row, so its beat can't be hook. Hooks are H1 to H${n}`);
  if (body.length < L.bodyMin || body.length > L.bodyMax) bad(`After the hook an organic video has ${L.bodyMin} to ${L.bodyMax} shots: the turn, the demo steps, the payoff, then any proof or CTA`);
  const payoffs = body.filter((s) => s.beat === 'payoff').length;
  if (payoffs !== 1) bad('The body needs exactly one payoff shot, the moment the song drops');
  const bodySeconds = body.reduce((t, s) => t + s.seconds, 0);
  for (const h of hookRows) {
    const total = h.seconds + bodySeconds;
    if (total < L.adMin || total > L.adMax) bad(`With ${h.key} the video runs ${total} seconds. Each video is ${L.adMin} to ${L.adMax} seconds`);
  }
  const songs = Array.isArray(raw?.songs) ? raw.songs : null;
  if (!songs || songs.length < 1 || songs.length > L.songs) bad(`Recommend 1 to ${L.songs} songs in songs`);
  return songs.map((s, i) => {
    if (s == null || typeof s !== 'object' || Array.isArray(s)) bad(`Song ${i + 1} must be {title, artist, why, drop}`);
    return {
      title: str(s.title, L.songTitle, `The title of song ${i + 1}`),
      artist: str(s.artist, L.songTitle, `The artist of song ${i + 1}`),
      why: str(s.why, L.songWhy, `Why song ${i + 1} fits`, 0),
      drop: str(s.drop, L.songDrop, `Where song ${i + 1} drops (the lyric)`),
    };
  });
}
