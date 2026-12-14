import { getToken } from '../auth.js';
import { createIdentity, restoreIdentity, unlockForUse, encode64, sealForCustomer } from './customer-keys.js';

export async function privateApi(path, body) {
  const token = await getToken();
  if (!token) throw new Error('Sign in to Rendr to use your video key.');
  const res = await fetch('/api/privacy/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.message || 'Private media is unavailable.'), { status: res.status });
  return data;
}
async function local(id, value) {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open('rendr-private-media', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('identities');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction('identities', value ? 'readwrite' : 'readonly'),
        s = t.objectStore('identities');
      const op = value ? s.put(value, id) : s.get(id);
      t.oncomplete = () => resolve(op.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}
export async function deviceKey(identity) {
  const item = await local(identity.person_id);
  return item?.n && item.n === identity.public_jwk?.n ? item.key : null;
}
export async function newIdentity(person) {
  return createIdentity(person);
}
export async function enroll(person, created) {
  const result = await privateApi('identity', {
    public_jwk: created.publicJwk,
    sealed_backup: created.sealedBackup,
  });
  if (result.person_id !== person || result.public_jwk.n !== created.publicJwk.n)
    throw new Error('An existing key was registered on another device. Use its recovery code.');
  // Two Settings tabs can reach confirmation. Only store the key the server actually accepted.
  await local(person, { n: created.publicJwk.n, key: created.privateKey });
  return result;
}
export async function recover(identity, code) {
  const id = identity.person_id;
  const key = await restoreIdentity(id, code.trim(), identity.sealed_backup);
  const check = await sealForCustomer(identity.public_jwk, id, 'video', 'device-check');
  const clear = new Uint8Array(await unlockForUse(key, id, 'video', 'device-check', check.wrapped));
  if (!clear.every((b, i) => b === check.fileKey[i])) throw new Error('Recovery key does not match');
  clear.fill(0);
  check.fileKey.fill(0);
  await local(id, { n: identity.public_jwk.n, key });
  return key;
}
export async function unlockFile(key, person, item) {
  const clear = await unlockForUse(key, person, 'video', item.id, item.wrapped);
  try {
    return encode64(clear);
  } finally {
    new Uint8Array(clear).fill(0);
  }
}
const jobId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function videoAccessJob(url) {
  let access;
  try { access = new URL(url, location.origin); } catch { return null; }
  if (access.origin !== location.origin || access.pathname !== '/video-access/') return null;
  const operation = access.searchParams.get('operation');
  const id = operation ?? access.searchParams.get('edit');
  return jobId.test(id || '') ? `${operation ? 'operations' : 'edits'}/${id}` : null;
}

export async function authorizeVideoJob(endpoint, identity, key) {
  const job = await privateApi(endpoint);
  if (!job.required) return job.retryable ? privateApi(endpoint, {}) : job;
  if (job.person_id !== identity.person_id) throw new Error('Private media is unavailable.');
  const keys = Object.fromEntries(
    await Promise.all(job.files.map(async (file) => [file.id, await unlockFile(key, identity.person_id, file)])),
  );
  try {
    return await privateApi(endpoint, { keys });
  } catch (error) {
    if (error.status !== 409) throw error;
    // Another open tab may have authorized the same job first.
    const current = await privateApi(endpoint);
    if (!current.required) return current;
    throw error;
  }
}

const authorizing = new Map();
export function unlockSavedVideo(url) {
  const endpoint = videoAccessJob(url);
  if (!endpoint) return Promise.resolve(false);
  let work = authorizing.get(endpoint);
  if (!work) {
    work = (async () => {
      const identity = await privateApi('identity');
      const key = await deviceKey(identity);
      if (!key) return false;
      await authorizeVideoJob(endpoint, identity, key);
      return true;
    })().finally(() => authorizing.delete(endpoint));
    authorizing.set(endpoint, work);
  }
  return work;
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', async (e) => {
    if (
      e.data?.type !== 'rendr-playback' ||
      !e.ports[0] ||
      e.source?.scriptURL !== new URL('/private-playback.js', location.origin).href
    )
      return;
    try {
      const identity = await privateApi('identity'),
        key = await deviceKey(identity);
      if (!key) throw new Error('Locked');
      const envelope = await privateApi('envelope', { path: e.data.path });
      e.ports[0].postMessage({ key: await unlockFile(key, identity.person_id, envelope) });
    } catch {
      e.ports[0].postMessage({ locked: true });
    }
  });
}
export async function enablePlayback() {
  if (!('serviceWorker' in navigator)) throw new Error('This browser cannot play protected media.');
  await navigator.serviceWorker.register('/private-playback.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller)
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        navigator.serviceWorker.removeEventListener('controllerchange', ready);
        reject(new Error('Reload to enable protected playback.'));
      }, 5000);
      function ready() {
        clearTimeout(timer);
        resolve();
      }
      navigator.serviceWorker.addEventListener('controllerchange', ready, { once: true });
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.removeEventListener('controllerchange', ready);
        ready();
      }
    });
}
