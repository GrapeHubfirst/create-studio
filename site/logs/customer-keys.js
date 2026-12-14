// SPDX-License-Identifier: MIT
// The device creates the identity. The server needs only the public JWK to seal a new file key.
const enc = new TextEncoder();
const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' };
function b64(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
function bytes(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('Invalid key encoding');
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
}
function label(owner, purpose, id) {
  if (!owner || !id || !['video', 'packet'].includes(purpose)) throw new Error('Invalid encryption context');
  return enc.encode(JSON.stringify(['rendr-customer-key', 1, owner, purpose, id]));
}
async function recoveryKey(code, usage) {
  const raw = bytes(code);
  if (raw.length !== 32) throw new Error('Invalid recovery code');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [usage]);
}
export async function restoreIdentity(owner, recoveryCode, sealedBackup) {
  const [version, iv, cipher, extra] = sealedBackup.split('.');
  if (version !== '1' || extra !== undefined || bytes(iv).length !== 12)
    throw new Error('Invalid recovery backup');
  const key = await recoveryKey(recoveryCode, 'decrypt');
  const pkcs8 = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes(iv), additionalData: enc.encode(JSON.stringify(['rendr-identity', 1, owner])) },
    key,
    bytes(cipher),
  );
  try {
    return await crypto.subtle.importKey('pkcs8', pkcs8, rsa, false, ['decrypt']);
  } finally {
    new Uint8Array(pkcs8).fill(0);
  }
}
export async function createIdentity(owner) {
  if (!owner) throw new Error('Account ID required');
  const pair = await crypto.subtle.generateKey(
    { ...rsa, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['encrypt', 'decrypt'],
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const recoveryCode = b64(crypto.getRandomValues(new Uint8Array(32)));
  const backupKey = await recoveryKey(recoveryCode, 'encrypt');
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  try {
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: enc.encode(JSON.stringify(['rendr-identity', 1, owner])) },
      backupKey,
      pkcs8,
    );
    const privateKey = await crypto.subtle.importKey('pkcs8', pkcs8, rsa, false, ['decrypt']);
    return { publicJwk, privateKey, recoveryCode, sealedBackup: ['1', b64(iv), b64(ciphertext)].join('.') };
  } finally {
    new Uint8Array(pkcs8).fill(0);
  }
}
export { b64 as encode64, bytes as decode64 };
export async function wrapForCustomer(publicJwk, owner, purpose, id, fileKey) {
  if (
    publicJwk?.kty !== 'RSA' ||
    publicJwk.e !== 'AQAB' ||
    publicJwk.d !== undefined ||
    bytes(publicJwk.n).length !== 384
  )
    throw new Error('Expected a 3072-bit public key');
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: publicJwk.n, e: publicJwk.e }, rsa, false, [
    'encrypt',
  ]);
  const wrapped = await crypto.subtle.encrypt(
    { name: 'RSA-OAEP', label: label(owner, purpose, id) },
    key,
    fileKey,
  );
  return b64(wrapped);
}
export async function sealForCustomer(publicJwk, owner, purpose, id) {
  const fileKey = crypto.getRandomValues(new Uint8Array(32));
  return { fileKey, wrapped: await wrapForCustomer(publicJwk, owner, purpose, id, fileKey) };
}
export async function unlockForUse(privateKey, owner, purpose, id, wrapped) {
  const out = await crypto.subtle.decrypt(
    { name: 'RSA-OAEP', label: label(owner, purpose, id) },
    privateKey,
    bytes(wrapped),
  );
  if (out.byteLength !== 32) throw new Error('Invalid file key');
  return out;
}
