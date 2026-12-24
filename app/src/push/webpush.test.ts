import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fromB64, toB64 } from '../lib/b64.ts';
import { deliver, encrypt, rawToJwk, vapidSigner } from './webpush.ts';

// RFC 8291, section 5.
const RFC = {
  text: 'When I grow up, I want to be a watermelon',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  receiverPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  senderPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  senderPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml'
    + 'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT'
    + 'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};
const receiver = { p256dh: RFC.receiverPublic, auth: RFC.auth };

test('encryption matches the RFC 8291 example', async () => {
  const jwk = rawToJwk(RFC.senderPublic, RFC.senderPrivate);
  const alg = { name: 'ECDH', namedCurve: 'P-256' };
  const { d: _private, ...open } = jwk;
  const keys = {
    privateKey: await crypto.subtle.importKey('jwk', jwk, alg, false, ['deriveBits']),
    publicKey: await crypto.subtle.importKey('jwk', open, alg, true, []),
  };
  assert.equal(toB64(await encrypt(RFC.text, receiver, { keys, salt: fromB64(RFC.salt) })), RFC.body);
});

test('every message gets its own key and salt', async () => {
  const [a, b] = await Promise.all([encrypt('x', receiver), encrypt('x', receiver)]);
  assert.notEqual(toB64(a.slice(0, 16)), toB64(b.slice(0, 16)));
  assert.notEqual(toB64(a.slice(21, 86)), toB64(b.slice(21, 86)));
});

test('VAPID: signed for the push service, once per service', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = toB64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const privateKey = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d as string;
  const authorize = vapidSigner({ publicKey, privateKey, subject: 'https://example.com' }, 1_000_000);
  const header = await authorize('https://fcm.googleapis.com/fcm/send/abc');
  const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
  assert.equal(k, publicKey);
  const [head, claims, sig] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url').toString()),
    { aud: 'https://fcm.googleapis.com', exp: 1000 + 12 * 3600, sub: 'https://example.com' });
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, fromB64(sig),
    new TextEncoder().encode(`${head}.${claims}`)));
  assert.equal(await authorize('https://fcm.googleapis.com/fcm/send/other'), header);
});

test('delivery outcomes', async () => {
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', ...receiver };
  const outcome = (status: number) => deliver(sub, {}, async () => 'vapid', async () => new Response(null, { status }));
  assert.equal(await outcome(201), 'sent');
  assert.equal(await outcome(404), 'gone');
  assert.equal(await outcome(410), 'gone');
  assert.equal(await outcome(429), 'failed');
  assert.equal(await outcome(302), 'failed');
  assert.equal(await deliver(sub, {}, async () => 'vapid', async () => { throw new Error('offline'); }), 'failed');
});
