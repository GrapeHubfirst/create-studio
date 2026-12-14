// Dashboard rules shared by the Worker, the browser and the Claude CLI: batch labels, script order, clip names, dollars.
import { CREDIT_USD } from './models.js';

export const NOTE_MAX = 2000;
export const LIMIT_MAX_USD = 100000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LABEL = /^[A-Za-z0-9][A-Za-z0-9 _.-]*$/;

export function checkProjectName(name) {
  const n = typeof name === 'string' ? name.trim() : '';
  if (n.length < 1 || n.length > 80) return { ok: false, error: 'The project name must be 1 to 80 characters' };
  return { ok: true, name: n };
}

// Exactly one shape: {project, label} for a first version, or {redo_of_task_id, request_id?} for a redo.
export function checkDashboard(block) {
  if (!block || typeof block !== 'object') return { ok: false, error: 'dashboard must be an object' };
  const isNew = 'project' in block || 'label' in block;
  const isRedo = 'redo_of_task_id' in block || 'request_id' in block;
  if (isNew === isRedo) return { ok: false, error: 'dashboard needs either project and label, or redo_of_task_id' };
  if (isNew) {
    const p = checkProjectName(block.project);
    if (!p.ok) return p;
    const label = typeof block.label === 'string' ? block.label.trim() : '';
    if (label.length < 1 || label.length > 24 || !LABEL.test(label)) return { ok: false, error: 'The label must be 1 to 24 letters, numbers, spaces, dots, dashes or underscores, for example H3' };
    return { ok: true, value: { project: p.name, label } };
  }
  if (!UUID.test(block.redo_of_task_id || '')) return { ok: false, error: 'redo_of_task_id must be a task id' };
  if (block.request_id != null && !UUID.test(block.request_id)) return { ok: false, error: 'request_id must be a request id' };
  return { ok: true, value: { redo_of_task_id: block.redo_of_task_id, request_id: block.request_id ?? null } };
}

// The old local dashboard's "In order": hooks (H1, H2…) first, then body (B1, B2…), then anything else, by number.
export function orderKey(t) {
  const label = t.label || '';
  const m = /^([A-Za-z]+)(\d+)/.exec(label);
  const letters = m ? m[1].toUpperCase() : label.toUpperCase();
  const group = m && letters === 'H' ? 0 : m && letters === 'B' ? 1 : 2;
  return [group, letters, m ? Number(m[2]) : 0, label, t.created_at || ''];
}

export function compareOrder(a, b) {
  const ka = orderKey(a); const kb = orderKey(b);
  for (let i = 0; i < ka.length; i += 1) {
    if (ka[i] < kb[i]) return -1;
    if (ka[i] > kb[i]) return 1;
  }
  return 0;
}

// A Suno song's second version (its twin, result_index 1) adds " v2".
export const clipName = (t) => {
  const base = t.redo_n ? `${t.label} r${t.redo_n}` : t.label || '';
  return base && t.result_index === 1 ? `${base} v2` : base;
};

export const usdToCredits = (usd) => (usd == null ? null : Math.round(usd / CREDIT_USD));
export const creditsToUsd2 = (credits) => (credits == null ? null : Math.round(Number(credits) * CREDIT_USD * 100) / 100);

// Shift-click (or Cmd/Ctrl-click) on a Dashboard tile picks every clip between the last one clicked and this one, both
// ends included, in the order they sit on screen. With no earlier click still on screen, it is just this clip.
export function pickRange(order, from, to) {
  const a = order.indexOf(from); const b = order.indexOf(to);
  if (b < 0) return [];
  if (a < 0) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

// The Plan page's Send to Video Editing (PRD create-studio-upscale §9.10): of a project's finished clips, the ones whose
// finished upscale is among them are left out, so the bin takes the sharp copy. `tiles` are finished tiles of one
// project; an upscale that failed or is still running is not among them, so its original stays.
export function withoutUpscaled(tiles) {
  const replaced = new Set(tiles.filter((t) => t.state === 'success' && t.upscale_of).map((t) => t.upscale_of));
  return tiles.filter((t) => !replaced.has(t.id));
}
