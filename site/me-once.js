// One GET /api/me at a time. The page boot, the window-focus refresh that fires as the page opens and the trial_over
// lookup all read the same account; while one read is still in flight they share it instead of asking the server again.
// Once it has answered, the next call goes to the server, so a later refresh is always fresh. (?refresh=billing reads
// never use this: they must reach the server.)
import { api } from './api.js';

let inflight = null;

export function readMe(call = api) {
  if (!inflight) {
    const p = Promise.resolve(call('GET', '/api/me'));
    inflight = p;
    const clear = () => { if (inflight === p) inflight = null; };
    p.then(clear, clear);
  }
  return inflight;
}
