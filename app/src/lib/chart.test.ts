import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chartStats, linePath, pointAt } from './chart.ts';

test('no data draws nothing', () => {
  assert.equal(chartStats([]), null);
  assert.equal(chartStats([null, null]), null);
  assert.equal(linePath([null], 100, 50, 10), '');
});

test('one point, or a price that never changed, sits in the middle', () => {
  assert.deepEqual(pointAt([5], 0, 100, 50, 10), { x: 50, y: 25 });
  assert.equal(linePath([5], 100, 50, 10), 'M50.0,25.0h0.01');
  assert.equal(linePath([5, 5], 100, 50, 10), 'M0.0,25.0L100.0,25.0');
});

test('gaps break the line, and a lone report between gaps is still drawn', () => {
  assert.equal(linePath([1, 2, null, 3, null], 100, 50, 10), 'M0.0,40.0L25.0,25.0M75.0,10.0h0.01');
});

test('stats give the first lowest and highest, and the latest value', () => {
  assert.deepEqual(chartStats([null, 3, 1, 1, 9, 9, null]), { lo: 2, hi: 4, last: 5 });
});
