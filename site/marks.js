// Which result was last viewed and last downloaded (shown as badges on tiles, like Higgsfield).
// Saved on the account, so they follow the person across devices.
import { api } from './api.js';

export const marks = { viewed: null, downloaded: null };
const listeners = new Set();

export function onMarks(fn) { listeners.add(fn); }

export function setMarks(next) {
  Object.assign(marks, next);
  for (const fn of listeners) fn(marks);
}

export function mark(kind, taskId) {
  if (!taskId || marks[kind] === taskId) return;
  setMarks({ [kind]: taskId });
  // keepalive: the save finishes even if the page reloads or closes right after a download.
  api('POST', `/api/tasks/${taskId}/mark`, { kind }, { keepalive: true }).catch(() => {});
}
