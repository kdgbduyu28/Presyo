import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { compare, driveCost, type MapPlace, realCost, sortPlaces } from './nearby.ts';

const YOU = { lat: 14.55, lng: 121 };
const at = (id: string, price: number | null, north = 0, more: Partial<MapPlace> = {}): MapPlace =>
  ({ id, name: id, lat: 14.55 + north / 111.2, lng: 121, price, kind: 'estimate', ...more });

describe('compare', () => {
  it('marks prices more than 0.75% from the average', () => {
    const { list, average } = compare([at('a', 66), at('b', 67.5), at('c', 67.8), at('d', 69)], YOU, 5, YOU);
    assert.equal(average, 67.575);
    assert.deepEqual(list.map((p) => p.tone), ['low', 'mid', 'mid', 'high']);
  });

  it('only looks within the distance, around the centre you chose', () => {
    const places = [at('near', 60, 1), at('far', 70, 9)];
    assert.deepEqual(compare(places, YOU, 5, YOU).list.map((p) => p.id), ['near']);
    const there = compare(places, { lat: 14.55 + 9 / 111.2, lng: 121 }, 5, YOU);
    assert.deepEqual(there.list.map((p) => p.id), ['far']);
    assert.ok(Math.abs(there.list[0].km - 9) < 0.05); // still measured from you
  });

  it('marks nothing when there is nothing to compare', () => {
    assert.deepEqual(compare([at('a', 60), at('b', null)], YOU, 5, YOU).list.map((p) => p.tone), [null, null]);
    assert.deepEqual(compare([at('a', 60), at('b', 60)], YOU, 5, YOU).list.map((p) => p.tone), ['mid', 'mid']);
    assert.deepEqual(compare([], YOU, 5, YOU), { list: [], average: null });
  });

  it('leaves incomplete baskets out of the average', () => {
    const { list, average } = compare([at('a', 1000), at('b', 1100), at('c', 200, 0, { missing: 3 })], YOU, 5, YOU);
    assert.equal(average, 1050);
    assert.equal(list[2].tone, null);
  });
});

describe('real cost', () => {
  const drive = { kmpl: 10, fuelPrice: 60 };
  it('adds the drive there and back, roads being longer than the straight line', () => {
    assert.ok(Math.abs(driveCost(5, drive) - 78) < 1e-9); // 5 × 1.3 × 2 = 13 km = 1.3 L
    assert.equal(realCost(60, 20, 0, drive), 1200);
  });

  it('can put a nearer, dearer place first', () => {
    const { list } = compare([at('far', 60, 10), at('near', 61, 0.5)], YOU, 20, YOU);
    const priced = list.map((p) => ({ ...p, real: realCost(p.price!, 20, p.km, drive) }));
    assert.deepEqual(sortPlaces(priced, 'price').map((p) => p.id), ['far', 'near']);
    assert.deepEqual(sortPlaces(priced, 'real').map((p) => p.id), ['near', 'far']);
  });
});

it('lists places without a full price last', () => {
  const { list } = compare([at('none', null), at('part', 10, 0, { missing: 1 }), at('b', 61, 2), at('a', 61, 1)], YOU, 5, YOU);
  assert.deepEqual(sortPlaces(list, 'price').map((p) => p.id), ['a', 'b', 'part', 'none']);
  assert.deepEqual(sortPlaces(list, 'distance').map((p) => p.id), ['none', 'part', 'a', 'b']);
});
