import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encrypt, b64u, pushHostAllowed } from './push.ts';

const enc = new TextEncoder();
async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
const cat = (...p: Uint8Array[]) => Uint8Array.from(p.flatMap((x) => [...x]));

// Decrypt the way a browser does (RFC 8291), to prove encrypt() is correct.
test('push payload decrypts on the receiving side', async () => {
  const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const uaPublic = new Uint8Array((await crypto.subtle.exportKey('raw', ua.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const msg = { title: 'Spot open', body: 'Need a 4th at 9 PM ৳1,125', url: '/#/b/1' };

  const body = await encrypt({ endpoint: 'x', p256dh: b64u(uaPublic), auth: b64u(auth) }, enc.encode(JSON.stringify(msg)));
  const salt = body.slice(0, 16);
  assert.equal(new DataView(body.buffer).getUint32(16), 4096);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const cipher = body.slice(21 + idlen);

  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
  const ikm = await hmac(await hmac(auth, ecdh), cat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aes, cipher));

  assert.equal(plain.at(-1), 2); // last-record padding delimiter
  assert.deepEqual(JSON.parse(new TextDecoder().decode(plain.slice(0, -1))), msg);
});

test('only real push services are allowed', () => {
  assert.ok(pushHostAllowed('https://fcm.googleapis.com/fcm/send/abc'));
  assert.ok(pushHostAllowed('https://web.push.apple.com/QH123'));
  assert.ok(!pushHostAllowed('http://fcm.googleapis.com/x'));
  assert.ok(!pushHostAllowed('https://evil.example.com/push.apple.com'));
  assert.ok(!pushHostAllowed('https://push.apple.com.evil.com/x'));
});
