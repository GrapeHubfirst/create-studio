// The split screen's layout, as plain data (Home chat revamp, round 7, W9, 2026-12-10). Christian, 12-10 5:50 pm: "it would also
// be cool if you could drag a feature to the side and it kind of split-screens it. You could have the Plan tab open on one side
// or on the top, and then you could have the chatbot open on the left side. You could kind of multitask within the software.
// It's kind of like this adaptive workspace."
//
// A layout is { open, other, edge, ratio }. `open` is the tab app.js has open (the body's data-tab, the first word of the hash);
// `other` is the second pane's tab, or null when there is one pane; `edge` says which side of the workspace the second pane sits
// on (left, right, top or bottom), so the open pane sits opposite; `ratio` is the second pane's share of the axis (0 to 1). The
// chat is the tab 'home'. Two panes at most, and a feature is in one pane only (Image, Video and Audio share one section,
// #page-create, so they count as one feature). Nothing here touches the page: web/workspace.js reads these answers and draws.
// The hash carries the split as `#<open>+<other>:<edge>` (`#home+plan:right`), in the slot app.js's route() reads before the
// first slash, so a feature's own words after the slash (`#plan+home:right/<plan id>`) still reach it unchanged; the ratio is
// remembered per browser only (localStorage, through the workspace).

export const EDGES = ['left', 'right', 'top', 'bottom'];
export const MIN_X = 360; // the least a pane can be wide, in px
export const MIN_Y = 240; // the least a pane can be tall, in px
export const SPLIT_MIN_WIDTH = 900; // no split under this viewport width: drop zones never show, drags do nothing
export const DIVIDER = 8; // the divider's track, in px
export const ZONE = 0.28; // the band along each edge, as a share of the workspace, that counts as a drop zone
const OPPOSITE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
const CREATE = ['image', 'video', 'audio'];

export const opposite = (edge) => OPPOSITE[edge] || null;
export const axis = (edge) => (edge === 'left' || edge === 'right' ? 'x' : edge === 'top' || edge === 'bottom' ? 'y' : null);
export const isEdge = (edge) => EDGES.includes(edge);
export const isTab = (tab) => typeof tab === 'string' && /^[a-z][\w-]*$/.test(tab);
// The section a tab lives in: the three Create tabs share #page-create.
export const pageOf = (tab) => (CREATE.includes(tab) ? 'create' : tab);
export const sameFeature = (a, b) => Boolean(a && b) && pageOf(a) === pageOf(b);
export const canSplit = (viewportWidth) => Number(viewportWidth) >= SPLIT_MIN_WIDTH;

export const single = (open) => ({ open, other: null, edge: null, ratio: 0.5 });
const clean = (ratio) => (Number.isFinite(ratio) && ratio > 0 && ratio < 1 ? ratio : 0.5);
function pair(open, other, edge, ratio) {
  if (!isTab(open) || !isTab(other) || !isEdge(edge) || sameFeature(open, other)) return single(open);
  return { open, other, edge, ratio: clean(ratio) };
}

// Drop `tab` on `edge`. The dragged feature takes the pane at that edge; what was open takes the other pane, the chat by
// default. Dragging the open feature itself puts the second pane on the opposite side, so the open pane lands where it was
// dropped without changing which tab app.js has open. A feature already in a pane moves to the dropped edge. A third feature
// dropped on the second pane's side replaces it; dropped on the open pane's side it becomes the open tab (the workspace then
// routes to it); dropped on the other axis it replaces the second pane.
export function split(state, tab, edge) {
  if (!isTab(tab) || !isEdge(edge)) return state;
  const { open, other, ratio } = state;
  if (!other) {
    if (sameFeature(tab, open)) return tab === 'home' ? state : pair(open, 'home', opposite(edge), ratio);
    return pair(open, tab, edge, ratio);
  }
  if (sameFeature(tab, open)) return pair(open, other, opposite(edge), ratio);
  if (sameFeature(tab, other)) return pair(open, other, edge, ratio);
  if (edge === opposite(state.edge)) return pair(tab, other, state.edge, ratio);
  return pair(open, tab, edge, ratio);
}

