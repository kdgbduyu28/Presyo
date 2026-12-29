import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cellsNear, mergeFiles, shopPrice, type ShopFile, toShop } from './shops.ts';

const NOW = new Date('2026-12-25T10:00:00+08:00');
const file: ShopFile = {
  areas: {
    A: { start: '2026-12-15', end: '2026-12-21', p: { fuel_ron91: { Petron: [67.3, 67.5], Unioil: 66 } } },
    OLD: { start: '2026-12-01', end: '2026-12-07', p: { fuel_ron91: { Petron: 70 } } },
  },
  shops: [],
};
const shop = (brand: string, area: string | null = 'A') => toShop(['n1', brand, brand, 14.55, 121, 'A', area]);

describe('shopPrice', () => {
  it('estimates from the brand’s range in the area', () => {
    assert.deepEqual(shopPrice(shop('Petron'), 'fuel_ron91', file.areas, {}, NOW),
      { price: 67.4, kind: 'estimate', at: '2026-12-21', old: false, range: [67.3, 67.5] });
    assert.deepEqual(shopPrice(shop('Unioil'), 'fuel_ron91', file.areas, {}, NOW),
      { price: 66, kind: 'estimate', at: '2026-12-21', old: false });
  });

  it('gives none for an unknown brand, product or area', () => {
    assert.equal(shopPrice(shop(''), 'fuel_ron91', file.areas, {}, NOW), null);
    assert.equal(shopPrice(shop('Shell'), 'fuel_ron91', file.areas, {}, NOW), null);
    assert.equal(shopPrice(shop('Petron'), 'fuel_diesel', file.areas, {}, NOW), null);
    assert.equal(shopPrice(shop('Petron', null), 'fuel_ron91', file.areas, {}, NOW), null);
  });

  it('marks a report that is weeks old', () => {
    assert.equal(shopPrice(shop('Petron', 'OLD'), 'fuel_ron91', file.areas, {}, NOW)?.old, true);
  });

  it('counts the changes announced since the report', () => {
    const areas = { OLD: { ...file.areas.OLD, to: '2026-12-21' } };
    assert.deepEqual(shopPrice(shop('Petron', 'OLD'), 'fuel_ron91', areas, {}, NOW), { price: 70, kind: 'estimate', at: '2026-12-21', old: false });
  });

  it('uses the price you saved for 10 days, then the estimate again', () => {
    const saved = (at: string) => ({ n1: { fuel_ron91: { p: 65.5, at } } });
    assert.deepEqual(shopPrice(shop('Petron'), 'fuel_ron91', file.areas, saved('2026-12-15'), NOW),
      { price: 65.5, kind: 'mine', at: '2026-12-15', old: false });
    assert.equal(shopPrice(shop('Petron'), 'fuel_ron91', file.areas, saved('2026-12-14'), NOW)?.kind, 'estimate');
    // nothing else to show: yours, marked old
    assert.deepEqual(shopPrice(shop(''), 'fuel_ron91', file.areas, saved('2026-12-14'), NOW),
      { price: 65.5, kind: 'mine', at: '2026-12-14', old: true });
  });
});

describe('map cells', () => {
  const index = { checked: '2026-12-28', cell: 0.25, fuel: ['58_484', '58_483', '57_484', '80_1'] };
  it('finds the ones around a point, only those that exist', () => {
    assert.deepEqual(cellsNear(index, 14.6, 121.1, 1), ['58_484']);
    assert.deepEqual(cellsNear(index, 14.51, 121.01, 5).sort(), ['57_484', '58_483', '58_484']);
    assert.deepEqual(cellsNear(index, 0, 0, 20), []);
  });
  it('merges files', () => {
    const one: ShopFile = { areas: { B: file.areas.A }, shops: [['n9', '', '', 1, 2, 'B', null]] };
    const m = mergeFiles([file, one]);
    assert.deepEqual([Object.keys(m.areas), m.shops.length], [['A', 'OLD', 'B'], 1]);
    assert.deepEqual(mergeFiles([]), { areas: {}, shops: [] });
  });
});
