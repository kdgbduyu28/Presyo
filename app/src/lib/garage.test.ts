import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  activeVehicle, type Fill, fuelPatch, NOTHING_SAVED, spentIn, toggleFav, usualFill, type Vehicle, withFill, withoutReport,
  withoutVehicle, withReport, withVehicle,
} from './garage.ts';

const moto: Vehicle = { id: 'v1', kind: 'motorcycle', name: 'Click', fuel: 'fuel_ron95', tank: 5, kmpl: 45 };
const car: Vehicle = { id: 'v2', kind: 'car', name: 'Vios', fuel: 'fuel_diesel', tank: 42, kmpl: 13 };
const none = { vehicles: [] as Vehicle[], vehicle: null, fuel: 'fuel_ron91', kmpl: 12 };

describe('vehicles', () => {
  it('makes one up from Settings until you add yours', () => {
    assert.deepEqual(activeVehicle(none), { id: '', kind: 'car', name: '', fuel: 'fuel_ron91', kmpl: 12, tank: 40, saved: false });
    assert.equal(activeVehicle({ ...none, kmpl: 40 }).tank, 5);
  });

  it('choosing one sets the fuel and mileage used everywhere', () => {
    const two = { ...none, ...withVehicle({ ...none, ...withVehicle(none, moto) }, car) };
    assert.deepEqual([two.vehicles.length, two.vehicle, two.fuel, two.kmpl], [2, 'v2', 'fuel_diesel', 13]);
    const back = { ...two, ...withVehicle(two, moto) };
    assert.deepEqual([back.vehicles.length, back.vehicle, back.fuel], [2, 'v1', 'fuel_ron95']);
    assert.deepEqual(withoutVehicle(back, 'v1'), { vehicles: [car], vehicle: 'v2', fuel: 'fuel_diesel', kmpl: 13 });
    assert.deepEqual(withoutVehicle({ ...none, ...withVehicle(none, moto) }, 'v1'), { vehicles: [], vehicle: null });
  });

  it('a change in Settings reaches the vehicle in use', () => {
    const p = { ...none, ...withVehicle(none, moto) };
    assert.deepEqual(fuelPatch(p, { kmpl: 38 }), { kmpl: 38, vehicles: [{ ...moto, kmpl: 38 }] });
    assert.deepEqual(fuelPatch(none, { fuel: 'fuel_diesel' }), { fuel: 'fuel_diesel', vehicles: [] });
  });
});

const fill = (liters: number, vehicle: string | null = 'v1', at = '2026-12-20'): Fill =>
  ({ place: 'n1', name: 'Petron', at, liters, price: 60, vehicle });

describe('fill-ups', () => {
  it('the usual one is the middle of the last five of that vehicle, else 80% of the tank', () => {
    assert.equal(usualFill(moto, []), 4);
    assert.equal(usualFill(moto, [fill(30, 'v2')]), 4);
    assert.equal(usualFill(moto, [fill(1), fill(3), fill(3.5), fill(4), fill(3.2), fill(50)]), 3.5);
  });

  it('also saves the price, and adds up by month', () => {
    const s = withFill(withFill(NOTHING_SAVED, 'fuel_ron95', fill(3, 'v1', '2026-11-30')), 'fuel_ron95', fill(4));
    assert.deepEqual(s.reports, { n1: { fuel_ron95: { p: 60, at: '2026-12-20' } } });
    assert.equal(spentIn(s.fills, '2026-12'), 240);
  });
});

it('saves and removes prices and favourites', () => {
  let s = withReport(withReport(NOTHING_SAVED, 'n1', 'a', 1, 'd'), 'n1', 'b', 2, 'd');
  s = withoutReport(s, 'n1', 'a');
  assert.deepEqual(s.reports, { n1: { b: { p: 2, at: 'd' } } });
  assert.deepEqual(withoutReport(s, 'n1', 'b').reports, {});
  assert.deepEqual(withoutReport(NOTHING_SAVED, 'x', 'y').reports, {});
  assert.deepEqual(toggleFav(toggleFav(NOTHING_SAVED, 'n1'), 'n1').fav, []);
});
