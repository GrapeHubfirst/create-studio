// Brands tab: /api/brands... Shapes recorded from live (mcp-capture/api-probes.json, clone-probe run).
import { fail } from '../http-router.mjs';
import { EXT } from '../store.mjs';
import zlib from 'node:zlib';

export const BRAND_LIMITS = { brands: 50, nameChars: 80, fileNameChars: 200, files: 40, chars: 1000000, fileChars: 200000, pdfBytes: 52428800, textBytes: 26214400, photos: 30, photoBytes: 20971520, readChars: 30000, readingMs: 600000, broll: 50, brollBytes: 1073741824 };
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const BROLL_TYPES = ['video/mp4', 'video/quicktime'];

export function brandsApi(r, S) {
  const d = () => S.db;
  const find = (id) => d().brands.find((b) => b.id === id) || fail(404, 'not_found', 'That brand was not found');
  const files = (id) => d().brand_files.filter((f) => f.brand_id === id);
  const photos = (id) => d().brand_photos.filter((p) => p.brand_id === id);
  const broll = (id) => d().brand_broll.filter((x) => x.brand_id === id);
  const chars = (id) => files(id).reduce((a, f) => a + (f.chars || 0), 0);
  const touch = (b) => { b.updated_at = S.now(); S.save(); };

  const view = (id) => {
    const b = find(id);
    return {
      brand: { id: b.id, name: b.name, created_at: b.created_at, updated_at: b.updated_at },
      files: files(id).map((f) => ({ id: f.id, name: f.name, kind: f.kind, chars: f.chars, state: f.state, created_at: f.created_at })),
      photos: photos(id).map((p) => ({ ref_id: p.ref_id, name: p.name, preview_url: p.url })),
      broll: broll(id).map((x) => ({ broll_id: x.broll_id, name: x.name, preview_url: x.url })),
      chars: chars(id),
      limits: BRAND_LIMITS,
    };
  };
  const row = (b) => ({ id: b.id, name: b.name, files: files(b.id).length, chars: chars(b.id), photos: photos(b.id).length, broll: broll(b.id).length, photo_previews: photos(b.id).slice(0, 4).map((p) => p.url), created_at: b.created_at, updated_at: b.updated_at });
  const fileName = (ctx) => { try { return decodeURIComponent(ctx.req.headers['x-file-name'] || '') || 'file'; } catch { return 'file'; } };
  const cleanName = (n, max) => {
    const name = String(n ?? '').trim();
    if (!name) fail(400, 'bad_name', 'Give it a name');
    if (name.length > max) fail(400, 'bad_name', `Keep the name to ${max} characters`);
    return name;
  };

  r.get('/api/brands', (ctx) => ctx.json(200, { items: [...d().brands].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(row), limits: BRAND_LIMITS }));

  r.post('/api/brands', async (ctx) => {
    const { name } = await ctx.body();
    const n = cleanName(name, BRAND_LIMITS.nameChars);
    if (d().brands.length >= BRAND_LIMITS.brands) fail(400, 'limit', `You can have up to ${BRAND_LIMITS.brands} brands`);
    if (d().brands.some((b) => b.name.toLowerCase() === n.toLowerCase())) fail(409, 'exists', 'You already have a brand with that name');
    const t = S.now();
    const b = { id: S.uuid(), name: n, created_at: t, updated_at: t };
    d().brands.push(b); S.save();
    ctx.json(201, { id: b.id, name: b.name });
  });

  r.get('/api/brands/:id', (ctx) => ctx.json(200, view(ctx.params.id)));

  r.patch('/api/brands/:id', async (ctx) => {
    const b = find(ctx.params.id);
    const { name } = await ctx.body();
    if (name !== undefined) {
      const n = cleanName(name, BRAND_LIMITS.nameChars);
      if (d().brands.some((x) => x.id !== b.id && x.name.toLowerCase() === n.toLowerCase())) fail(409, 'exists', 'You already have a brand with that name');
      b.name = n;
    }
    touch(b);
    ctx.json(200, view(b.id));
  });

  r.post('/api/brands/:id/delete', (ctx) => {
    const b = find(ctx.params.id);
    for (const x of [...photos(b.id), ...broll(b.id)]) S.removeFile(x.url);
    for (const f of files(b.id)) S.removeFile(f.url);
    const db = d();
    db.brand_files = db.brand_files.filter((f) => f.brand_id !== b.id);
    db.brand_photos = db.brand_photos.filter((p) => p.brand_id !== b.id);
    db.brand_broll = db.brand_broll.filter((x) => x.brand_id !== b.id);
    db.brands = db.brands.filter((x) => x.id !== b.id);
    for (const p of db.plans) if (p.brand_id === b.id) p.brand_id = null;
    S.save();
    ctx.json(200, { id: b.id, deleted: true });
  });

  // A file: pasted text ({name, text}) or an uploaded TXT / MD / PDF (raw body with X-File-Name).
  r.post('/api/brands/:id/files', async (ctx) => {
    const b = find(ctx.params.id);
    if (files(b.id).length >= BRAND_LIMITS.files) fail(400, 'limit', `A brand holds up to ${BRAND_LIMITS.files} files`);
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0];
    let rec;
    if (type === 'application/json') {
      const { name, text } = await ctx.body();
      const t = String(text ?? '').trim();
      if (!t) fail(400, 'empty', 'Paste some text first');
      if (t.length > BRAND_LIMITS.fileChars) fail(400, 'too_long', `A file holds up to ${BRAND_LIMITS.fileChars.toLocaleString('en-US')} characters`);
      rec = { kind: 'pasted', name: cleanName(name || 'Pasted text', BRAND_LIMITS.fileNameChars), text: t };
    } else {
      const buf = await ctx.raw();
      const name = cleanName(fileName(ctx), BRAND_LIMITS.fileNameChars);
      const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] || EXT[type] || '').toLowerCase();
      let text = '';
      if (ext === 'pdf' || type === 'application/pdf') {
        if (buf.length > BRAND_LIMITS.pdfBytes) fail(400, 'too_big', 'A PDF can be up to 50 MB');
        text = pdfText(buf);
        rec = { kind: 'pdf', name, text, url: S.putFile('brand-files', S.uuid(), 'pdf', buf) };
      } else {
        if (buf.length > BRAND_LIMITS.textBytes) fail(400, 'too_big', 'A text file can be up to 25 MB');
        text = buf.toString('utf8');
        rec = { kind: ext === 'md' ? 'md' : 'txt', name, text: text.slice(0, BRAND_LIMITS.fileChars) };
      }
    }
    const f = { id: S.uuid(), brand_id: b.id, ...rec, chars: rec.text.length, state: 'ready', created_at: S.now() };
    d().brand_files.push(f);
    touch(b);
    ctx.json(201, view(b.id));
  });

  // Read a file's text in pages (MCP get_brand uses the same).
  r.get('/api/brands/:id/files/:fid', (ctx) => {
    const f = files(ctx.params.id).find((x) => x.id === ctx.params.fid) || fail(404, 'not_found', 'That file was not found');
    ctx.json(200, readFile(f, Number(ctx.query.get('from') || 0)));
  });

  r.post('/api/brands/:id/files/:fid/delete', (ctx) => {
    const b = find(ctx.params.id);
    const f = files(b.id).find((x) => x.id === ctx.params.fid) || fail(404, 'not_found', 'That file was not found');
    S.removeFile(f.url);
    d().brand_files = d().brand_files.filter((x) => x.id !== f.id);
    touch(b);
    ctx.json(200, view(b.id));
  });

  r.post('/api/brands/:id/photos', async (ctx) => {
    const b = find(ctx.params.id);
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0];
    if (!PHOTO_TYPES.includes(type)) fail(400, 'bad_type', 'Upload a PNG, JPG or WEBP photo');
    if (photos(b.id).length >= BRAND_LIMITS.photos) fail(400, 'limit', `A brand holds up to ${BRAND_LIMITS.photos} product photos`);
    const buf = await ctx.raw();
    if (buf.length > BRAND_LIMITS.photoBytes) fail(400, 'too_big', 'A photo can be up to 20 MB');
    const ref = addReference(S, { buf, type, name: fileName(ctx), source: 'brand' });
    d().brand_photos.push({ ref_id: ref.id, brand_id: b.id, name: ref.name, url: ref.url, created_at: S.now() });
    touch(b);
    ctx.json(201, view(b.id));
  });

  r.post('/api/brands/:id/photos/:rid/delete', (ctx) => {
    const b = find(ctx.params.id);
    const p = photos(b.id).find((x) => x.ref_id === ctx.params.rid) || fail(404, 'not_found', 'That photo was not found');
    d().brand_photos = d().brand_photos.filter((x) => x.ref_id !== p.ref_id);
    touch(b);
    ctx.json(200, view(b.id));
  });

  const addBroll = (b, buf, type, name) => {
    if (!BROLL_TYPES.includes(type)) fail(400, 'bad_type', 'Upload B-roll as an MP4 or MOV video');
    if (broll(b.id).length >= BRAND_LIMITS.broll) fail(400, 'limit', `A brand holds up to ${BRAND_LIMITS.broll} B-roll clips`);
    const id = S.uuid();
    d().brand_broll.push({ broll_id: id, brand_id: b.id, name, type, url: S.putFile('brand-broll', id, EXT[type], buf), created_at: S.now() });
    touch(b);
  };
  r.post('/api/brands/:id/broll', async (ctx) => {
    const b = find(ctx.params.id);
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0];
    addBroll(b, await ctx.raw(), type, fileName(ctx));
    ctx.json(201, view(b.id));
  });
  partUploads(r, S, '/api/brands/:id/broll', (ctx) => find(ctx.params.id), (ctx, b, up, buf) => { addBroll(b, buf, up.type, up.name); return view(b.id); });

  r.post('/api/brands/:id/broll/:bid/delete', (ctx) => {
    const b = find(ctx.params.id);
    const x = broll(b.id).find((y) => y.broll_id === ctx.params.bid) || fail(404, 'not_found', 'That clip was not found');
    S.removeFile(x.url);
    d().brand_broll = d().brand_broll.filter((y) => y.broll_id !== x.broll_id);
    touch(b);
    ctx.json(200, view(b.id));
  });

  return { view, row, readFile };
}

