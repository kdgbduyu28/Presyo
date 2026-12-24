import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, test } from 'node:test';

import type { AlertTable } from '../lib/alerts.ts';
import { toB64 } from '../lib/b64.ts';
import { create, PAGE, remove, run, status, update, type Env } from './api.ts';
import { alertMessage } from './message.ts';

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const VAPID_PUBLIC_KEY = toB64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
const VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d as string;
const SECRET = 'run-secret';

/** D1's interface over an in-memory SQLite, with the real schema. */
function fakeD1() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(join(import.meta.dirname, 'schema.sql'), 'utf8'));
  const statement = (text: string, values: any[] = []): any => ({
    bind: (...v: any[]) => statement(text, v),
    first: async () => sql.prepare(text).get(...values) ?? null,
    all: async () => ({ results: sql.prepare(text).all(...values), meta: { changes: 0 } }),
    run: async () => ({ results: [], meta: { changes: Number(sql.prepare(text).run(...values).changes) } }),
  });
  return {
    prepare: (text: string) => statement(text),
    batch: async (list: any[]) => {
      const out = [];
      for (const s of list) out.push(await s.run());
      return out;
    },
    rows: () => sql.prepare('SELECT * FROM subs ORDER BY id').all() as any[],
  };
}

const table: AlertTable = {
  generated: 'g1', food: { ncr: { rice: 50 }, '012800000': { rice: 40 } }, items: { rice: ['Well-milled rice', 'kg', 'rice'] },
  gadgets: { 'g:iphone-17|256GB': 55000 }, models: { 'iphone-17': 'iPhone 17' },
};
let db: ReturnType<typeof fakeD1>;
let env: Env;
let calls: string[];
let answer: number;
const send = async (url: string) => {
  calls.push(url);
  return new Response(null, { status: answer });
};

beforeEach(() => {
  db = fakeD1();
  calls = [];
  answer = 201;
  table.food.ncr.rice = 50;
  table.gadgets['g:iphone-17|256GB'] = 55000;
  env = {
    PUSH_DB: db, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, PUSH_RUN_SECRET: SECRET,
    ASSETS: { fetch: async () => new Response(JSON.stringify(table)) },
  };
});

