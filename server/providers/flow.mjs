// providers/flow.mjs — your own Google account (Gemini / Flow), through the local gaia worker
// (server/flow/worker.py). No key: the session is the signed-in Camoufox profile in vendor/gaia.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = Number(process.env.FLOW_WORKER_PORT || 8797);
const BASE = `http://127.0.0.1:${PORT}`;
const PY = path.join(ROOT, 'vendor', 'gaia', '.venv', 'Scripts', 'python.exe');

const err = (message, extra = {}) => Object.assign(new Error(message), { provider: 'flow', ...extra });

async function health() {
  try { return await (await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2000) })).json(); } catch { return null; }
}

let starting = null;
async function ensureWorker() {
  const h = await health();
  if (h) return h;
  starting ||= (async () => {
    const log = fs.openSync(path.join(ROOT, 'server', 'flow', 'worker.log'), 'a');
    spawn(PY, [path.join(ROOT, 'server', 'flow', 'worker.py')], { cwd: ROOT, stdio: ['ignore', log, log], windowsHide: true, detached: true }).unref();
    for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); const x = await health(); if (x) return x; }
    throw err('The Google worker did not start (see server/flow/worker.log)');
  })().finally(() => { starting = null; });
  return starting;
}

export const flow = {
  id: 'flow',
  label: 'Google (your account)',
  auth: 'none',
  keyless: true,

  build({ modelKey, settings = {}, prompt, refFiles = [], startFile = null }, ctx) {
    const kind = ctx.models[modelKey]?.kind;
    const ratio = settings.aspect_ratio && settings.aspect_ratio !== 'auto' ? ` Aspect ratio ${settings.aspect_ratio}.` : '';
    if (kind === 'video') {
      const ask = /^\s*(create|generate|make)\b/i.test(prompt) ? prompt : `Create a video: ${prompt}`;
      return { kind: 'video', prompt: ask + ratio, image: startFile || refFiles[0] || null };
    }
    return { kind: 'image', prompt: prompt + ratio, refs: refFiles };
  },

  async submit(spec) {
    const h = await ensureWorker();
    if (!h.signed_in) throw err('Google is not signed in yet: run login_camoufox.py in vendor/gaia');
    const r = await fetch(`${BASE}/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(spec) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.id) throw err(j.error || `Google worker refused the job (${r.status})`);
    return { providerTaskId: j.id, state: 'queued', cost: 0 };
  },

  async poll(id) {
    await ensureWorker();
    const j = await (await fetch(`${BASE}/jobs/${id}`)).json();
    if (j.state === 'success') return { state: 'success', url: j.files[0], urls: j.files };
    if (j.state === 'failed') throw err(j.error || 'Google returned nothing');
    if (j.error === 'no such job') throw err('The Google worker restarted and lost this job');
    return { state: j.state || 'running', url: null };
  },
};
