// The clone's local database: one JSON file (db.json) plus a files/ folder for uploads and made media.
// Every /api route and every MCP tool reads and writes this same store, so a change in a tab is what the AI agent
// sees over MCP, and the other way round.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function createStore(root) {
  const DB = path.join(root, 'db.json');
  const FILES = path.join(root, 'files');
  fs.mkdirSync(FILES, { recursive: true });
  const empty = () => ({
    brands: [], brand_files: [], brand_photos: [], brand_broll: [],
    references: [], uploads: [],
    projects: [], tasks: [], regen_requests: [],
    plans: [], plan_requests: [], characters: [],
    edits: [], edit_assets: [], edit_requests: [], edit_outputs: [],
    swipe_files: [], swipe_ads: [],
    launch_draft: null, launches: [], launch_requests: [], launch_ads: [], uploader: { snapshot: null, refreshed_at: null, settings: {}, refresh: null },
    tour: {}, asks: null, asked_at: null, marks: {}, part_uploads: {},
  });
  let db;
  try { db = { ...empty(), ...JSON.parse(fs.readFileSync(DB, 'utf8')) }; } catch { db = empty(); }
  let timer = null;
  // Written to a temp file and renamed over db.json, so a crash or power cut mid-write never leaves half a database.
  const write = () => { const tmp = DB + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db, null, 1)); fs.renameSync(tmp, DB); };
  const save = () => { clearTimeout(timer); timer = setTimeout(write, 50); };
  const saveNow = () => { clearTimeout(timer); write(); };
  // One copy of db.json a day in backups/ (the last 14 kept), taken once at start and again every 6 hours.
  const BACKUPS = path.join(root, 'backups');
  function backup() {
    try {
      if (!fs.existsSync(DB)) return;
      fs.mkdirSync(BACKUPS, { recursive: true });
      const day = path.join(BACKUPS, `db-${new Date().toISOString().slice(0, 10)}.json`);
      fs.copyFileSync(DB, day);
      const all = fs.readdirSync(BACKUPS).filter((f) => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
      for (const f of all.slice(0, Math.max(0, all.length - 14))) fs.rmSync(path.join(BACKUPS, f), { force: true });
    } catch (e) { console.error('[backup]', e.message); }
  }
  setTimeout(backup, 3000); setInterval(backup, 6 * 3600 * 1000).unref();

  const uuid = () => crypto.randomUUID();
  const now = () => new Date().toISOString();

  // Stored files live under files/<bucket>/<id>.<ext> and are served at /dl/<bucket>/<id>.<ext>.
  function putFile(bucket, id, ext, buf) {
    const dir = path.join(FILES, bucket);
    fs.mkdirSync(dir, { recursive: true });
    const name = `${id}${ext ? '.' + ext.replace(/^\./, '') : ''}`;
    fs.writeFileSync(path.join(dir, name), buf);
    return `/dl/${bucket}/${name}`;
  }
  function filePath(url) {
    const m = /^\/dl\/([a-z0-9_-]+)\/([A-Za-z0-9._-]+)$/.exec(String(url || '').split('?')[0]);
    if (!m) return null;
    const p = path.join(FILES, m[1], m[2]);
    return p.startsWith(FILES) && fs.existsSync(p) ? p : null;
  }
  function removeFile(url) { const p = filePath(url); if (p) fs.rmSync(p, { force: true }); }

  return { get db() { return db; }, save, saveNow, backup, uuid, now, putFile, filePath, removeFile, FILES };
}

export const EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
  'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac', 'audio/ogg': 'ogg',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'text/markdown': 'md',
};
export const MIME_OF = Object.fromEntries(Object.entries(EXT).map(([k, v]) => [v, k]));
