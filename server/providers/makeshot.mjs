// providers/makeshot.mjs — MakeShot.ai unlimited image provider via local worker (server/makeshot/worker.py).
// Uses ONLY the image models already defined in CreateStudio's model registry (site/shared/models.js).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = Number(process.env.MAKESHOT_WORKER_PORT || 8798);
const BASE = `http://127.0.0.1:${PORT}`;
const PY = process.env.MAKESHOT_PYTHON
  || (fs.existsSync('C:\\Users\\YOUR_USER\\AppData\\Local\\Programs\\Python\\Python312\\python.exe')
    ? 'C:\\Users\\YOUR_USER\\AppData\\Local\\Programs\\Python\\Python312\\python.exe'
    : path.join(ROOT, 'vendor', 'gaia', '.venv', 'Scripts', 'python.exe'));

const err = (message, extra = {}) => Object.assign(new Error(message), { provider: 'makeshot', ...extra });

async function health() {
  try { return await (await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(3000) })).json(); } catch { return null; }
}

let starting = null;
async function ensureWorker() {
  const h = await health();
  if (h) return h;
  starting ||= (async () => {
    const log = fs.openSync(path.join(ROOT, 'server', 'makeshot', 'worker.log'), 'a');
    spawn(PY, [path.join(ROOT, 'server', 'makeshot', 'worker.py')], { cwd: ROOT, stdio: ['ignore', log, log], windowsHide: true, detached: true }).unref();
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const x = await health();
      if (x) return x;
    }
    throw err('The MakeShot worker did not start (see server/makeshot/worker.log)');
  })().finally(() => { starting = null; });
  return starting;
}

const GPT_FREE_QUALITIES = new Set(['low', 'medium', 'high']);

