// The quick editor's rules (Video Editing, Quick edit on a finished ad, 2026-11-17): the person cuts spans out and moves the
// volumes themselves, the preview plays it in the browser, and Save sends it as one quick change (adjust_ad,
// worker/edits.js adjustAd, render/adjust.py), made on the finished video in seconds. No render while editing.
// Pure functions only, shared by web/quick-edit.js and the tests.

export const MAX_CHANGES = 10;            // worker/edits.js MAX_ADJUST_OPS
export const MIN_KEEP_S = 0.5;            // render/adjust.py MIN_KEEP_S
export const MIN_CUT_S = 0.05;
export const DB_MIN = -20;
export const DB_MAX = 10;
// The sounds a person can turn up or down, in the order the editor shows them. "main" is the talking clips' own sound,
// or the voiceover or song an audio-led ad is laid over.
export const SOUNDS = [
  { target: 'all', label: 'Whole ad' },
  { target: 'main', label: 'Voice' },
  { target: 'music', label: 'Music' },
  { target: 'sounds', label: 'Sound effects' },
];

const round = (t) => Math.round(t * 100) / 100;

// Cuts sorted, clamped to the ad, overlapping or touching ones joined, slivers dropped.
export function mergeCuts(cuts, duration) {
  const spans = cuts
    .map(({ from_s, to_s }) => [Math.max(0, Math.min(from_s, to_s)), Math.min(duration, Math.max(from_s, to_s))])
    .filter(([a, b]) => b - a >= MIN_CUT_S)
    .sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of spans) {
    const last = out[out.length - 1];
    if (last && a <= last.to_s + 0.01) last.to_s = Math.max(last.to_s, b);
    else out.push({ from_s: a, to_s: b });
  }
  return out.map((c) => ({ from_s: round(c.from_s), to_s: round(c.to_s) }));
}

export const keptSeconds = (cuts, duration) => Math.max(0, duration - mergeCuts(cuts, duration).reduce((s, c) => s + (c.to_s - c.from_s), 0));

// Where playback goes from time t: past the end of any cut t is inside, so the preview plays what Save will make.
export function skipCuts(t, cuts) {
  for (const c of cuts) if (t >= c.from_s - 0.001 && t < c.to_s) return c.to_s;
  return t;
}

// A time on the ad as it is shown in the editor, as it will be after the cuts (for the "after cuts" clock).
export function afterCuts(t, cuts) {
  let gone = 0;
  for (const c of cuts) {
    if (t >= c.to_s) gone += c.to_s - c.from_s;
    else if (t > c.from_s) gone += t - c.from_s;
  }
  return Math.max(0, t - gone);
}

// Add music (Christian, 2026-11-26: "separate audio clips for the voiceovers and for the music so that they can mix it
// around"): a song from the project's bin is laid as the ad's music from where the person drags it to the end, at the
// render's music level (worker/edits.js MUSIC_DB_DEFAULT) moved by the Music slider, never past 0 dB.
export const MUSIC_DB = -22;
const MUSIC_DB_MIN = -40;
const MUSIC_DB_MAX = 0;

// Where a dragged song starts: the start of the ad at the earliest, half a second before its end at the latest.
export const musicStart = (start, deltaS, duration) => round(Math.max(0, Math.min(Math.max(0, duration - MIN_KEEP_S), start + deltaS)));

