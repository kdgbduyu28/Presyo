import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { FuelFile } from './data';
import { isStale, previousPrice, summarizeFuel, weekBefore } from './fuel.ts';

const week = (start: string, rows: FuelFile['weeks'][number]['rows']) => ({ start, end: start, rows });
const diesel = (p: number | [number, number], brand?: string) => ({ key: 'fuel_diesel', p, ...(brand ? { brand } : {}) });

test("DOE's common price wins, else the middle brand", () => {
  const brands = [diesel([60, 64], 'Shell'), diesel(58, 'Unioil'), diesel(70, 'Caltex')];
  assert.deepEqual({ ...summarizeFuel([diesel(61), ...brands], 'fuel_diesel'), brands: null },
    { key: 'fuel_diesel', main: 61, common: true, lo: 58, hi: 70, brands: null });
  assert.equal(summarizeFuel(brands, 'fuel_diesel')?.main, 62);
  assert.equal(summarizeFuel(brands, 'fuel_ron95'), null);
});

test('a change compares like with like', () => {
  const common = week('2026-12-08', [diesel(60)]);
  const brandOnly = week('2026-12-15', [diesel(66, 'Shell')]);
  assert.equal(previousPrice([common, brandOnly], 'fuel_diesel'), null);
  assert.equal(previousPrice([common, week('2026-12-15', [diesel(61)])], 'fuel_diesel'), 60);
  assert.equal(previousPrice([common], 'fuel_diesel'), null);
  assert.equal(previousPrice([], 'fuel_diesel'), null);
});

test('knows when DOE skipped a week, and when the latest report is old', () => {
  assert.equal(weekBefore([week('2026-12-08', []), week('2026-12-15', [])]), true);
  assert.equal(weekBefore([week('2026-09-15', []), week('2026-10-13', [])]), false);
  assert.equal(isStale('2026-08-10', new Date('2026-12-25T00:00:00Z')), true);
  assert.equal(isStale('2026-12-21', new Date('2026-12-25T00:00:00Z')), false);
});
