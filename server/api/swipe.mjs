// Swipe Files: /api/swipe-files..., /api/swipe-ads/:id/... Shapes recorded from live (clone-probe run).
// The user's own files from live are imported once from the recording (live-state/), with their media downloaded to
// files/swipes/ by verify/download-swipes.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fail } from '../http-router.mjs';
import { EXT } from '../store.mjs';
import { partUploads } from './brands.mjs';
import { imageSize } from './plans.mjs';

export async function swipeApi(r, S, areas, { SITE, ROOT, PORT }) {
  const { SWIPE_FILE_LIMITS: L } = await import(pathToFileURL(path.join(SITE, 'shared', 'swipe-files-spec.js')).href);
  const { closestRatio } = await import(pathToFileURL(path.join(SITE, 'shared', 'plan-spec.js')).href);
  const d = () => S.db;
  const findFolder = (id) => d().swipe_files.find((f) => f.id === id && !f.deleted_at) || fail(404, 'not_found', 'That Swipe File was not found');
  const findAd = (id) => d().swipe_ads.find((a) => a.id === id && !a.removed_at) || fail(404, 'not_found', 'That ad was not found');
  const adsOf = (f) => d().swipe_ads.filter((a) => a.folder_id === f.id && !a.removed_at);
  const shareUrl = (f) => (f.shared ? `http://127.0.0.1:${PORT}/s/${f.share_token}${f.with_affiliate ? '?a=local' : ''}` : null);
  const folderOut = (f) => ({ id: f.id, name: f.name, count: adsOf(f).length, created_at: f.created_at, updated_at: f.updated_at, shared: Boolean(f.shared), share_url: shareUrl(f), with_affiliate: Boolean(f.with_affiliate) });
  const adOut = (a) => ({ id: a.id, name: a.name, kind: a.kind, mime: a.mime, bytes: a.bytes, ratio: a.ratio, source: a.source, source_url: a.source_url, copy: a.copy, created_at: a.created_at, media_url: a.media_url });
  const touch = (f) => { f.updated_at = S.now(); S.save(); };
  const cleanName = (n, max, what = 'name') => { const s = String(n ?? '').trim(); if (!s) fail(400, 'bad_name', `Give it a ${what}`); if (s.length > max) fail(400, 'bad_name', `Keep the ${what} to ${max} characters`); return s; };

  // One-time import of the user's live Swipe Files (the recorded GETs), so the clone starts where live is.
  if (!d().swipe_seeded) {
    const dir = path.join(ROOT, 'live-state');
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      const m = /^GET_api_swipe-files_([0-9a-f-]{36})\.json$/.exec(f);
      if (!m) continue;
      const body = JSON.parse(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).body);
      const fo = body.folder;
      if (d().swipe_files.some((x) => x.id === fo.id)) continue;
      d().swipe_files.push({ id: fo.id, name: fo.name, created_at: fo.created_at, updated_at: fo.updated_at, shared: fo.shared, with_affiliate: fo.with_affiliate, share_token: fo.share_url ? /\/s\/([^?]+)/.exec(fo.share_url)?.[1] : null, deleted_at: null });
      for (const a of body.ads) {
        const ext = EXT[a.mime] || (a.kind === 'video' ? 'mp4' : 'png');
        d().swipe_ads.push({ ...a, folder_id: fo.id, media_url: `/dl/swipes/${a.id}.${ext}`, live_media_url: a.media_url, removed_at: null });
      }
    }
    d().swipe_seeded = true; S.save();
  }

  function addAd(f, { buf, type, name, source = 'upload', source_url = null, copy = null }) {
    if (adsOf(f).length >= L.adsPerFolder) fail(400, 'limit', `A Swipe File holds up to ${L.adsPerFolder} ads`);
    if (d().swipe_ads.filter((a) => !a.removed_at).length >= L.adsPerPerson) fail(400, 'limit', `You can keep up to ${L.adsPerPerson} ads`);
    const isImage = type.startsWith('image/');
    if (!isImage && !type.startsWith('video/')) fail(400, 'bad_type', 'Save a video (MP4 or MOV) or an image (PNG, JPG, WEBP or GIF)');
    if (isImage && buf.length > L.imageBytes) fail(400, 'too_big', 'An image can be up to 30 MB');
    if (!isImage && buf.length > L.videoBytes) fail(400, 'too_big', 'A video can be up to 1 GB');
    const id = S.uuid();
    const dim = isImage ? imageSize(buf) : null;
    const a = {
      id, folder_id: f.id, name: String(name || 'ad').slice(0, L.adNameChars), kind: isImage ? 'image' : 'video', mime: type, bytes: buf.length,
      ratio: dim ? closestRatio(dim.w, dim.h) : null, source, source_url, copy, created_at: S.now(),
      media_url: S.putFile('swipes', id, EXT[type] || (isImage ? 'png' : 'mp4'), buf), removed_at: null,
    };
    d().swipe_ads.push(a); touch(f);
    return a;
  }

  r.get('/api/swipe-files', (ctx) => ctx.json(200, { items: d().swipe_files.filter((f) => !f.deleted_at).sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(folderOut) }));
  r.post('/api/swipe-files', async (ctx) => {
    const name = cleanName((await ctx.body()).name, L.nameChars);
    if (d().swipe_files.filter((f) => !f.deleted_at).length >= L.folders) fail(400, 'limit', `You can have up to ${L.folders} Swipe Files`);
    if (d().swipe_files.some((f) => !f.deleted_at && f.name.toLowerCase() === name.toLowerCase())) fail(409, 'exists', 'You already have a Swipe File with that name');
    const t = S.now();
    const f = { id: S.uuid(), name, created_at: t, updated_at: t, shared: false, with_affiliate: false, share_token: null, deleted_at: null };
    d().swipe_files.push(f); S.save();
    ctx.json(201, folderOut(f));
  });
  r.get('/api/swipe-files/:id', (ctx) => { const f = findFolder(ctx.params.id); ctx.json(200, { folder: folderOut(f), ads: adsOf(f).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(adOut), limits: L }); });
  r.patch('/api/swipe-files/:id', async (ctx) => {
    const f = findFolder(ctx.params.id);
    const name = cleanName((await ctx.body()).name, L.nameChars);
    if (d().swipe_files.some((x) => !x.deleted_at && x.id !== f.id && x.name.toLowerCase() === name.toLowerCase())) fail(409, 'exists', 'You already have a Swipe File with that name');
    f.name = name; touch(f);
    ctx.json(200, folderOut(f));
  });
  r.post('/api/swipe-files/:id/delete', (ctx) => {
    const f = findFolder(ctx.params.id);
    for (const a of adsOf(f)) { S.removeFile(a.media_url); a.removed_at = S.now(); }
    f.deleted_at = S.now(); f.shared = false; S.save();
    ctx.json(200, { id: f.id, deleted: true });
  });
  r.post('/api/swipe-files/:id/share', async (ctx) => {
    const f = findFolder(ctx.params.id);
    const { affiliate } = await ctx.body();
    f.shared = true; f.with_affiliate = Boolean(affiliate);
    f.share_token ||= S.uuid().replace(/-/g, '').slice(0, 24);
    touch(f);
    ctx.json(200, folderOut(f));
  });
  r.post('/api/swipe-files/:id/unshare', (ctx) => { const f = findFolder(ctx.params.id); f.shared = false; touch(f); ctx.json(200, folderOut(f)); });

  // Save an ad: a file (raw body), a plan's winning ad ({from_plan}), or a Meta Ads Library link ({url}).
  r.post('/api/swipe-files/:id/ads', async (ctx) => {
    const f = findFolder(ctx.params.id);
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0];
    if (type !== 'application/json') {
      const a = addAd(f, { buf: await ctx.raw(), type, name: decodeURIComponent(ctx.req.headers['x-file-name'] || 'ad') });
      return ctx.json(201, { ad: adOut(a) });
    }
    const body = await ctx.body();
    if (body.from_plan) {
      const p = areas.plans.find(body.from_plan);
      const ra = p.reference_ad || fail(400, 'no_ad', 'That swipe has no winning ad yet');
      const src = S.filePath(ra.url) || fail(404, 'gone', 'That ad file is gone');
      const ext = path.extname(src).slice(1);
      const mime = Object.entries(EXT).find(([, e]) => e === ext)?.[0] || (ra.kind === 'image' ? 'image/png' : 'video/mp4');
      const a = addAd(f, { buf: fs.readFileSync(src), type: mime, name: ra.name, source: 'plan', source_url: ra.source_url || p.source_url || null, copy: ra.copy || null });
      return ctx.json(201, { ad: adOut(a) });
    }
    if (body.url) fail(422, 'link_failed', "That link couldn't be read here. Download the ad and drop the file instead");
    fail(400, 'bad_request', 'Send a file, a link or a plan');
  });
  partUploads(r, S, '/api/swipe-files/:id', (ctx) => findFolder(ctx.params.id), (ctx, f, up, buf) => ({ ad: adOut(addAd(f, { buf, type: up.type, name: up.name })) }));

  r.post('/api/swipe-ads/:id/remove', (ctx) => {
    const a = findAd(ctx.params.id);
    S.removeFile(a.media_url); a.removed_at = S.now();
    const f = d().swipe_files.find((x) => x.id === a.folder_id); if (f) touch(f); else S.save();
    ctx.json(200, { id: a.id, removed: true });
  });

  // Remake for your brand: a new swipe plan with this saved ad as its winning ad.
  function swipeFromAd(a, { brand_id = null, angle = '', avatar = '' } = {}) {
    const p = areas.plans.newPlan({ name: `Swipe of ${a.name}`.slice(0, 80), kind: 'swipe' });
    const src = S.filePath(a.media_url) || fail(404, 'gone', "That ad's file isn't downloaded yet. Try again in a minute");
    areas.plans.setReference(p, fs.readFileSync(src), a.mime, a.name);
    p.reference_ad.source_url = a.source_url; p.reference_ad.copy = a.copy;
    if (a.copy?.body) { p.script_text = a.copy.body; }
    p.source_url = a.source_url;
    if (brand_id) areas.plans.applyPage1(p, { brand_id });
    else { const brands = d().brands; if (brands.length === 1) p.brand_id = brands[0].id; }
    if (angle) p.angle = String(angle).slice(0, 600);
    if (avatar) p.avatar = String(avatar).slice(0, 600);
    S.save();
    return p;
  }
  r.post('/api/swipe-ads/:id/swipe', async (ctx) => {
    const p = swipeFromAd(findAd(ctx.params.id), await ctx.body());
    ctx.json(200, { plan_id: p.id });
  });

  return { findFolder, findAd, adsOf, folderOut, adOut, addAd, swipeFromAd };
}