// The dock opens `tab`: in a split, a tab already in a pane just becomes the open one where it is (the roles swap and the
// edge flips, so nothing moves); any other tab takes the open pane. With one pane the open tab changes.
export function openIn(state, tab) {
  if (!isTab(tab)) return state;
  const { open, other, edge, ratio } = state;
  if (!other) return single(tab);
  if (sameFeature(tab, open)) return { ...state, open: tab };
  if (sameFeature(tab, other)) return pair(tab, open, opposite(edge), ratio);
  return pair(tab, other, edge, ratio);
}

// The divider moved: `ratio` is the second pane's share of `total` (the axis length the two panes share, in px); each pane
// keeps at least `min` px. When both cannot, the two share the room equally.
export function resize(state, ratio, total, min) {
  if (!state.other) return state;
  const lo = total > 0 ? min / total : 0;
  const r = lo > 0.5 ? 0.5 : Math.min(1 - lo, Math.max(lo, Number.isFinite(ratio) ? ratio : 0.5));
  return { ...state, ratio: Math.round(r * 10000) / 10000 };
}
export const minFor = (edge) => (axis(edge) === 'y' ? MIN_Y : MIN_X);

// A pane's close: 'other' leaves the open tab alone; 'open' makes the other tab the open one (the workspace routes to it).
export function closePane(state, which) {
  if (!state.other) return state;
  return single(which === 'open' ? state.other : state.open);
}

