import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createLoader, LoadError } from './loader.ts';

const HTML = '<!DOCTYPE html><html></html>';

/** A loader over a fake site; `site[path]` is a body, or an Error for no connection. */
function setup(site: Record<string, string | Error>, disk: Record<string, string> = {}) {
  let calls = 0;
  const { load, expire } = createLoader({
    fetch: async (path) => {
      calls++;
      const body = site[path];
      if (body instanceof Error) throw body;
      return { ok: body !== undefined, status: body === undefined ? 404 : 200, text: async () => body };
    },
    keep: (path, size) => path.startsWith('small') && size < 100,
    read: async (path) => disk[path] ?? null,
    write: async (path, body) => { disk[path] = body; },
  });
  return { load, expire, site, disk, calls: () => calls };
}

test('a file is fetched once and kept for offline use', async () => {
  const s = setup({ 'small.json': '{"a":1}', 'big.json': '{"b":2}' });
  assert.deepEqual(await s.load('small.json'), { a: 1 });
  await s.load('small.json');
  await s.load('big.json');
  assert.equal(s.calls(), 2);
  assert.deepEqual(s.disk, { 'small.json': '{"a":1}' });
});

test('a failed load can be tried again', async () => {
  const s = setup({ 'big.json': new Error('Failed to fetch') });
  await assert.rejects(s.load('big.json'), /Failed to fetch/);
  s.site['big.json'] = '[1]';
  assert.deepEqual(await s.load('big.json'), [1]);
});

test('without a connection the saved copy is used', async () => {
  const s = setup({ 'small.json': new Error('Failed to fetch') }, { 'small.json': '{"a":1}' });
  assert.deepEqual(await s.load('small.json'), { a: 1 });
});

test('a page or broken JSON in place of the data leaves the saved copy alone', async () => {
  for (const body of [HTML, '{"a":']) {
    const s = setup({ 'small.json': body }, { 'small.json': '{"a":1}' });
    assert.deepEqual(await s.load('small.json'), { a: 1 });
    assert.equal(s.disk['small.json'], '{"a":1}');
  }
});

test('a file the site does not have is told apart from no connection', async () => {
  const missing = async (p: Promise<unknown>) => p.then(() => assert.fail('should fail'), (e) => e instanceof LoadError && e.missing);
  const s = setup({ 'page.json': HTML, 'offline.json': new Error('Failed to fetch') });
  assert.equal(await missing(s.load('page.json')), true);
  assert.equal(await missing(s.load('gone.json')), true);
  assert.equal(await missing(s.load('offline.json')), false);
});

test('a damaged saved copy does not hide why the load failed', async () => {
  const s = setup({ 'small.json': new Error('Failed to fetch') }, { 'small.json': HTML });
  await assert.rejects(s.load('small.json'), /Failed to fetch/);
});

test('files are fetched anew once they are old, not before', async () => {
  const s = setup({ 'big.json': '1' });
  assert.equal(s.expire(1000), false); // nothing loaded yet
  await s.load('big.json');
  s.site['big.json'] = '2';
  assert.equal(s.expire(60_000), false);
  assert.equal(await s.load('big.json'), 1);
  assert.equal(s.expire(60_000, Date.now() + 61_000), true);
  assert.equal(await s.load('big.json'), 2);
});
