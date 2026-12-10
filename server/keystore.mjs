// Provider key store with multi-account failover.
//
// The clone must never die because one provider account ran out, so every provider holds a
// LIST of accounts. A call is handed to `withKey(provider, fn)`, which walks the healthy
// accounts in order and moves to the next one only when the failure is the KEY's fault
// (revoked, out of credit, rate limited). A 400 from the provider means the request was
// wrong, not the key, so it surfaces at once instead of burning every account on it.
//
// keys.json shape (gitignored):
//   { "kie":        [ { "id": "kie-a", "key": "...", "label": "acct a" }, ... ],
//     "openai":     [ ... ],
//     "elevenlabs": [ ... ] }
// The flat legacy form { "kie": "one-key" } is read too and normalised in memory.
import fs from 'node:fs';
import path from 'node:path';

export const PROVIDERS = ['kie', 'openai', 'elevenlabs'];

// How long an account sits out after each kind of failure.
const COOLDOWN_MS = {
  revoked: 24 * 60 * 60 * 1000, // bad credentials: effectively out until a human fixes it
  no_credit: 60 * 60 * 1000, // empty balance: worth retrying in an hour
  rate_limited: 60 * 1000,
  transient: 15 * 1000,
};

export class AllKeysFailed extends Error {
  constructor(provider, attempts) {
    const why = attempts.length
      ? attempts.map((a) => `${a.id}: ${a.reason}${a.message ? ' (' + a.message + ')' : ''}`).join('; ')
      : 'no key saved';
    super(`Every ${provider} account failed — ${why}`);
    this.code = attempts.length ? 'all_keys_failed' : `no_${provider}_key`;
    this.provider = provider;
    this.attempts = attempts;
  }
}

// A provider said no in a way that is this request's fault, not the key's.
export class ProviderRequestError extends Error {
  constructor(provider, status, message, raw) {
    super(message || `${provider} refused the request`);
    this.code = 'provider_refused';
    this.provider = provider;
    this.status = status;
    this.raw = raw;
  }
}

/**
 * Classify a provider failure so the caller knows whether to try the next account.
 * `fn` reports failures by throwing or returning { __fail: { status, message, body } }.
 */
export function classify(status, message = '', body = null) {
  const text = `${message} ${body ? JSON.stringify(body).slice(0, 400) : ''}`.toLowerCase();
  if (status === 401 || status === 403) return 'revoked';
  if (status === 402) return 'no_credit';
  if (status === 429) return 'rate_limited';
  if (/insufficient|not enough|no balance|out of credit|quota|exceeded your current quota|billing|top ?up|recharge/.test(text)) return 'no_credit';
  if (/invalid api key|invalid key|unauthorized|api key not valid|incorrect api key|revoked|disabled key/.test(text)) return 'revoked';
  if (/rate limit|too many requests|slow down/.test(text)) return 'rate_limited';
  if (status >= 500 || status === 0) return 'transient';
  return 'request'; // the request itself is wrong: do not fail over
}

export class KeyStore {
  constructor({ keysPath, healthPath }) {
    this.keysPath = keysPath;
    this.healthPath = healthPath;
    // provider -> async (account) => { key }   (web-session providers re-auth here)
    this.renewers = new Map();
    this.reload();
  }

  /** Register a renewal function for a provider: renew(account) -> { key }. */
  registerRenewer(provider, fn) { this.renewers.set(provider, fn); }

  /** Re-auth a web-session credential and hand back a fresh secret. */
  async renew(account) {
    const fn = this.renewers.get(this.providerOf(account.id));
    if (!fn) return null;
    const out = await fn(account);
    if (out?.key) {
      account.key = out.key;
      this.markOk(account.id);
      this.persistKeys();
      return account;
    }
    return null;
  }

  providerOf(accountId) {
    const m = /^([a-z0-9_]+)-\d+$/.exec(String(accountId || ''));
    return m ? m[1] : null;
  }

  reload() {
    this.raw = readJson(this.keysPath, {});
    this.health = readJson(this.healthPath, {});
    this.accounts = {};
    for (const provider of PROVIDERS) {
      const v = this.raw[provider];
      let list = [];
      if (typeof v === 'string' && v.trim()) list = [{ id: `${provider}-1`, key: v.trim(), label: 'default' }];
      else if (Array.isArray(v)) {
        list = v
          .map((e, i) => (typeof e === 'string'
            ? { id: `${provider}-${i + 1}`, key: e, label: `account ${i + 1}` }
            : { id: e.id || `${provider}-${i + 1}`, key: e.key, label: e.label || `account ${i + 1}`, disabled: Boolean(e.disabled), note: e.note || '', credits_left: e.credits_left ?? null, credits_cap: e.credits_cap ?? null, account_email: e.account_email || '' }))
          .filter((e) => e.key && String(e.key).trim());
      }
      this.accounts[provider] = list;
    }
    return this;
  }

  persistKeys() {
    const out = {};
    for (const provider of PROVIDERS) {
      out[provider] = this.accounts[provider].map(({ id, key, label, disabled, note, credits_left, credits_cap, account_email }) => ({
        id, key, label,
        ...(disabled ? { disabled: true } : {}),
        ...(note ? { note } : {}),
        ...(credits_left !== null && credits_left !== undefined ? { credits_left } : {}),
        ...(credits_cap ? { credits_cap } : {}),
        ...(account_email ? { account_email } : {}),
      }));
    }
    fs.mkdirSync(path.dirname(this.keysPath), { recursive: true });
    fs.writeFileSync(this.keysPath, JSON.stringify(out, null, 2));
  }

