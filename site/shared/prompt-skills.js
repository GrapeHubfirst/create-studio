// The prompt skills as customers see them: each tab shows only its own kind. Each id is a skill in worker/prompt-skills.js,
// and ask is the line they paste into their AI agent.
export const PROMPT_SKILL_CARDS = [
  { id: 'realistic-image', kind: 'image', title: 'Realistic images', line: 'AI people, product shots and B-roll that look like a real phone photo.', ask: 'Use my Create Studio realistic image prompt skill to write an image prompt for [my product].' },
  { id: 'animated-image', kind: 'image', title: 'Animated images', line: 'Pixar style, claymation, 3D, talking objects, knit and paper looks.', ask: 'Use my Create Studio animated image prompt skill to write an image prompt for [my product].' },
  { id: 'realistic-video', kind: 'video', title: 'Realistic videos', line: 'UGC style Omni clips from a reference image and a script line.', ask: 'Use my Create Studio realistic video prompt skill to write an Omni prompt for [my product].' },
  { id: 'animated-video', kind: 'video', title: 'Animated videos', line: 'A full animated Omni ad for any product or campaign.', ask: 'Use my Create Studio animated video prompt skill to write an Omni prompt for [my product].' },
  { id: 'drama-scenes', kind: 'video', title: 'Drama scenes', line: 'A whole scene of 10 to 15 seconds in one Seedance 2.5 clip, made from your character sheets and sets.', ask: 'Use my Create Studio drama scenes prompt skill to write a Seedance 2.5 scene prompt for a drama ad about [my product].' },
];
