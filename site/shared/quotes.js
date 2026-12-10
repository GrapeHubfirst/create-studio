// The quote bank (DESIGN.md "Voice and quotes"): the owner's own lines from his mood board and pins, censored with an
// asterisk. New lines are added here only once the owner approves them. The app picks by length: short lines (5 words or
// fewer) for tiles being made and the batch-ready toast; any length for the login footer, the page header and empty pages.
export const QUOTES = [
  "I didn't wake up to be f*cking average.",
  "No plan B. I'll make this sh*t happen.",
  'The perfect time never comes.',
  'Money talks.',
  'Sometimes you win. Sometimes you learn.',
  'CEO of f*cking everything.',
  'Inspired by the fear of being average.',
  'Focus on you until the focus is on you.',
  'I have no prime. I will evolve until I die.',
  'It takes obsession to be great.',
  "Even at my worst, I'm f*cking incredible.",
  'Success is my only option.',
  'Born to win.',
  'Remember why you started.',
  "I'm entering flow state.",
  'Work f*cking harder.',
  "If you're not obsessed with improving, you'll stay exactly where you are.",
  'Be f*cking impossible to ignore.',
  'Discipline is the highest form of self-love.',
  'Nothing changes if nothing changes.',
  "Failure is not the opposite of success. It's part of it.",
  'Growth will also feel like a breaking point. Remember that.',
  "It's not supposed to be easy. It's supposed to be worth it.",
  "You're the only person standing in the way of your true potential.",
  'Too iconic to be understood.',
  'Hating me only boosts my ego.',
  "Life is better when nobody knows what you're doing.",
  'Take the risk.',
  'Believe in your f*cking self.',
  'Growth starts when comfort ends.',
  'Do it for yourself, not others.',
  'Winners make efforts. Losers make excuses.',
  'F*ck what they think.',
  'Remember who you wanted to be.',
  "If you don't take risks, nothing will change.",
  'Focusing on improving yourself, not proving yourself.',
  'If you want it, work for it.',
  'Trust the process.',
  'Follow your plan, not your mood.',
  'If you know you can do better, then do better.',
  "Can't rush greatness.",
  'All we need is money.',
  'Your only limit is your mind.',
  'No risk. No story.',
  "If you never try, you'll never know.",
  "Dreams don't work unless you do.",
  'Do it for your future self.',
  '1% better every day.',
];

export const SHORT_QUOTES = QUOTES.filter((q) => q.split(/\s+/).length <= 5);

// The same text always gives the same number, so a tile keeps its line across redraws.
function hash(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

// One line per calendar day, the same for everyone that day.
export function quoteOfDay(date = new Date()) {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  return QUOTES[day % QUOTES.length];
}

// `n` short lines picked at random, all different, none of them in `avoid` (the lines on tiles still being made) while
// enough are left. A batch bigger than the short bank takes any line, still without repeats while the bank lasts.
export function pickShort(n, avoid = new Set()) {
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const fresh = shuffle(SHORT_QUOTES.filter((q) => !avoid.has(q)));
  const rest = shuffle(SHORT_QUOTES.filter((q) => avoid.has(q)));
  const longer = shuffle(QUOTES.filter((q) => !SHORT_QUOTES.includes(q)));
  const pool = [...fresh, ...rest, ...longer];
  return Array.from({ length: n }, (_, i) => pool[i % pool.length]);
}

// A short line for a seed (a tile id, a batch), or the next one in turn for a number.
export const shortQuote = (seed) => SHORT_QUOTES[(typeof seed === 'number' ? seed : hash(seed)) % SHORT_QUOTES.length];
export const quoteAt = (n) => QUOTES[((n % QUOTES.length) + QUOTES.length) % QUOTES.length];
