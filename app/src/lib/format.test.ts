import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  axisLabels, change, daysAgo, lastTwo, manilaDate, parseAmount, pesoPrice, rangeLabel, soldInTrays, value,
} from './format.ts';

test('prices: thousands are separated at both ends of a range', () => {
  assert.equal(pesoPrice(1234.5), '₱1,234.50');
  assert.equal(pesoPrice([1030.61, 1535.61]), '₱1,030.61–1,535.61');
  assert.equal(pesoPrice([48, 52]), '₱48.00–52.00');
  assert.equal(pesoPrice(null), '—');
});

test('typed amounts: a comma for thousands does not cut the number short', () => {
  assert.equal(parseAmount('1,200'), 1200);
  assert.equal(parseAmount('₱ 1,299.50'), 1299.5);
  assert.equal(parseAmount('1,000,000'), 1_000_000);
  assert.equal(parseAmount('5,5'), 5.5);
  assert.equal(parseAmount('49.5'), 49.5);
  for (const bad of ['', 'abc', '0', '-5', '₱']) assert.equal(parseAmount(bad), null);
});

test('change skips gaps and never divides by zero', () => {
  const s = lastTwo([50, null, [48, 52], null, 55, null]);
  assert.deepEqual(s, { last: 55, lastIdx: 4, prev: 50 });
  assert.ok(Math.abs((change(s.last, s.prev) as number) - 0.1) < 1e-9);
  assert.equal(change(5, 0), null);
  assert.equal(change(5, null), null);
  assert.deepEqual(lastTwo([null, null]), { last: null, lastIdx: -1, prev: null });
  assert.deepEqual(lastTwo([7]), { last: 7, lastIdx: 0, prev: null });
  assert.equal(value([10, 20]), 15);
});

test('dates are Philippine dates', () => {
  assert.equal(manilaDate('2026-12-24T15:59:00Z'), '2026-12-24');
  assert.equal(manilaDate('2026-12-24T16:00:00Z'), '2026-12-25');
  // midnight in Manila starts the next day
  assert.equal(daysAgo('2026-12-24', new Date('2026-12-24T15:59:00Z')), 0);
  assert.equal(daysAgo('2026-12-24', new Date('2026-12-24T16:00:00Z')), 1);
});

test('labels name the year only when a chart spans two', () => {
  assert.deepEqual(axisLabels('2026-01-05', '2026-12-24'), ['Jan 5', 'Dec 24']);
  assert.deepEqual(axisLabels('2026-01-05', '2027-01-08'), ['Jan 5, 2026', 'Jan 8, 2027']);
  assert.deepEqual(axisLabels('2026-09', '2027-01'), ['September 2026', 'January 2027']);
  assert.equal(rangeLabel('2026-12-29', '2027-01-04'), 'Dec 29 – Jan 4');
});

test('only eggs sold by the piece show per tray', () => {
  assert.equal(soldInTrays('Egg, Chicken, Medium', 'pc', 'tray'), true);
  assert.equal(soldInTrays('Chicken Egg (White, Medium)', 'pc', 'tray'), true);
  assert.equal(soldInTrays('Egg, Chicken, Medium', 'pc', 'pc'), false);
  assert.equal(soldInTrays('Eggplant', 'pc', 'tray'), false);
  assert.equal(soldInTrays('Young Coconut, Medium', 'pc', 'tray'), false);
});