const request = (method: string, body?: unknown, auth?: string) => new Request('https://presyo.pages.dev/api/push', {
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
  headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
});
const prefs = (alerts: Record<string, number>, place: string | null = 'ncr') => ({ alerts, place, origin: 'local', lang: 'en' });
const subscription = (n = 0) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${n}`,
  keys: {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  },
});
async function subscribe(alerts: Record<string, number>, n = 0, place: string | null = 'ncr') {
  const res = await create(request('POST', { ...prefs(alerts, place), subscription: subscription(n) }), env, send);
  assert.equal(res.status, 201);
  const { id, token } = await res.json();
  calls = []; // the welcome message
  return `${id}.${token}`;
}
async function check(after: string | null = null) {
  const res = await run(request('POST', { generated: 'g1', after }, SECRET), env, send);
  assert.equal(res.status, 200);
  return res.json();
}

test('off until everything is configured', async () => {
  assert.deepEqual(await status(env).json(), { publicKey: VAPID_PUBLIC_KEY });
  for (const name of ['PUSH_DB', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'PUSH_RUN_SECRET'] as const) {
    const partial = { ...env, [name]: undefined };
    assert.deepEqual(await status(partial).json(), { publicKey: null });
    assert.equal((await create(request('POST', {}), partial, send)).status, 503);
    assert.equal((await run(request('POST', {}, SECRET), partial, send)).status, 503);
  }
});

test('subscribing stores a hash, never the secret, and only if the push service accepts', async () => {
  const auth = await subscribe({ rice: 45 });
  const [row] = db.rows();
  assert.ok(!JSON.stringify(row).includes(auth.split('.')[1]));
  assert.equal((await create(request('POST', { ...prefs({}), subscription: subscription() }), env, send)).status, 409);
  answer = 410;
  assert.equal((await create(request('POST', { ...prefs({}), subscription: subscription(1) }), env, send)).status, 502);
  assert.equal(db.rows().length, 1);
  assert.equal((await create(request('POST', { ...prefs({}), subscription: { ...subscription(2), endpoint: 'https://evil.com/' } }), env, send)).status, 400);
});

test('only the owner can change or delete a record', async () => {
  const mine = await subscribe({ rice: 45 });
  const other = await subscribe({ rice: 45 }, 1);
  const forged = `${mine.split('.')[0]}.${other.split('.')[1]}`;
  for (const auth of [undefined, 'x', forged, `${mine}x`]) {
    assert.equal((await update(request('PUT', prefs({ rice: 1 }), auth), env)).status, 404);
    assert.equal((await remove(request('DELETE', undefined, auth), env)).status, 404);
  }
  assert.equal((await update(request('PUT', prefs({ rice: 41 }), mine), env)).status, 200);
  assert.deepEqual(db.rows().map((r) => JSON.parse(r.prefs).alerts.rice).sort(), [41, 45]);
  // deleting works even after the keys are taken away
  assert.equal((await remove(request('DELETE', undefined, mine), { PUSH_DB: db })).status, 200);
  assert.equal(db.rows().length, 1);
});

test('run: needs the secret and the matching deployment', async () => {
  assert.equal((await run(request('POST', { generated: 'g1' }), env, send)).status, 401);
  assert.equal((await run(request('POST', { generated: 'g1' }, 'wrong'), env, send)).status, 401);
  assert.equal((await run(request('POST', { generated: 'g2' }, SECRET), env, send)).status, 409);
  env.ASSETS = { fetch: async () => new Response('<!DOCTYPE html>') }; // a missing file serves the app
  assert.equal((await run(request('POST', { generated: 'g1' }, SECRET), env, send)).status, 503);
});

test('run: one push per crossing, several alerts together, by place', async () => {
  await subscribe({ rice: 45, 'g:iphone-17|256GB': 52000 });
  await subscribe({ rice: 45 }, 1, '012800000'); // already met there when set
  assert.equal((await check()).sent, 0);
  table.food.ncr.rice = 44;
  table.gadgets['g:iphone-17|256GB'] = 50000;
  assert.deepEqual(await check(), { checked: 2, sent: 1, expired: 0, failed: 0, next: null });
  assert.deepEqual(calls, ['https://fcm.googleapis.com/fcm/send/0']);
  assert.equal((await check()).sent, 0);
  table.food.ncr.rice = 46;
  assert.equal((await check()).sent, 0);
  table.food.ncr.rice = 45;
  assert.equal((await check()).sent, 1);
});

test('run: expired records go, failed ones are retried', async () => {
  await subscribe({ rice: 45 });
  table.food.ncr.rice = 44;
  answer = 500;
  assert.equal((await check()).failed, 1);
  answer = 201;
  assert.equal((await check()).sent, 1);
  await subscribe({ rice: 43 }, 1);
  table.food.ncr.rice = 42;
  answer = 410;
  assert.equal((await check()).expired, 1);
  assert.equal(db.rows().length, 1);
});

test('run: works through pages', async () => {
  for (let i = 0; i <= PAGE; i++) await subscribe({ rice: 45 }, i);
  table.food.ncr.rice = 44;
  const first = await check();
  assert.equal(first.sent, PAGE);
  const second = await check(first.next);
  assert.deepEqual([second.sent, second.next], [1, null]);
  assert.equal(new Set(calls).size, PAGE + 1);
});

test('messages: one item opens it, several open Today', () => {
  const g = 'g:iphone-17|256GB';
  const p = { alerts: { rice: 45, [g]: 52000 }, place: 'ncr', origin: 'local', lang: 'en' } as const;
  const now = { rice: 44.5, [g]: 50000 };
  assert.deepEqual(alertMessage(['rice'], p, now, table), {
    title: 'Well-milled rice is now ₱44.50/kg', body: 'At or below your ₱45/kg target.', url: '/?tab=rice&alert=rice',
  });
  assert.equal(alertMessage([g], p, now, table).url, '/?tab=gadgets&alert=g%3Aiphone-17%7C256GB');
  assert.equal(alertMessage([g], p, now, table).title, 'iPhone 17 256GB is now ₱50,000');
  const both = alertMessage(['rice', g], p, now, table);
  assert.equal(both.title, '2 items reached your target price');
  assert.equal(both.body, 'Well-milled rice: ₱44.50/kg\niPhone 17 256GB: ₱50,000');
  assert.equal(both.url, '/?tab=today');
  assert.equal(alertMessage(['rice'], { ...p, lang: 'fil' }, now, table).title, '₱44.50/kg na ang Well-milled na bigas');
});