  persistHealth() {
    fs.mkdirSync(path.dirname(this.healthPath), { recursive: true });
    fs.writeFileSync(this.healthPath, JSON.stringify(this.health, null, 2));
  }

  has(provider) { return this.ready(provider).length > 0; }
  count(provider) { return (this.accounts[provider] || []).length; }

  /** Accounts that are not disabled and not cooling off, best first. */
  ready(provider) {
    const now = Date.now();
    return (this.accounts[provider] || [])
      .filter((a) => !a.disabled)
      .filter((a) => !(this.health[a.id]?.cooldown_until > now))
      .sort((a, b) => (this.health[a.id]?.last_fail_at || 0) - (this.health[b.id]?.last_fail_at || 0));
  }

  /** Every account with its health, for the UI and for get_setup_status. */
  status(provider) {
    const now = Date.now();
    return (this.accounts[provider] || []).map((a) => {
      const h = this.health[a.id] || {};
      return {
        id: a.id,
        label: a.label,
        last4: String(a.key).slice(-4),
        disabled: Boolean(a.disabled),
        cooling: Boolean(h.cooldown_until > now),
        cooldown_until: h.cooldown_until || null,
        reason: h.reason || null,
        fails: h.fails || 0,
        last_ok_at: h.last_ok_at || null,
      };
    });
  }

  add(provider, key, label, extra = {}) {
    if (!PROVIDERS.includes(provider)) throw new Error(`unknown provider ${provider}`);
    const clean = String(key).trim();
    const list = this.accounts[provider];
    const existing = list.find((a) => a.key === clean);
    if (existing) {
      existing.disabled = false;
      Object.assign(existing, extra);
      delete this.health[existing.id];
      this.persistKeys();
      this.persistHealth();
      return existing;
    }
    const n = list.reduce((m, a) => Math.max(m, Number(String(a.id).split('-').pop()) || 0), 0) + 1;
    const entry = { id: `${provider}-${n}`, key: clean, label: label || `account ${n}`, credits_left: null, credits_cap: null, account_email: '', ...extra };
    list.push(entry);
    this.persistKeys();
    return entry;
  }

  remove(provider, id) {
    const list = this.accounts[provider] || [];
    const i = id ? list.findIndex((a) => a.id === id) : 0;
    if (i < 0) return null;
    const [gone] = list.splice(i, 1);
    delete this.health[gone.id];
    this.persistKeys();
    this.persistHealth();
    return gone;
  }

  removeAll(provider) {
    for (const a of this.accounts[provider] || []) delete this.health[a.id];
    this.accounts[provider] = [];
    this.persistKeys();
    this.persistHealth();
  }

  markOk(id) {
    this.health[id] = { ...(this.health[id] || {}), fails: 0, reason: null, cooldown_until: 0, last_ok_at: Date.now() };
    this.persistHealth();
  }

  markFail(id, reason, message) {
    const prev = this.health[id] || {};
    const fails = (prev.fails || 0) + 1;
    // Repeat offenders wait longer, capped so an account always gets another chance.
    const base = COOLDOWN_MS[reason] ?? COOLDOWN_MS.transient;
    const cooldown = Math.min(base * Math.min(fails, 4), COOLDOWN_MS.revoked);
    this.health[id] = { fails, reason, message: String(message || '').slice(0, 300), last_fail_at: Date.now(), cooldown_until: Date.now() + cooldown };
    this.persistHealth();
  }

  /**
   * Run `fn(key, account)` against each ready account until one succeeds.
   * `fn` must throw a ProviderRequestError (or return { __fail }) to report a provider refusal.
   */
  async withKey(provider, fn) {
    let candidates = this.ready(provider);
    // Nothing ready but accounts exist: the cooldowns are all we have, so try the least-recently-failed anyway.
    if (!candidates.length && (this.accounts[provider] || []).some((a) => !a.disabled)) {
      candidates = (this.accounts[provider] || [])
        .filter((a) => !a.disabled)
        .sort((a, b) => (this.health[a.id]?.cooldown_until || 0) - (this.health[b.id]?.cooldown_until || 0))
        .slice(0, 1);
    }
    const attempts = [];
    for (const account of candidates) {
      let out;
      try {
        out = await fn(account.key, account);
      } catch (e) {
        if (e instanceof ProviderRequestError) {
          const reason = classify(e.status, e.message, e.raw);
          if (reason === 'request') throw e; // our fault: stop, do not spend other accounts
          this.markFail(account.id, reason, e.message);
          attempts.push({ id: account.id, label: account.label, reason, message: e.message });
          continue;
        }
        const reason = classify(0, e?.message || String(e));
        this.markFail(account.id, reason, e?.message);
        attempts.push({ id: account.id, label: account.label, reason, message: e?.message });
        continue;
      }
      if (out && out.__fail) {
        const { status, message, body } = out.__fail;
        const reason = classify(status, message, body);
        if (reason === 'request') throw new ProviderRequestError(provider, status, message, body);
        this.markFail(account.id, reason, message);
        attempts.push({ id: account.id, label: account.label, reason, message });
        continue;
      }
      this.markOk(account.id);
      // Spend against the account's own credit ceiling, so one account cannot
      // drain the pool.
      const cost = Number(out?.cost || 0);
      if (cost > 0 && account.credits_left !== null && account.credits_left !== undefined) {
        account.credits_left = Math.max(0, account.credits_left - cost);
        this.persistKeys();
      }
      account.last_used_at = Date.now();
      return { result: out, account: { id: account.id, label: account.label, last4: String(account.key).slice(-4), credits_left: account.credits_left ?? null }, attempts };
    }
    throw new AllKeysFailed(provider, attempts);
  }
}

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
