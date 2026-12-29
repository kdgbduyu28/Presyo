import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { project, unproject, zoomFor } from './map.ts';
import { LABEL_H, LABEL_UP, layoutPins } from './pins.ts';

describe('layoutPins', () => {
  it('writes labels where there is room and gives it to the first', () => {
    const out = layoutPins([{ id: 'a', x: 0, y: 0, w: 100 }, { id: 'b', x: 40, y: 5, w: 100 }, { id: 'c', x: 300, y: 0, w: 100 }]);
    assert.deepEqual(out.map((p) => [p.type, p.id]), [['label', 'a'], ['label', 'c'], ['dot', 'b']]);
  });

  it('counts the ones that meet', () => {
    const out = layoutPins([{ id: 'a', x: 0, y: 0, w: 100 }, { id: 'b', x: 10, y: 0, w: 100 }, { id: 'c', x: 20, y: 0, w: 100 }]);
    assert.deepEqual(out[1], { type: 'group', id: 'gb', x: 10, y: 0, ids: ['b', 'c'] });
  });

  it('a pin with nothing to write is a dot', () => {
    assert.equal(layoutPins([{ id: 'a', x: 0, y: 0, w: 0 }])[0].type, 'dot');
  });

  it('2,000 pins: none lost, no labels overlap, quick', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pins = Array.from({ length: 2000 }, (_, i) => ({ id: `p${i}`, x: rnd() * 1500, y: rnd() * 1500, w: 90 + rnd() * 40 }));
    const t0 = performance.now();
    const out = layoutPins(pins);
    assert.ok(performance.now() - t0 < 500);
    const ids = out.flatMap((p) => (p.type === 'group' ? p.ids : [p.id]));
    assert.deepEqual(ids.sort(), pins.map((p) => p.id).sort());
    const w = new Map(pins.map((p) => [p.id, p.w]));
    const boxes = out.filter((p) => p.type === 'label').map((p) => ({ l: p.x - w.get(p.id)! / 2, r: p.x + w.get(p.id)! / 2, t: p.y - LABEL_UP - LABEL_H, b: p.y - LABEL_UP }));
    const overlaps = boxes.some((a, i) => boxes.slice(i + 1).some((b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b));
    assert.equal(overlaps, false);
  });
});

describe('map positions', () => {
  it('goes to pixels and back', () => {
    const p = project(14.5547, 121.0244, 14);
    const q = unproject(p.x, p.y, 14);
    assert.ok(Math.abs(q.lat - 14.5547) < 1e-9 && Math.abs(q.lng - 121.0244) < 1e-9);
  });
  it('picks a zoom for a distance', () => {
    assert.equal(zoomFor(5, 14.5, 400), 13);
    assert.equal(zoomFor(20, 14.5, 400), 11);
    assert.equal(zoomFor(0.1, 14.5, 400), 15);
  });
});
