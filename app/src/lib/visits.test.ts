import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pickVariant } from './basket.ts';
import type { SummaryItem } from './data';
import { sinceVisit, snapshot } from './visits.ts';

const rice = (local: number, imported: number): SummaryItem => {
  const row = { key: 'rice', item: 'Rice', unit: 'kg', cat: 'rice', period: '2026-12-24', spark: [] };
  return { ...row, origin: 'local', last: local, variants: [{ ...row, origin: 'imported', last: imported }] };
};

test('the change is that of the variety shown', () => {
  const before = snapshot('ncr', [rice(50, 44)]);
  const now = rice(52, 43);
  assert.deepEqual(sinceVisit('ncr', [pickVariant(now, 'local')], before), { rice: 2 });
  assert.deepEqual(sinceVisit('ncr', [pickVariant(now, 'imported')], before), { rice: -1 });
});

test('nothing to say on a first visit, in a new area or when the price held', () => {
  assert.deepEqual(sinceVisit('ncr', [rice(52, 43)], {}), {});
  assert.deepEqual(sinceVisit('012800000', [rice(52, 43)], snapshot('ncr', [rice(50, 44)])), {});
  assert.deepEqual(sinceVisit('ncr', [rice(50, 44)], snapshot('ncr', [rice(50, 44)])), {});
});
