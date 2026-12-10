// router.mjs — dispatch a generation across the provider chain.
//
// Two levels of failover:
//   * inside a provider — KeyStore.withKey walks that provider's accounts and
//     rotates on revoked / out-of-credit / rate-limited (a bad request does not
//     burn accounts).
//   * across providers — the model key's route chain: the registry's own
//     provider first, then each failsafe route in order, so a dead provider or
//     a missing model there never takes the model down with it.

import { routesFor, pendingAdapters } from './providers/registry.mjs';

export function createRouter({ providers, models, store, log = console.log }) {
  async function dispatch(req) {
    const chain = routesFor(req.modelKey, models).filter((r) => !(req.skip || []).includes(r.provider));
    const tried = [];

    for (const route of chain) {
      const adapter = providers[route.provider];
      if (!adapter) {
        tried.push({
          provider: route.provider,
          outcome: 'no-adapter',
          note: pendingAdapters[route.provider]?.note || 'adapter not implemented yet',
        });
        continue;
      }
      if (adapter.keyless) {
        try {
          const spec = adapter.build(req, { models, route });
          const result = await adapter.submit(spec, { key: { secret: null } });
          return { route, account: { id: route.provider }, result, tried };
        } catch (e) {
          tried.push({ provider: route.provider, outcome: 'failed', error: String(e.message || e) });
          log(`[router] ${route.provider} failed: ${e.message} -> next route`);
          continue;
        }
      }
      if (!store.has(route.provider)) {
        tried.push({ provider: route.provider, outcome: 'no-key' });
        continue;
      }

      try {
        const { result, account, attempts } = await store.withKey(
          route.provider,
          async (secret, acct) => {
            const spec = adapter.build(req, { models, route });
            const out = await adapter.submit(spec, { key: { secret, ...acct }, fetchImpl: globalThis.fetch });
            return out;
          }
        );
        if (attempts?.length) {
          tried.push({ provider: route.provider, outcome: 'rotated', attempts });
        }
        return { route, account, result, tried };
      } catch (e) {
        tried.push({ provider: route.provider, outcome: e.code || 'failed', error: String(e.message || e) });
        log(`[router] ${route.provider} failed: ${e.message} -> next route`);
      }
    }

    const detail = tried.map((t) => `${t.provider}:${t.outcome}`).join(', ');
    throw Object.assign(new Error(`no usable route for ${req.modelKey} (${detail})`), { tried });
  }

  /** Which providers could serve this model right now, in order. */
  function plan(modelKey) {
    return routesFor(modelKey, models).map((r) => ({
      ...r,
      adapter: !!providers[r.provider],
      hasKey: store.has(r.provider),
      accounts: store.count(r.provider),
    }));
  }

  return { dispatch, plan };
}
