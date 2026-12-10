// Tiny HTTP router for the clone's local /api (not the provider router in router.mjs).
// Routes are [method, '/api/brands/:id', handler]; handlers answer through ctx.json, and errors use live's shape
// { error, message }.
export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const fail = (status, code, message) => { throw new HttpError(status, code, message); };

export function createHttpRouter() {
  const routes = [];
  const add = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-z_]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, handler });
  };
  async function handle(req, res, url) {
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      let rawBuf = null;
      const raw = async () => {
        if (rawBuf) return rawBuf;
        const chunks = [];
        for await (const c of req) chunks.push(c);
        return (rawBuf = Buffer.concat(chunks));
      };
      const ctx = {
        req, res, url, params, query: url.searchParams, raw,
        body: async () => { const b = await raw(); if (!b.length) return {}; try { return JSON.parse(b.toString('utf8')); } catch { fail(400, 'bad_json', 'Send JSON'); } },
        json: (status, obj) => { const out = Buffer.from(JSON.stringify(obj)); res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': out.length }); res.end(out); },
      };
      try { await r.handler(ctx); }
      catch (e) {
        const status = e instanceof HttpError ? e.status : 500;
        const out = Buffer.from(JSON.stringify({ error: e.code || 'server_error', message: e.message || 'Something went wrong' }));
        if (!res.headersSent) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': out.length }); res.end(out); }
        if (status === 500) console.error(e);
      }
      return true;
    }
    return false;
  }
  return { add, handle, get: (p, h) => add('GET', p, h), post: (p, h) => add('POST', p, h), put: (p, h) => add('PUT', p, h), patch: (p, h) => add('PATCH', p, h), del: (p, h) => add('DELETE', p, h) };
}
