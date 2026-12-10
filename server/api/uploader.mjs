// Ad Uploader: /api/uploader..., /api/launches/..., /api/launch-ads/..., /api/launch-requests/...
// GET /api/uploader's empty shape is recorded from live; the rules (plan, settings, ad fields, ad names, snapshot,
// launch problems, the Meta build) are the live app's own shared/launch-spec.js. Nothing here talks to Meta: as on
// live, the AI agent builds the drafts in the user's Meta account through Meta's own connector.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import { fail } from '../http-router.mjs';
import { partUploads } from './brands.mjs';

export async function uploaderApi(r, S, areas, { SITE }) {
  const L = await import(pathToFileURL(path.join(SITE, 'shared', 'launch-spec.js')).href);
  const d = () => S.db;
  const up = () => d().uploader;
  const openRefresh = () => d().launch_requests.find((q) => q.kind === 'refresh' && q.status === 'open') || null;
  const lastRefresh = () => d().launch_requests.filter((q) => q.kind === 'refresh').sort((a, b) => b.created_at.localeCompare(a.created_at))[0] || null;
  const adOut = (a) => ({
    id: a.id, name: a.name, kind: a.kind, mime: a.mime, bytes: a.bytes, url: a.url, thumb_url: a.thumb_url || (a.kind === 'image' ? a.url : a.poster_url || null),
    poster_url: a.poster_url || null, expired: false, state: a.state || null, primary_text: a.primary_text || '', headline: a.headline || '',
    description: a.description || '', cta: a.cta || L.DEFAULT_CTA, ad_set_key: a.ad_set_key || null, source: a.source, task_id: a.task_id || null, output_id: a.output_id || null,
    meta_ad_id: a.meta_ad_id || null, reason: a.reason || null,
  });
  const draftAds = () => d().launch_ads.filter((a) => !a.launch_id).sort((a, b) => a.order - b.order);
  const draftOut = () => (d().launch_draft || draftAds().length ? { plan: d().launch_draft?.plan || L.newPlan(''), ads: draftAds().map(adOut) } : null);
  const launchOut = (l) => ({ id: l.id, status: l.status, plan: l.plan, campaign: l.plan?.campaign || null, ads: d().launch_ads.filter((a) => a.launch_id === l.id).sort((a, b) => a.order - b.order).map(adOut), summary: l.summary || null, created_at: l.created_at, done_at: l.done_at || null, meta_campaign_id: l.meta_campaign_id || null, ad_set_ids: l.ad_set_ids || {} });
  const view = () => ({ snapshot: up().snapshot, refreshed_at: up().refreshed_at, settings: up().settings, refresh: lastRefresh() && { id: lastRefresh().id, status: lastRefresh().status, created_at: lastRefresh().created_at, dismiss_reason: lastRefresh().reason ?? null }, draft: draftOut(), launches: d().launches.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 20).map(launchOut) });
  const ensureDraft = () => { d().launch_draft ||= { plan: L.newPlan(up().snapshot?.accounts?.[0]?.id || ''), updated_at: S.now() }; return d().launch_draft; };
  const findAd = (id) => d().launch_ads.find((a) => a.id === id) || fail(404, 'not_found', 'That ad was not found');
  const draftAd = (id) => { const a = findAd(id); if (a.launch_id) fail(409, 'sent', 'An ad in a batch that was already sent can\'t be changed'); return a; };

  function addAd({ buf, mime, filename, ad_set_key = null, source = 'upload', task_id = null, output_id = null, url = null }) {
    const kind = L.MEDIA_TYPES[mime] || (/\.mov$/i.test(filename) ? 'video' : null);
    if (!kind) fail(400, 'bad_type', 'Add a PNG, JPG or GIF image or an MP4 or MOV video');
    if (draftAds().length >= L.LAUNCH_LIMITS.adsPerBatch) fail(400, 'limit', `A batch holds up to ${L.LAUNCH_LIMITS.adsPerBatch} ads`);
    ensureDraft();
    const id = S.uuid();
    const a = {
      id, launch_id: null, name: L.adNameFrom(filename, draftAds().map((x) => x.name)), kind, mime, bytes: buf ? buf.length : null,
      url: url || S.putFile('launch', id, L.MEDIA_EXT[mime] || 'mp4', buf), poster_url: null, primary_text: '', headline: '', description: '', cta: L.DEFAULT_CTA,
      ad_set_key: ad_set_key || null, source, task_id, output_id, order: draftAds().length, created_at: S.now(), state: null,
    };
    d().launch_ads.push(a); S.save();
    return a;
  }

  r.get('/api/uploader', (ctx) => ctx.json(200, view()));
  r.post('/api/uploader/refresh', (ctx) => {
    const q = openRefresh() || { id: S.uuid(), kind: 'refresh', status: 'open', created_at: S.now(), closed_at: null };
    if (!d().launch_requests.includes(q)) { d().launch_requests.push(q); S.save(); }
    ctx.json(200, { request: { id: q.id, kind: 'refresh', status: q.status, created_at: q.created_at } });
  });
  r.put('/api/uploader/settings', async (ctx) => {
    const { ad_account_id, settings } = await ctx.body();
    const key = String(ad_account_id || '').replace(/^act_/, '');
    const merged = L.cleanSettings({ ...(up().settings[key] || L.defaultSettings()), ...(settings || {}) });
    up().settings[key] = merged; S.save();
    ctx.json(200, { ad_account_id: key, settings: merged });
  });

  r.put('/api/launches/draft', async (ctx) => {
    const { plan } = await ctx.body();
    const dr = ensureDraft();
    dr.plan = L.cleanPlan({ ...dr.plan, ...(plan || {}) }); dr.updated_at = S.now(); S.save();
    ctx.json(200, { draft: draftOut() });
  });
  r.post('/api/launches/draft/clear', (ctx) => {
    for (const a of draftAds()) d().launch_ads.splice(d().launch_ads.indexOf(a), 1);
    const acct = d().launch_draft?.plan?.ad_account_id || '';
    d().launch_draft = null; S.save();
    ctx.json(200, { draft: null, ad_account_id: acct });
  });
  r.post('/api/launches/draft/ads', async (ctx) => {
    const a = addAd({ buf: await ctx.raw(), mime: String(ctx.req.headers['content-type'] || '').split(';')[0], filename: decodeURIComponent(ctx.req.headers['x-file-name'] || 'ad'), ad_set_key: ctx.req.headers['x-ad-set'] || null });
    ctx.json(201, { ad: adOut(a) });
  });
  partUploads(r, S, '/api/launches/draft', () => true, (ctx, _o, u, buf) => ({ ad: adOut(addAd({ buf, mime: u.type, filename: u.name, ad_set_key: u.ad_set || null })) }));
  r.post('/api/launches/draft/order', async (ctx) => {
    const { ads = [] } = await ctx.body();
    ads.forEach((x, i) => { const a = d().launch_ads.find((y) => y.id === x.id && !y.launch_id); if (a) { a.order = i; if ('ad_set_key' in x) a.ad_set_key = x.ad_set_key || null; } });
    let n = ads.length; for (const a of draftAds()) if (!ads.some((x) => x.id === a.id)) a.order = n++;
    S.save();
    ctx.json(200, { ads: draftAds().map((a) => ({ id: a.id, ad_set_key: a.ad_set_key })) });
  });
  r.post('/api/launches/draft/copy', async (ctx) => {
    const { from, to, fields = [] } = await ctx.body();
    const src = draftAd(from);
    const keys = fields.filter((f) => L.COPY_FIELDS.some(([k]) => k === f));
    const targets = to === 'all' ? draftAds().filter((a) => a.id !== src.id) : [draftAd(to)];
    for (const a of targets) for (const k of keys) a[k] = src[k];
    S.save();
    ctx.json(200, { ads: targets.map(adOut) });
  });
  r.post('/api/launch-ads/:id', async (ctx) => {
    const a = draftAd(ctx.params.id);
    const b = await ctx.body();
    const clean = L.cleanAdFields(b);
    if (typeof b.primary_text === 'string' && b.primary_text.length > 63206) fail(400, 'too_long', 'The primary text is over 63,206 characters');
    if ('name' in b) {
      const n = String(b.name || '').trim();
      if (!n) fail(400, 'bad_name', 'Every ad needs a name');
      if (draftAds().some((x) => x.id !== a.id && x.name.toLowerCase() === n.toLowerCase())) fail(409, 'exists', 'Another ad in this batch has that name');
    }
    Object.assign(a, clean);
    if ('ad_set_key' in b) a.ad_set_key = b.ad_set_key || null;
    S.save();
    ctx.json(200, { ad: adOut(a) });
  });
  r.post('/api/launch-ads/:id/poster', async (ctx) => {
    const a = draftAd(ctx.params.id);
    a.poster_url = S.putFile('launch', `${a.id}-poster`, 'jpg', await ctx.raw()); S.save();
    ctx.json(200, { ad: adOut(a) });
  });
  r.post('/api/launch-ads/:id/remove', (ctx) => {
    const a = draftAd(ctx.params.id);
    d().launch_ads.splice(d().launch_ads.indexOf(a), 1); S.save();
    ctx.json(200, { id: a.id, removed: true });
  });

  // Launch Ads: checked as the tab checks it, then handed to the AI agent as a launch request (drafts only).
  function launchDraft() {
    const dr = d().launch_draft || fail(422, 'not_ready', 'Add your ads first');
    const ads = draftAds();
    if (!ads.length) fail(422, 'not_ready', 'Add your ads first');
    const plan = L.cleanPlan(dr.plan);
    const account = L.findAccount(up().snapshot, plan.ad_account_id);
    const problems = L.launchProblems({ plan, ads: ads.map(adOut), settings: up().settings[plan.ad_account_id], account });
    if (problems.length) fail(422, 'not_ready', problems[0]);
    const l = { id: S.uuid(), kind: 'launch', status: 'open', plan, created_at: S.now(), closed_at: null, meta_campaign_id: null, ad_set_ids: {} };
    d().launches.push(l);
    d().launch_requests.push(l);
    for (const a of ads) { a.launch_id = l.id; a.state = 'queued'; }
    d().launch_draft = null; S.save();
    return l;
  }
  r.post('/api/launches/draft/launch', (ctx) => { const l = launchDraft(); ctx.json(200, { request: { id: l.id, status: l.status, created_at: l.created_at } }); });
  function retry(l) {
    if (l.status === 'open') fail(409, 'busy', 'This batch is still with your AI agent');
    const failed = d().launch_ads.filter((a) => a.launch_id === l.id && a.state === 'failed');
    if (!failed.length) fail(400, 'nothing', 'No ad in this batch failed');
    for (const a of failed) { a.state = 'queued'; a.reason = null; }
    l.status = 'open'; l.closed_at = null; l.summary = null; S.save();
    return l;
  }
  r.post('/api/launches/:id/retry', (ctx) => {
    const l = d().launches.find((x) => x.id === ctx.params.id) || fail(404, 'not_found', 'That batch was not found');
    ctx.json(200, { request: launchOut(retry(l)) });
  });
  function dismissLaunchRequest(q, reason) {
    if (q.status !== 'open') fail(409, 'closed', 'That request is already closed');
    q.status = q.kind === 'launch' ? 'done' : 'dismissed'; q.reason = reason; q.closed_at = S.now();
    if (q.kind === 'launch') { q.summary = reason; for (const a of d().launch_ads.filter((x) => x.launch_id === q.id && !['staged', 'launched'].includes(x.state))) { a.state = 'failed'; a.reason = reason; } }
    S.save();
  }
  r.post('/api/launch-requests/:id/dismiss', async (ctx) => {
    const q = d().launch_requests.find((x) => x.id === ctx.params.id) || fail(404, 'not_found', 'That request was not found');
    dismissLaunchRequest(q, String((await ctx.body()).reason || 'Cancelled').slice(0, 400));
    ctx.json(200, { id: q.id, status: q.status });
  });

  // Copying a finished clip or ad into the draft (add_launch_ad).
  function addFromClip({ task_id, output_id, ad_set_key }) {
    if (Boolean(task_id) === Boolean(output_id)) fail(400, 'bad_request', 'Send output_id or task_id, not both');
    let src; let name; let mime;
    if (task_id) {
      const t = d().tasks.find((x) => x.id === task_id) || fail(404, 'not_found', 'That clip was not found');
      if (t.state !== 'success' || !t.url) fail(400, 'not_done', 'That clip is not finished');
      src = t.url; mime = t.content_type || (t.kind === 'video' ? 'video/mp4' : 'image/png'); name = `${t.label || 'clip'}.${t.url.split('.').pop()}`;
    } else {
      const o = d().edit_outputs.find((x) => x.id === output_id) || fail(404, 'not_found', 'That ad was not found');
      if (o.state !== 'done') fail(400, 'not_done', 'That ad is not finished');
      src = o.url; mime = 'video/mp4'; name = `${o.name}.mp4`;
    }
    if (!L.MEDIA_TYPES[mime]) fail(400, 'bad_type', 'Only PNG, JPG and GIF images and MP4 and MOV videos can be ads');
    const p = S.filePath(src);
    return addAd({ buf: p ? fs.readFileSync(p) : null, mime, filename: name, ad_set_key, source: task_id ? 'clip' : 'output', task_id: task_id || null, output_id: output_id || null });
  }

  return { view, draftOut, draftAds, adOut, launchOut, ensureDraft, addAd, addFromClip, draftAd, launchDraft, retry, dismissLaunchRequest, openRefresh, L };
}
