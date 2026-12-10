// Transcripts for Video Editing: one long-lived faster-whisper worker (transcribe-worker.py), fed one file at a time.
// Words come back as [{w, s, e}] in seconds on the file's own clock.
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
// The Python that has faster-whisper on this machine (override with CS_PYTHON).
const PY_CANDIDATES = [process.env.CS_PYTHON, path.join(HERE, '..', '..', '.venv', 'Scripts', 'python.exe'), 'C:/Users/YOUR_USER/AppData/Local/hermes/hermes-agent/venv/Scripts/python.exe', 'python'].filter(Boolean);

export function createStt({ tmpDir, log = console.log }) {
  let proc = null; let ready = null; let buf = '';
  const waiting = new Map(); let n = 0; let failed = null;
  fs.mkdirSync(tmpDir, { recursive: true });

  function start() {
    if (ready) return ready;
    ready = new Promise((resolve) => {
      const py = PY_CANDIDATES.find((p) => p === 'python' || fs.existsSync(p));
      proc = spawn(py, [path.join(HERE, 'transcribe-worker.py')], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      proc.stderr.on('data', () => {});
      proc.stdout.on('data', (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          let m; try { m = JSON.parse(line); } catch { continue; }
          if ('ready' in m) { if (!m.ready) failed = m.error; log(`[stt] ${m.ready ? `ready (${m.model} on ${m.device})` : `unavailable: ${m.error}`}`); resolve(m.ready); continue; }
          const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m); }
        }
      });
      proc.on('exit', (code) => {
        log(`[stt] worker exited (${code})`);
        for (const w of waiting.values()) w({ ok: false, error: 'The transcriber stopped' });
        waiting.clear(); proc = null; ready = null; resolve(false);
      });
    });
    return ready;
  }

  // 16 kHz mono WAV of the file's sound, which whisper reads fastest; null when the file has no sound.
  const toWav = (file) => new Promise((resolve) => {
    const out = path.join(tmpDir, `${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
    execFile('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', out], { timeout: 300000 }, (e) => resolve(e || !fs.existsSync(out) ? null : out));
  });

  // Serialised: whisper on the CPU does one file at a time best.
  let chain = Promise.resolve();
  function transcribe(file) {
    const job = chain.then(async () => {
      if (!(await start())) return { ok: false, error: failed || 'The transcriber is not available' };
      const wav = await toWav(file);
      if (!wav) return { ok: true, duration: null, words: [] };
      const id = String(++n);
      const res = await new Promise((resolve) => { waiting.set(id, resolve); proc.stdin.write(JSON.stringify({ id, path: wav }) + '\n'); });
      fs.rmSync(wav, { force: true });
      if (!res.ok) return res;
      return { ok: true, duration: res.duration, words: res.words.map(([s, e, w]) => ({ w: w.trim(), s, e })).filter((x) => x.w) };
    });
    chain = job.catch(() => {});
    return job;
  }
  return { transcribe, start, stop: () => proc?.kill() };
}

// "[seconds] words" lines as live writes them: four words a line, the time with two decimals.
export function transcriptLines(words) {
  const lines = [];
  for (let i = 0; i < words.length; i += 4) lines.push(`[${words[i].s.toFixed(2)}] ${words.slice(i, i + 4).map((x) => x.w).join(' ')}`);
  return lines.join('\n');
}
