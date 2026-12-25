import assert from 'node:assert/strict';
import { test } from 'node:test';

import { alertScope, alertTable, carryOver, crossings, foodPrices, pricesFor } from './alerts.ts';
import { fromB64, toB64 } from './b64.ts';
import type { GadgetFile, SummaryItem } from './data';
import { pushSupport } from './pushSupport.ts';

const rice = (local: number, imported: number): SummaryItem => ({
  key: 'rice', item: 'Well-milled rice', unit: 'kg', cat: 'rice', origin: 'local', last: local, period: '2026-12-24', spark: [],
  variants: [{ key: 'rice', item: 'Well-milled rice', unit: 'kg', cat: 'rice', origin: 'imported', last: imported, period: '2026-12-24', spark: [] }],
});
const egg: SummaryItem = { key: 'egg', item: 'Egg', unit: 'pc', cat: 'meat', last: [8, 9], period: '2026-12-24', spark: [] };
const phone: GadgetFile = {
  key: 'iphone-17', name: 'iPhone 17', cat: 'phones', end: '2026-12-24',
  variants: [
    { spec: '256GB', offers: [{ store: 'a', price: 50000, stock: false, h: [] }, { store: 'b', price: 55000, h: [] }] },
    { spec: '512GB', offers: [{ store: 'a', price: 60000, stock: false, h: [] }] },
  ],
};
const table = alertTable('now', { '012800000': [rice(44, 40)], ncr: [rice(50, 46), egg] }, [phone]);

test('the table gives the same prices as Today, for each place and local/imported choice', () => {
  const ids = ['rice', 'egg', 'g:iphone-17|256GB', 'g:iphone-17|512GB', 'unknown', 'constructor'];
  assert.deepEqual(pricesFor(table, ids, 'ncr', 'local'), {
    rice: 50, egg: 8.5, 'g:iphone-17|256GB': 55000, 'g:iphone-17|512GB': null, unknown: null, constructor: null,
  });
  for (const origin of ['local', 'imported', 'any'] as const) {
    assert.deepEqual(pricesFor(table, ['rice', 'egg'], 'ncr', origin), foodPrices([rice(50, 46), egg], origin));
    assert.deepEqual(pricesFor(table, ['rice'], '012800000', origin), foodPrices([rice(44, 40)], origin));
  }
  // nowhere picked, or an area without food data: gadgets still work
  assert.deepEqual(pricesFor(table, ['rice', 'g:iphone-17|256GB'], null, 'local'), { rice: null, 'g:iphone-17|256GB': 55000 });
  assert.equal(alertScope({ kind: 'da' }), 'ncr');
  assert.equal(alertScope({ kind: 'psa', code: '012800000', level: 'province' }), '012800000');
  assert.equal(alertScope(null), null);
});

test('one notification per crossing, armed again above the target', () => {
  const alerts = { rice: 45 };
  let told: string[] = [];
  const see = (price: number | null) => {
    const r = crossings(alerts, { rice: price }, told);
    told = r.notified;
    return r.fresh.length;
  };
  assert.deepEqual([50, 45, 44, 45, null, 44, 46, 45, 40].map(see), [0, 1, 0, 0, 0, 0, 0, 1, 0]);
  assert.deepEqual(crossings({}, { rice: 1 }, ['rice']), { fresh: [], notified: [] }); // alert removed
  assert.deepEqual(crossings({ constructor: 5 } as unknown as Record<string, number>, {}, []), { fresh: [], notified: [] });
});

test('editing alerts: met ones stay quiet, unchanged ones keep their state', () => {
  const base = { place: 'ncr', origin: 'local' as const };
  const prices = { rice: 40, egg: 9 };
  assert.deepEqual(carryOver(null, { ...base, alerts: { rice: 45, egg: 8 } }, prices), ['rice']);
  // crossed since the last run: another edit must not swallow the notification
  const prev = { ...base, alerts: { rice: 45 }, notified: [] };
  assert.deepEqual(carryOver(prev, { ...base, alerts: { rice: 45, egg: 10 } }, prices), ['egg']);
  assert.deepEqual(carryOver(prev, { ...base, alerts: { rice: 42 } }, prices), ['rice']); // new target
  assert.deepEqual(carryOver(prev, { ...base, place: '012800000', alerts: { rice: 45 } }, prices), ['rice']); // moved
  // the area doesn't matter for gadgets
  const g = 'g:iphone-17|256GB';
  assert.deepEqual(carryOver({ ...base, alerts: { [g]: 5 }, notified: [] }, { ...base, place: null, alerts: { [g]: 5 } }, { [g]: 4 }), []);
});

test('base64url', () => {
  assert.equal(toB64(new Uint8Array([251, 255, 0])), '-_8A');
  assert.deepEqual([...fromB64('-_8A')], [251, 255, 0]);
  assert.throws(() => fromB64('a b'));
});

test('iPhones need the Home Screen, Macs do not', () => {
  const b = { userAgent: 'Mozilla/5.0 (Linux; Android 15)', touchPoints: 5, standalone: false, hasPush: true };
  assert.equal(pushSupport(b), 'yes');
  assert.equal(pushSupport({ ...b, hasPush: false }), 'no');
  const iphone = { ...b, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', hasPush: false };
  assert.equal(pushSupport(iphone), 'install');
  assert.equal(pushSupport({ ...iphone, standalone: true, hasPush: true }), 'yes');
  assert.equal(pushSupport({ ...iphone, standalone: true }), 'no'); // before iOS 16.4
  const mac = { ...b, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', touchPoints: 0 };
  assert.equal(pushSupport(mac), 'yes');
  assert.equal(pushSupport({ ...mac, touchPoints: 5, hasPush: false }), 'install'); // iPad
});