export function readFile(f, from = 0) {
  const READ = BRAND_LIMITS.readChars;
  const text = f.text || '';
  const to = Math.min(text.length, from + READ);
  return { file_id: f.id, name: f.name, from, to, chars: text.length, text: text.slice(from, to), next_from: to < text.length ? to : null };
}

// A reference image (ref_id): brand photos, uploads used as references, add_reference_from_url / _from_clip.
export function addReference(S, { buf, type, name, source, url }) {
  const id = S.uuid();
  const ref = { id, name: name || 'image', type, source, url: url || S.putFile('refs', id, EXT[type] || 'png', buf), created_at: S.now() };
  S.db.references.push(ref);
  S.save();
  return ref;
}

// Files over 95 MB go up in parts: POST <base>/uploads {name,type,size} → {token, parts, part_bytes};
// PUT <base>/uploads/<n> (X-Upload-Token) → {part, etag}; POST <base>/uploads/complete {token, parts}.
export function partUploads(r, S, base, owner, finish) {
  const PART = 50 * 1024 * 1024;
  r.post(`${base}/uploads`, async (ctx) => {
    owner(ctx);
    const { name, type, size } = await ctx.body();
    const token = S.uuid();
    const parts = Math.max(1, Math.ceil(Number(size || 0) / PART));
    S.db.part_uploads[token] = { name, type, size, parts, dir: S.putFile('parts', token, '', Buffer.alloc(0)) };
    S.save();
    ctx.json(200, { token, parts, part_bytes: PART });
  });
  r.put(`${base}/uploads/:n`, async (ctx) => {
    owner(ctx);
    const up = S.db.part_uploads[ctx.req.headers['x-upload-token']] || fail(400, 'bad_token', 'That upload has expired. Try again');
    const n = Number(ctx.params.n);
    const buf = await ctx.raw();
    S.putFile('parts', `${ctx.req.headers['x-upload-token']}-${n}`, '', buf);
    ctx.json(200, { part: n, etag: String(buf.length) });
  });
  r.post(`${base}/uploads/complete`, async (ctx) => {
    const o = owner(ctx);
    const { token, parts } = await ctx.body();
    const up = S.db.part_uploads[token] || fail(400, 'bad_token', 'That upload has expired. Try again');
    const bufs = [];
    for (let n = 1; n <= up.parts; n += 1) {
      const p = S.filePath(`/dl/parts/${token}-${n}`) || fail(400, 'missing_part', `Part ${n} is missing`);
      bufs.push((await import('node:fs')).readFileSync(p));
      S.removeFile(`/dl/parts/${token}-${n}`);
    }
    S.removeFile(`/dl/parts/${token}`);
    delete S.db.part_uploads[token];
    ctx.json(200, await finish(ctx, o, up, Buffer.concat(bufs), parts));
  });
}

// Plain-text pull from a PDF's uncompressed and Flate text streams (no dependencies): good enough for scripts
// and brand notes; a scanned PDF gives no text, as on live.
export function pdfText(buf) {
  const out = [];
  const src = buf.toString('latin1');
  const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  while ((m = re.exec(src))) {
    let body = Buffer.from(m[1], 'latin1');
    try { body = zlib.inflateSync(body); } catch {}
    const s = body.toString('latin1');
    const parts = [];
    for (const t of s.matchAll(/\((?:\\.|[^\\)])*\)\s*Tj|\[(?:[^\]]*)\]\s*TJ/g)) {
      const strs = [...t[0].matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map((x) => x[1].replace(/\\([nrtbf()\\])/g, (_, c) => ({ n: '\n', r: '', t: '\t', b: '', f: '' }[c] ?? c)));
      parts.push(strs.join(''));
    }
    if (parts.length) out.push(parts.join(' '));
  }
  return out.join('\n').replace(/[ \t]+\n/g, '\n').trim();
}
