// Ultra-Realistic UGC: the prompts the video models get (worker/ugc.js). Model text, so the site translator skips this
// file (scripts/i18n-harvest.mjs SKIP_FILES); the rules and the words people read are in ugc-spec.js.

// What the prompt calls the product when the script gives no description.
export const UGC_DEFAULT_PRODUCT = 'the product in Image1';

// The course's face swap prompt (lesson 2, 22:10), on Seedance 2.5's edit of the real clip.
export const UGC_SWAP_PROMPT = 'Swap the face on @Video1 with the face and hair color of @Image1. Keep everything else in @Video1 exactly the same: the same clothes, room, light, camera, body, hand gestures, movements, timing and speech.';

// One clip's prompt: the course's segment template (UGC-EXTENSION_SEGMENTS.md) with the product as Image1. Nothing
// steers the acting or redraws the scene in words: the clip copies the person, room and voice from Video1. Timed beats
// and a written look and setting (added 2026-11-28) made the 12-01 test ad look acted; the grandma ad had none and
// looked real. Saved scripts may still carry them, so they are ignored here.
// `physical: false` (2026-12-02, "No physical product": an app, a service, a course) leaves the product image out and
// keeps their hands empty in every clip, with the same no-product line a clip without the product already gets.
export function ugcClipPrompt({ says, seconds, product = '', holds = false, physical = true }) {
  if (!physical) { product = ''; holds = false; }
  const lines = [
    `GOAL: Continue the previous clip seamlessly: same person, same look, no cut. Output length: about ${seconds} seconds.`,
    '',
    'INPUT:',
    '- Video1 = the reference clip (drives the person, the motion, timing, voice and scene).',
    ...(product ? [`- Image1 = the product: ${product}.`] : []),
    '',
    'WHAT TO DO:',
    `1. KEEP THE SAME: same face, same hair, same clothes, same body as Video1. Do not restyle the hair or change the outfit.`,
    `2. SCENE + MOTION: use Video1 for the setting, the camera framing, movements, hand gestures, pacing and energy. Continue straight on from Video1: no cut, no scene change, same position.`,
    '3. PERFORMANCE: they talk straight to camera, head and upper body visible, with the same expressions and natural hand gestures as Video1, matching the words.',
    ...(product ? [holds
      ? '4. PRODUCT: the product from Image1 is already in their hand from the first frame. It never flies in, never changes, and its label stays the same as Image1.'
      : '4. NO PRODUCT in this clip: nothing is held.'] : physical ? [] : ['4. NO PRODUCT in this clip: nothing is held.']),
    '5. SCRIPT: they say ONLY the line below, lip-synced to these exact words, in the same voice, accent and speaking speed as Video1. Ignore Video1\'s original speech.',
    '6. NO SUBTITLES: do not generate any subtitles, captions, text boxes or on-screen text of any kind, even if Video1 has them.',
    '',
    `SAYS: "${String(says || '').trim()}"`,
    '',
    'VOICE: the same voice as Video1. Spoken audio only. Quiet room tone, no music.',
  ];
  return lines.join('\n');
}
