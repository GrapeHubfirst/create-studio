// The clone's MCP endpoint (POST /mcp), mirrored from the live Create Studio MCP server.
//
// mcp-capture/live.json  — what the live server advertises: initialize result (serverInfo, capabilities,
//                          instructions) and tools/list (all 95 tools, names/descriptions/schemas/annotations as-is).
// mcp-capture/calls.json — live outputs of the read-only tools (annotations.readOnlyHint), keyed by
//                          "<tool> <sorted args JSON>"; replayed verbatim with the caller's JSON-RPC id.
// Refresh both with verify/mcp-capture.mjs and verify/mcp-record.mjs.
//
// Same transport as live: stateless Streamable HTTP, JSON responses, notifications → 202, GET → 405.
// Differences, on purpose: no OAuth (local only, any or no token is accepted), and tools that change the account
// (readOnlyHint false) are not run — they answer with an isError result saying so.
import fs from 'node:fs';
import path from 'node:path';

export function createMcp(root, getTools = () => null) {
  const CAP = path.join(root, 'mcp-capture');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(CAP, f), 'utf8'));
  let live, calls, tools, byName;
  const load = () => {
    live = read('live.json');
    calls = fs.existsSync(path.join(CAP, 'calls.json')) ? read('calls.json') : {};
    tools = structuredClone(live.tools.items);
    // Rendr's agent guide (tryrendr.com/agent-setup.md) uses tools and arguments the recorded Create Studio list lacks.
    const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
    const wait = tools.find((t) => t.name === 'wait_for_regen_requests');
    if (wait) {
      wait.inputSchema ||= { type: 'object', properties: {} };
      Object.assign(wait.inputSchema.properties ||= {}, {
        session_watch: { type: 'boolean', description: 'Hold this one call open and listen for new requests and ready media. Omit timeout_seconds with it.' },
        known_request_ids: { type: 'array', items: { type: 'string' }, description: 'Ids of open requests you are already handling, so only new ones end the watch.' },
      });
    }
    const extra = [
      { name: 'list_models', description: 'The image, video and audio models this studio can make with, with each one\'s ratios, resolutions, durations and defaults. Call it before create_batch.', inputSchema: { type: 'object', properties: {} }, annotations: ro },
      { name: 'acknowledge_ready_media', description: 'Mark ready media (finished clips and ads that wait_for_regen_requests returned in ready_media) as handled, so the next watch does not return them again.', inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, description: 'The ready_media ids you handled.' } }, required: ['ids'] }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
    ];
    for (const t of extra) if (!tools.some((x) => x.name === t.name)) tools.push(t);
    byName = new Map(tools.map((t) => [t.name, t]));
  };
  load();
  const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];
  const key = (n, a) => n + ' ' + JSON.stringify(Object.fromEntries(Object.entries(a || {}).sort()));
  const textResult = (text, isError) => ({ content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) });

  async function handle(msg) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid Request' } };
    }
    const isNotification = msg.id === undefined;
    if (isNotification) return null;
    const ok = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
    const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
    const p = msg.params || {};
    switch (msg.method) {
      case 'initialize': {
        const r = structuredClone(live.initialize.msg.result);
        if (SUPPORTED.includes(p.protocolVersion)) r.protocolVersion = p.protocolVersion;
        return ok(r);
      }
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools });
      case 'tools/call': {
        const tool = byName.get(p.name);
        if (!tool) return fail(-32602, `Unknown tool: ${p.name}`);
        const missing = (tool.inputSchema?.required || []).find((k) => p.arguments?.[k] === undefined || p.arguments?.[k] === null);
        if (missing) return ok(textResult(`arguments.${missing} is required`, true));
        // Local tools first (server/mcp-tools.mjs, on the same store as the tabs), then the live recordings.
        const ran = await getTools()?.run(p.name, p.arguments || {});
        if (ran) return ok(ran);
        const rec = calls[key(p.name, p.arguments)];
        if (rec?.result) return ok(rec.result);
        if (rec?.error) return { jsonrpc: '2.0', id: msg.id, error: rec.error };
        if (tool.annotations?.readOnlyHint === true) {
          return ok(textResult(`Not in the local clone: ${p.name} was not recorded from the live site with these arguments.`, true));
        }
        return ok(textResult(`Not in the local clone: ${p.name} changes your Create Studio account, so the local copy does not run it.`, true));
      }
      default: return fail(-32601, `Method not found: ${msg.method}`);
    }
  }

  // Node http handler for /mcp. Returns true when it answered.
  return async function mcpRoute(req, res, readRaw) {
    if (req.method === 'GET' || req.method === 'DELETE') {
      res.writeHead(405, { Allow: 'POST', 'Content-Length': 0 });
      res.end();
      return true;
    }
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return true; }
    load(); // pick up a fresh capture without a restart
    let body;
    try { body = JSON.parse(await readRaw(req)); } catch {
      const out = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
      res.writeHead(400, { 'Content-Type': 'application/json', 'Content-Length': out.length });
      res.end(out);
      return true;
    }
    const replies = (await Promise.all((Array.isArray(body) ? body : [body]).map(handle))).filter(Boolean);
    if (!replies.length) { res.writeHead(202, { 'Content-Length': 0 }); res.end(); return true; }
    const out = Buffer.from(JSON.stringify(Array.isArray(body) ? replies : replies[0]));
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': out.length });
    res.end(out);
    return true;
  };
}
