import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  fare, fxPer, meralcoBill, railFare, utilityBill, utilityRate, waterProviders,
  type BillPoint, type RailFile, type UtilitiesFile, type WaterFile,
} from './bills.ts';

const table = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, '../../../data/static', name), 'utf8'));

const jeep = { base: 14, base_km: 4, per_km: 2 };

test('fare: minimum covers the base km, each started km after adds the rate', () => {
  assert.equal(fare(jeep, 1), 14);
  assert.equal(fare(jeep, 4), 14);
  assert.equal(fare(jeep, 4.2), 16);
  assert.equal(fare(jeep, 5), 16);
  assert.equal(fare(jeep, 10), 26);
});

test('fare: rounds to 25 centavos; discount is 20% off the regular fare', () => {
  assert.equal(fare({ base: 13, base_km: 4, per_km: 1.8 }, 5), 14.75); // 14.80
  assert.equal(fare({ base: 15, base_km: 5, per_km: 2.49 }, 6), 17.5); // 17.49
  assert.equal(fare(jeep, 4, { discountPct: 20 }), 11.25); // 11.20
  assert.equal(fare(jeep, 5, { discountPct: 20 }), 12.75); // 12.80
});

// Meralco, September 2026 (non-lifeline)
const sep: BillPoint[] = [[50, 755.2], [70, 1047.62], [100, 1486.29], [200, 2948.48], [300, 4515.51],
  [400, 6144.47], [500, 7961.65], [600, 9549.19], [1000, 15934.27]];

test('meralcoBill: table levels are exact, the first band is linear', () => {
  assert.equal(meralcoBill(sep, 200), 2948.48);
  const b150 = meralcoBill(sep, 150)!;
  assert.ok(Math.abs(b150 - (1486.29 + 2948.48) / 2) < 0.01);
});

test('meralcoBill: above a band edge the higher distribution rate applies to all kWh', () => {
  const b250 = meralcoBill(sep, 250)!;
  // fixed ≈ ₱24.10; 300 kWh variable part scaled to 250 kWh
  assert.ok(Math.abs(b250 - (24.1 + (4515.51 - 24.1) * (250 / 300))) < 0.5);
  assert.ok(b250 > (2948.48 + 4515.51) / 2 - 400 && b250 < 4515.51);
  // within the top band: plain interpolation; beyond the table: extrapolation
  assert.ok(Math.abs(meralcoBill(sep, 550)! - (7961.65 + 9549.19) / 2) < 0.01);
  assert.ok(meralcoBill(sep, 1200)! > 15934.27);
  assert.equal(meralcoBill(sep, 0), null);
});

const utilities: UtilitiesFile = table('utilities.json');

test('utilityRate: the utility’s own rate, until DOE has a newer month', () => {
  assert.equal(utilityRate(utilities, 'DLPC', '2026-11')?.latest.rate, 13.7973);
  assert.equal(utilityRate(utilities, 'DLPC', '2026-12')?.latest.month, '2026-12');
  assert.equal(utilityRate(utilities, 'DLPC', '2027-01'), null);
  assert.equal(utilityRate(utilities, 'INEC', '2026-11'), null);
  assert.equal(utilityRate(null, 'DLPC', '2026-11'), null);
});

test('utilityBill: rate times use, plus the monthly charge with VAT', () => {
  assert.ok(Math.abs(utilityBill({ month: '2026-12', rate: 13.7973, fixed: 5, fixed_vat: 12 }, 200) - 2765.06) < 0.001);
  assert.ok(Math.abs(utilityBill({ month: '2026-12', rate: 15.41, at_kwh: 200 }, 200) - 3082) < 0.001);
});

test('utilities.json: months in order, each utility with a source', () => {
  for (const u of utilities.utilities) {
    const months = u.months.map((m) => m.month);
    assert.deepEqual(months, [...new Set(months)].sort(), u.id);
    assert.match(u.source, /^https:/);
    for (const m of u.months) assert.ok(m.rate > 5 && m.rate < 30 && (m.at_kwh || m.fixed), `${u.id} ${m.month}`);
  }
});

const rail: RailFile = table('rail.json');
const trip = (id: string, ticket: string, from: string, to: string, pct = 0) => {
  const line = rail.lines.find((l) => l.id === id)!;
  return railFare(line, line.tickets.find((k) => k.id === ticket)!, line.stations.indexOf(from), line.stations.indexOf(to), pct);
};

test('railFare: LRT-1, either direction, with the student/senior/PWD discount', () => {
  assert.deepEqual(trip('lrt1', 'stored', 'Dr. Santos', 'Fernando Poe Jr.'), { regular: 52, pay: 52 });
  assert.deepEqual(trip('lrt1', 'single', 'Fernando Poe Jr.', 'Dr. Santos'), { regular: 55, pay: 55 });
  assert.deepEqual(trip('lrt1', 'stored', 'EDSA', 'Carriedo', 50), { regular: 27, pay: 13.5 });
  assert.equal(trip('lrt1', 'stored', 'EDSA', 'EDSA'), null);
});

test('railFare: half fares for everyone round like the published matrices and don’t add up', () => {
  assert.deepEqual(trip('lrt2', 'stored', 'Recto', 'Legarda'), { regular: 15, pay: 7.5 });
  assert.deepEqual(trip('lrt2', 'single', 'Recto', 'Legarda'), { regular: 15, pay: 8 });
  assert.deepEqual(trip('lrt2', 'single', 'Recto', 'Antipolo', 50), { regular: 35, pay: 18 });
  assert.deepEqual(trip('mrt3', 'any', 'Ayala', 'Taft Avenue'), { regular: 13, pay: 6 });
  assert.deepEqual(trip('mrt3', 'any', 'Taft Avenue', 'North Avenue', 50), { regular: 28, pay: 14 });
});

test('rail.json: a fare for every pair, never lower for a longer trip', () => {
  for (const line of rail.lines) {
    const n = line.stations.length;
    for (const { id, fares } of line.tickets) {
      assert.deepEqual(fares.map((row) => row.length), Array.from({ length: n - 1 }, (_, i) => n - 1 - i), `${line.id} ${id}`);
      for (const row of fares) assert.deepEqual(row, [...row].sort((a, b) => a - b), `${line.id} ${id}`);
    }
  }
});

const water: WaterFile = {
  checked: '2026-10-12',
  concessionaires: [
    { id: 'maynilad', name: 'Maynilad', zone: 'West', url: '', adjustments: [],
      all_in: { effective: '', unsewered: 1, sewered: 1, source: '' }, areas: { all: ['caloocan'], part: ['manila'] } },
    { id: 'mwc', name: 'Manila Water', zone: 'East', url: '', adjustments: [],
      all_in: { effective: '', unsewered: 1, sewered: 1, source: '' }, areas: { all: ['pasig'], part: ['manila'] } },
  ],
};

test('waterProviders: whole-city, split city, outside Metro Manila', () => {
  assert.deepEqual(waterProviders(water, 'caloocan').map((c) => c.id), ['maynilad']);
  assert.deepEqual(waterProviders(water, 'manila').map((c) => c.id), ['maynilad', 'mwc']);
  assert.deepEqual(waterProviders(water, 'cebu'), []);
});

test('fxPer', () => {
  assert.equal(fxPer(62.8), 1);
  assert.equal(fxPer(0.3967), 100);
  assert.equal(fxPer(0.0035), 1000);
});