// The hash for a layout whose open tab is `tab` (app.js writes `#<tab>`; this adds the split). A tab that is not the layout's
// open tab gets a plain hash: the layout has not followed it yet, so no split is claimed for it.
export function hashFor(state, tab = state.open) {
  if (!state.other || !isTab(tab) || tab !== state.open) return `#${tab}`;
  return `#${tab}+${state.other}:${state.edge}`;
}
// A layout from its parts, checked: a bad tab, a bad edge or the same feature twice gives one pane.
export const make = (open, other, edge, ratio) => pair(open, other, edge, ratio);
export const same = (a, b) => a.open === b.open && a.other === b.other && a.edge === b.edge && a.ratio === b.ratio;
// The hash's first word, read apart: `plan+home:right` gives { tab: 'plan', other: 'home', edge: 'right' }; `plan` gives
// { tab: 'plan', other: null, edge: null }. A split that names the same feature twice, or an unknown edge, is read as none.
export function parseHash(first) {
  const [tab, side = ''] = String(first || '').replace(/^#/, '').split('+');
  const [other, edge] = side.split(':');
  if (!isTab(other) || !isEdge(edge) || sameFeature(tab, other)) return { tab, other: null, edge: null };
  return { tab, other, edge };
}

// What the browser remembers (localStorage) and how it comes back around the tab the address opened: the stored second pane
// if it is another feature, else the stored open tab if that is, else no split. The ratio comes back with it.
export function serialize(state) {
  return JSON.stringify({ open: state.open, other: state.other, edge: state.edge, ratio: state.ratio });
}
export function restore(json, openTab) {
  let s = null;
  try { s = JSON.parse(json); } catch { s = null; }
  if (!s || typeof s !== 'object' || !isTab(openTab)) return single(openTab);
  const other = !s.other ? null : !sameFeature(s.other, openTab) ? s.other : !sameFeature(s.open, openTab) ? s.open : null;
  return other ? pair(openTab, other, s.edge, s.ratio) : single(openTab);
}
// The share the browser remembers for a split the address names (open, other, edge): the stored ratio when the second pane
// holds the same feature along the same edge (the open pane may have changed with a route); its mirror when that feature is
// now the open pane on the opposite edge (the hash written from the other pane's side); else the default. So a reload keeps
// the divider where it was.
export function storedRatio(json, open, other, edge) {
  let s = null;
  try { s = JSON.parse(json); } catch { s = null; }
  if (!s || typeof s !== 'object' || !s.other || !isEdge(s.edge) || !isEdge(edge)) return 0.5;
  const ratio = clean(s.ratio);
  if (sameFeature(s.other, other) && s.edge === edge) return ratio;
  if (sameFeature(s.other, open) && s.edge === opposite(edge)) return 1 - ratio;
  return 0.5;
}

// Which edge a point over the workspace box is dropping on: within the outer band of a side (ZONE of the width or height),
// the nearer side wins; the middle is no zone. `box` is a getBoundingClientRect result.
export function zoneAt(x, y, box) {
  if (!box || !(box.width > 0) || !(box.height > 0)) return null;
  const fx = (x - box.left) / box.width;
  const fy = (y - box.top) / box.height;
  if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
  const dx = Math.min(fx, 1 - fx); // distance to the nearer vertical edge, as a share
  const dy = Math.min(fy, 1 - fy);
  if (dx >= ZONE && dy >= ZONE) return null;
  if (dx <= dy) return fx < 0.5 ? 'left' : 'right';
  return fy < 0.5 ? 'top' : 'bottom';
}

// The grid the frame's column draws for a layout: the template columns and rows, and where each part sits (grid-area strings,
// `row-start / column-start / row-end / column-end`). The chat is one box (.hm-chatbox, round 8, W12) and takes one area while it is
// a pane; `p1` is the panel holding the open feature (or the only feature, when the chat is a pane), `p2` the second panel when
// both panes are features, `div` the divider, `deck` the dock, which spans the foot. Each pane's track is at least MIN_X across or
// MIN_Y up and down, whatever the ratio (brief M14: no pane is ever a strip). With one pane the column is not a grid; this answers
// null.
export function grid(state) {
  const { open, other, edge, ratio } = state;
  if (!other) return null;
  const a = Math.max(1, Math.round(clean(ratio) * 1000)); // the second pane's share, in fr thousandths
  const b = Math.max(1, 1000 - a);
  const ax = axis(edge);
  const chat = open === 'home' ? 'open' : other === 'home' ? 'other' : null; // which pane is the chat, if any
  const otherFirst = edge === 'left' || edge === 'top'; // the second pane comes first along the axis
  const [f1, f2] = otherFirst ? [a, b] : [b, a]; // [first pane, second pane] shares along the axis
  const min = ax === 'x' ? MIN_X : MIN_Y;
  const cols = ax === 'x' ? `minmax(${min}px, ${f1}fr) ${DIVIDER}px minmax(${min}px, ${f2}fr)` : 'minmax(0, 1fr)';
  const rows = ax === 'x' ? 'minmax(0, 1fr) auto' : `minmax(${min}px, ${f1}fr) ${DIVIDER}px minmax(${min}px, ${f2}fr) auto`;
  const slot = (first) => (ax === 'x' ? (first ? '1 / 1 / 2 / 2' : '1 / 3 / 2 / 4') : (first ? '1 / 1 / 2 / 2' : '3 / 1 / 4 / 2'));
  const div = ax === 'x' ? '1 / 2 / 2 / 3' : '2 / 1 / 3 / 2';
  const deck = ax === 'x' ? '2 / 1 / 3 / 4' : '4 / 1 / 5 / 2';
  // Two features: the open pane (p1) is opposite the edge, the second panel on it.
  if (!chat) return { cols, rows, areas: { p1: slot(!otherFirst), p2: slot(otherFirst), div, deck } };
  // The chat and one feature: the chat is first along the axis when it is the second pane on the left or top, or the open pane
  // with the second pane on the right or bottom.
  const chatFirst = chat === 'other' ? otherFirst : !otherFirst;
  return { cols, rows, areas: { chat: slot(chatFirst), p1: slot(!chatFirst), div, deck } };
}