// The editor's state as the changes adjust_ad takes: an added song first, then one volume change per moved slider, then
// the cuts. Returns { ops, problem }: problem is a sentence for the person when the changes can't be saved as they are.
export function buildChanges({ volumes = {}, cuts = [], duration, stems = [], music = null }) {
  const ops = [];
  if (music) {
    const db = Math.max(MUSIC_DB_MIN, Math.min(MUSIC_DB_MAX, MUSIC_DB + Number(volumes.music || 0)));
    ops.push({ type: 'music', asset: music.asset, start_s: round(music.start_s || 0), db });
  }
  for (const { target } of SOUNDS) {
    const db = Number(volumes[target] || 0);
    if (!db) continue;
    if (target === 'music' && music) continue;      // the added song's own level carries it
    if (target !== 'all' && !stems.includes(target)) continue;
    ops.push({ type: 'volume', target, db });
  }
  const merged = mergeCuts(cuts, duration);
  for (const c of merged) ops.push({ type: 'cut', from_s: c.from_s, to_s: c.to_s });
  let problem = null;
  if (!ops.length) problem = 'Make a change first: cut something out or move a volume.';
  else if (ops.length > MAX_CHANGES) problem = `Save at most ${MAX_CHANGES} changes at once (you have ${ops.length}). Save these, then edit the new version.`;
  else if (keptSeconds(merged, duration) < MIN_KEEP_S) problem = 'Those cuts would leave less than half a second of the ad.';
  return { ops, problem };
}

// "0:07.4" style clock.
export function clock(t) {
  const s = Math.max(0, t);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

// The one line under Save: what will change, in plain words.
export function summary(ops) {
  const parts = [];
  for (const o of ops) {
    if (o.type === 'music') parts.push(o.start_s ? `music added (${o.asset} from ${clock(o.start_s)})` : `music added (${o.asset})`);
    if (o.type === 'volume') {
      const name = SOUNDS.find((x) => x.target === o.target).label.toLowerCase();
      parts.push(`${name} ${o.db > 0 ? '+' : ''}${o.db} dB`);
    }
  }
  const cuts = ops.filter((o) => o.type === 'cut');
  if (cuts.length) parts.push(`${cuts.length} cut${cuts.length > 1 ? 's' : ''} (${round(cuts.reduce((s, c) => s + c.to_s - c.from_s, 0))} s out)`);
  return parts.join(', ');
}

// ---- The timeline (Christian, 2026-11-17: "like a CapCut timeline ... individual audio layers, caption layers") ----
// The timeline shows the ad as it will be after the cuts: a cut closes up, the way a ripple delete does. Times kept
// in the editor's state are on the ad as it is now (what adjust_ad takes); these two turn one into the other.

// The time on the ad as it is now for a time on the timeline (after cuts). The inverse of afterCuts.
export function beforeCuts(t, cuts) {
  let o = t;
  for (const c of cuts) {
    if (o >= c.from_s - 1e-6) o += c.to_s - c.from_s;
    else break;
  }
  return o;
}

// The pieces of the video track a person can pick: each clip, split at their split points, with the cuts taken out.
// [{a, b, name}] on the ad as it is now.
export function segments(clips, splits, cuts, duration) {
  const pts = new Set([0, duration]);
  for (const c of clips) { pts.add(c.s); pts.add(c.e); }
  for (const s of splits) pts.add(s);
  for (const c of cuts) { pts.add(c.from_s); pts.add(c.to_s); }
  const sorted = [...pts].filter((t) => t >= 0 && t <= duration).sort((x, y) => x - y);
  const out = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]; const b = sorted[i + 1];
    if (b - a < 0.005) continue;
    const mid = (a + b) / 2;
    if (cuts.some((c) => mid >= c.from_s && mid < c.to_s)) continue;
    const clip = clips.find((c) => mid >= c.s && mid < c.e);
    out.push({ a, b, name: clip ? clip.name : null });
  }
  return out;
}

// A dragged edge of a picked piece, as the cut it makes: dragging an edge inward cuts that much off that end, never
// past the other end (one frame stays). Dragging outward makes nothing; a clip can't grow from the finished ad.
export function trimCut(seg, edge, deltaS, fps = 30) {
  const most = Math.max(0, seg.b - seg.a - 1 / fps);
  const d = Math.max(0, Math.min(most, edge === 'start' ? deltaS : -deltaS));
  if (d < MIN_CUT_S) return null;
  return edge === 'start' ? { from_s: seg.a, to_s: seg.a + d } : { from_s: seg.b - d, to_s: seg.b };
}