function buildSpec(modelKey, settings = {}, prompt = '', refFiles = []) {
  const ratio = settings.aspect_ratio || '9:16';
  const res = settings.resolution || '2K';
  const bg = settings.background || 'auto';

  switch (modelKey) {
    case 'nano-banana-2':
    case 'nano-banana-2-1':
      return {
        endpoint: '/api/generate/v1/nano-banana-2',
        payload: { prompt, size: ratio, resolution: ['1K', '2K', '4K'].includes(res) ? res : '1K', batch_size: 1 },
        refFiles,
      };
    case 'nano-banana-pro':
      return {
        endpoint: '/api/generate/v1/nano-banana-pro',
        payload: { prompt, size: ratio, resolution: ['1K', '2K', '4K'].includes(res) ? res : '1K', batch_size: 1 },
        refFiles,
      };
    case 'seedream-5-5':
      return {
        endpoint: '/api/generate/v1/seedream-5-5',
        payload: { prompt, aspect_ratio: ratio, resolution: ['1K', '1.5K', '2K'].includes(res) ? res : '2K', background: 'auto', output_format: 'png', batch_size: 1 },
        refFiles,
      };
    case 'seedream-5-pro':
      return {
        endpoint: '/api/generate/v1/seedream-5-5',
        payload: { prompt, aspect_ratio: ratio, resolution: res === '1K' ? '1K' : '2K', background: 'auto', output_format: 'png', batch_size: 1 },
        refFiles,
      };
    case 'seedream-5-flash':
      return {
        endpoint: '/api/generate/v1/seedream-5-5',
        payload: { prompt, aspect_ratio: ratio, resolution: ['1K', '1.5K', '2K'].includes(res) ? res : '2K', background: 'auto', output_format: 'png', batch_size: 1 },
        refFiles,
      };
    case 'seedream-5-lite': {
      const qMap = { '2K': 'basic', '3K': 'high', '4K': 'ultra' };
      return {
        endpoint: '/api/generate/v1/seedream-5-lite',
        payload: { prompt, aspect_ratio: ratio, quality: qMap[res] || 'ultra', batch_size: 1 },
        refFiles,
      };
    }
    case 'gpt-image-2':
    case 'gpt-image-2-kie':
      return {
        endpoint: '/api/generate/v1/gpt-image-2',
        payload: { prompt, aspect_ratio: ratio, resolution: ['1K', '2K', '4K'].includes(res) ? res : '2K', background: bg, batch_size: 1 },
        refFiles,
      };
    case 'gpt-image-2-5-sunburst':
    case 'gpt-image-2-5-sunburst-kie':
      return {
        endpoint: '/api/generate/v1/gpt-image-2-5-sunburst',
        payload: { prompt, aspect_ratio: ratio, resolution: ['1K', '2K', '4K'].includes(res) ? res : '2K', background: bg, batch_size: 1 },
        refFiles,
      };
    case 'gpt-image-2-5-flare':
    case 'gpt-image-2-5-flare-kie':
      return {
        endpoint: '/api/generate/v1/gpt-image-2-5-flare',
        payload: { prompt, aspect_ratio: ratio, resolution: ['1K', '2K', '4K'].includes(res) ? res : '2K', background: bg, batch_size: 1 },
        refFiles,
      };
    case 'gpt-image-2-6-sunburst':
    case 'gpt-image-2-6-sunburst-kie': {
      // Clamp to low/medium/high so MakeShot's is_unlimited plan keeps this 0 credits.
      const quality = GPT_FREE_QUALITIES.has(settings.quality) ? settings.quality : 'high';
      return {
        endpoint: '/api/generate/v1/gpt-image-2-6',
        payload: { model: 'sunburst', prompt, aspect_ratio: ratio, resolution: ['1K', '2K', '4K'].includes(res) ? res : '2K', background: bg, quality, output_format: 'png' },
        refFiles,
      };
    }
    case 'gpt-image-2-6-flare':
    case 'gpt-image-2-6-flare-kie': {
      const quality = GPT_FREE_QUALITIES.has(settings.quality) ? settings.quality : 'high';
      return {
        endpoint: '/api/generate/v1/gpt-image-2-6',
        payload: { model: 'flare', prompt, aspect_ratio: ratio, resolution: ['1K', '2K', '4K'].includes(res) ? res : '2K', background: bg, quality, output_format: 'png' },
        refFiles,
      };
    }
    case 'kling-image-4':
      return {
        endpoint: '/api/generate/v1/kling-image-4-0',
        payload: { prompt, aspect_ratio: ratio, resolution: ['2K', '4K', '8K'].includes(res) ? res : '2K', mode: 'standard', count: 1 },
        refFiles,
      };
    case 'minimax-h3-image':
      return {
        endpoint: '/api/generate/v1/minimax-h3-image',
        payload: { prompt, aspect_ratio: ratio, resolution: ['1K', '2K', '4K'].includes(res) ? res : '2K', output_format: res === '4K' ? 'jpeg' : 'png', batch_size: 1 },
        refFiles,
      };
    default:
      throw err(`MakeShot does not support ${modelKey}`);
  }
}

export const makeshot = {
  id: 'makeshot',
  label: 'MakeShot (unlimited)',
  auth: 'none',
  keyless: true,

  build({ modelKey, settings = {}, prompt, refFiles = [] }) {
    return buildSpec(modelKey, settings, prompt, refFiles);
  },

  async submit(spec) {
    const h = await ensureWorker();
    if (!h.signed_in) throw err(h.error || 'MakeShot is not signed in via Luxury Tools');
    const r = await fetch(`${BASE}/jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(spec),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.id) throw err(j.error || `MakeShot worker refused the job (${r.status})`);
    return { providerTaskId: j.id, state: 'queued', cost: 0 };
  },

  async poll(id) {
    await ensureWorker();
    const j = await (await fetch(`${BASE}/jobs/${id}`)).json();
    if (j.state === 'success') {
      return { state: 'success', url: j.files[0], urls: j.files, meta: { makeshotJobId: id, uids: j.uids || [] } };
    }
    if (j.state === 'failed') throw err(j.error || 'MakeShot returned nothing');
    if (j.error === 'no such job') throw err('The MakeShot worker restarted and lost this job');
    return { state: j.state || 'running', url: null };
  },

  async cleanup(_task, res) {
    const meta = res?.meta;
    if (!meta?.makeshotJobId && !(meta?.uids || []).length) return;
    await ensureWorker();
    await fetch(`${BASE}/cleanup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: meta.makeshotJobId, uids: meta.uids || [] }),
    });
  },
};
