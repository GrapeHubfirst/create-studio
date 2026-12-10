// providers/selftest.mjs — proves the failover chain without touching the network.
//
// Case 1: two KIE accounts, the first is revoked (401) -> the second serves it.
// Case 2: the primary provider has no adapter (fallback route) -> the next route runs.
// Case 3: a provider whose key is dead and a fallback that has no key -> the error
//         lists every route it tried.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KeyStore } from '../keystore.mjs';
import { createRouter } from '../router.mjs';
import { routesFor } from './registry.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'router-selftest-'));
const keysPath = path.join(tmp, 'keys.json');
const healthPath = path.join(tmp, 'health.json');

const store = new KeyStore({ keysPath, healthPath });
store.add('kie', 'revoked-key', 'acct a');
store.add('kie', 'good-key', 'acct b');
store.add('openai', 'oa-key', 'acct c');

const models = {
  'gpt-image-2': { provider: 'openai', kind: 'image', family: 'gpt' },
  'kling-4': { provider: 'kie', kind: 'video', family: 'kievideo' },
};

const calls = [];
const fakeProviders = {
  openai: {
    id: 'openai',
    build: (req) => ({ endpoint: 'images/generations', fields: { model: req.modelKey } }),
    submit: async (spec, { key }) => {
      calls.push({ provider: 'openai', key: key.secret });
      if (key.secret === 'revoked-key') {
        const e = new Error('invalid api key');
        e.status = 401;
        throw e;
      }
      return { state: 'success', url: 'https://example/ok.png', cost: 3 };
    },
  },
  kie: {
    id: 'kie',
    build: (req) => ({ model: req.modelKey, input: {} }),
    submit: async (spec, { key }) => {
      calls.push({ provider: 'kie', key: key.secret });
      if (key.secret === 'revoked-key') {
        const e = new Error('invalid api key');
        e.status = 401;
        throw e;
      }
      return { state: 'queued', providerTaskId: 't-1', cost: 0 };
    },
  },
};

const router = createRouter({ providers: fakeProviders, models, store, log: () => {} });

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  -> ' + extra : ''}`);
  if (!cond) failures++;
};

console.log('case 1: revoked key rotates to the next account of the same provider');
{
  calls.length = 0;
  const out = await router.dispatch({ modelKey: 'kling-4', settings: {}, prompt: 'x' });
  check('used the good account', out.account.id === 'kie-2', out.account.id);
  check('both accounts were tried', calls.length === 2, JSON.stringify(calls.map((c) => c.key)));
  check('revoked account is cooling', store.status('kie').find((s) => s.id === 'kie-1').cooling === true);
}

console.log('\ncase 2: provider without an adapter falls through to the next route');
{
  calls.length = 0;
  const plan = router.plan('gpt-image-2');
  check('route chain has the primary + failsafes', plan.length > 1, JSON.stringify(plan.map((p) => p.provider)));
  const out = await router.dispatch({ modelKey: 'gpt-image-2', settings: {}, prompt: 'x' });
  check('served by a route with an adapter', out.route.provider === 'openai', out.route.provider);
}

console.log('\ncase 3: every route unusable -> the error names each attempt');
{
  const emptyStore = new KeyStore({ keysPath: path.join(tmp, 'k2.json'), healthPath: path.join(tmp, 'h2.json') });
  const solo = { providers: {}, models, store: emptyStore, log: () => {} };
  const r2 = createRouter(solo);
  try {
    await r2.dispatch({ modelKey: 'gpt-image-2', settings: {}, prompt: 'x' });
    check('threw', false);
  } catch (e) {
    check('threw with route detail', Array.isArray(e.tried) && e.tried.length > 0, e.message);
    check('named the missing adapter', e.tried.some((t) => t.outcome === 'no-adapter'));
  }
}

console.log('\nroute chains:');
for (const key of Object.keys(models)) {
  console.log(`  ${key}: ${routesFor(key, models).map((r) => r.provider).join(' -> ')}`);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${failures ? failures + ' FAILURES' : 'all checks passed'}`);
process.exit(failures ? 1 : 0);
