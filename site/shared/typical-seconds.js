// How long a piece usually takes to finish, by kind, measured on the Dashboard 2026-10-08: Nano Banana about 30 s, GPT about
// 75 s (up to 6 min with references), Omni video about 130 s. The Create tab's tiles (web/grid.js) and the Home chat's tiles
// (web/home.js) draw the same clock and bar from it, and past it a tile says it is taking longer than usual
// (home_chat_revamp 4.4). Start values, not a promise: the bar never reaches full on its own.
export const typicalSeconds = (t) => (t.kind === 'video' ? 140 : t.kind === 'audio' ? 30 : (t.model_key || '').startsWith('gpt') ? 150 : 40);
export const clock = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
// How far along the bar is at `secs` into a wait of `typical` seconds: never empty, and never full until the piece is done.
export const barShare = (secs, typical) => Math.max(0.02, Math.min(0.94, (secs / Math.max(1, typical)) * 0.9));
