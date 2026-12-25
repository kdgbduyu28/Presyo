import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isPushEndpoint, parsePrefs, parseSubscription, readJson } from './validate.ts';

const keys = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};

test('only real push services over https', () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc:def',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-sg2p.notify.windows.com/w/?token=abc',
  ]) assert.ok(isPushEndpoint(ok), ok);
  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/x',
    'https://user@fcm.googleapis.com/x',
    'https://fcm.googleapis.com.evil.com/x',
    'https://evilpush.apple.com/x',
    'https://evil.com/?https://web.push.apple.com/',
    'https://127.0.0.1/x', 'https://storage.googleapis.com/x', 'javascript:1', '', null, 5,
    `https://web.push.apple.com/${'a'.repeat(1100)}`,
  ]) assert.ok(!isPushEndpoint(bad), String(bad));
});

test('subscriptions need well-formed keys', () => {
  const endpoint = 'https://web.push.apple.com/abc';
  assert.deepEqual(parseSubscription({ endpoint, keys, expirationTime: null }), { endpoint, ...keys });
  assert.equal(parseSubscription({ endpoint, keys: { ...keys, auth: 'short' } }), null);
  assert.equal(parseSubscription({ endpoint, keys: { ...keys, p256dh: `A${keys.p256dh.slice(1)}` } }), null);
  assert.equal(parseSubscription({ endpoint }), null);
  assert.equal(parseSubscription(null), null);
});

test('alerts: limits, known ids, nothing extra kept', () => {
  const ok = { alerts: { rice_well_milled: 45, 'g:iphone-17|256GB': 50000, 'g:some-game|PS5 · Eng/EU': 1 }, place: 'ncr', origin: 'local', lang: 'fil' };
  assert.deepEqual(parsePrefs({ ...ok, email: 'x@example.com' }), ok);
  assert.ok(parsePrefs({ ...ok, place: null }));
  assert.ok(parsePrefs({ ...ok, place: '012800000' }));
  const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`item_${i}`, 1]));
  assert.ok(parsePrefs({ ...ok, alerts: many(50) }));
  for (const bad of [
    { alerts: many(51) }, { alerts: { rice: 0 } }, { alerts: { rice: -1 } }, { alerts: { rice: '45' } }, { alerts: { rice: 1e9 } },
    { alerts: { '<b>': 1 } }, { alerts: { 'g:x': 1 } }, { alerts: [] }, { place: '14.6,121.0' }, { origin: 'x' }, { lang: 'de' },
  ]) assert.equal(parsePrefs({ ...ok, ...bad }), null, JSON.stringify(bad).slice(0, 60));
  assert.equal(parsePrefs('x'), null);
});

test('bodies: JSON only, 16 KB at most', async () => {
  const post = (body: string, type = 'application/json') =>
    readJson(new Request('https://x.test/', { method: 'POST', body, headers: { 'content-type': type } }));
  assert.deepEqual(await post('{"a":"ñ"}'), { a: 'ñ' });
  assert.equal(await post('{"a":1}', 'text/plain'), null); // what another site could send without a preflight
  assert.equal(await post('{'), null);
  assert.equal(await post(JSON.stringify('a'.repeat(17_000))), null);
});
