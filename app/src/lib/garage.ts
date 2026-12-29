// Your vehicles and what you saved at stations. All of it stays on the device.
// Pure (no RN imports) so it runs under node --test.

import type { Reports } from './shops.ts';

export type Vehicle = {
  id: string;
  kind: 'motorcycle' | 'car';
  name: string;
  /** catalog key, e.g. "fuel_ron91" */
  fuel: string;
  /** liters */
  tank: number;
  /** km per liter */
  kmpl: number;
};

export type Fill = { place: string; name: string; at: string; liters: number; price: number; vehicle: string | null };

/** Stored under MAP_KEY; "Clear saved data" erases it with everything else that starts with "presyo.". */
export type MapSaved = { fav: string[]; reports: Reports; fills: Fill[] };
export const MAP_KEY = 'presyo.map.v1';
export const NOTHING_SAVED: MapSaved = { fav: [], reports: {}, fills: [] };

export const NEW_VEHICLE: Record<Vehicle['kind'], Pick<Vehicle, 'tank' | 'kmpl'>> = {
  motorcycle: { tank: 5, kmpl: 40 },
  car: { tank: 40, kmpl: 12 },
};

type VehiclePrefs = { vehicles: Vehicle[]; vehicle: string | null; fuel: string; kmpl: number };

/** The vehicle in use, or one made up from Settings when none was added. */
export function activeVehicle(prefs: VehiclePrefs): Vehicle & { saved: boolean } {
  const v = prefs.vehicles.find((x) => x.id === prefs.vehicle);
  if (v) return { ...v, saved: true };
  const kind = prefs.kmpl >= 25 ? 'motorcycle' : 'car';
  return { id: '', kind, name: '', fuel: prefs.fuel, kmpl: prefs.kmpl, tank: NEW_VEHICLE[kind].tank, saved: false };
}

/** Prefs after choosing, adding or editing a vehicle: Today and the trip calculator follow it. */
export function withVehicle<T extends VehiclePrefs>(prefs: T, v: Vehicle): Pick<VehiclePrefs, 'vehicles' | 'vehicle' | 'fuel' | 'kmpl'> {
  const known = prefs.vehicles.some((x) => x.id === v.id);
  return {
    vehicles: known ? prefs.vehicles.map((x) => (x.id === v.id ? v : x)) : [...prefs.vehicles, v],
    vehicle: v.id, fuel: v.fuel, kmpl: v.kmpl,
  };
}

/** Prefs after removing one; the next in the list takes over. */
export function withoutVehicle<T extends VehiclePrefs>(prefs: T, id: string): Partial<VehiclePrefs> {
  const vehicles = prefs.vehicles.filter((x) => x.id !== id);
  if (prefs.vehicle !== id) return { vehicles };
  const next = vehicles[0];
  return next ? { vehicles, vehicle: next.id, fuel: next.fuel, kmpl: next.kmpl } : { vehicles, vehicle: null };
}

/** Settings → Fuel changes the vehicle in use too, so the two never disagree. */
export function fuelPatch<T extends VehiclePrefs>(prefs: T, patch: { fuel?: string; kmpl?: number }): Partial<VehiclePrefs> {
  return { ...patch, vehicles: prefs.vehicles.map((v) => (v.id === prefs.vehicle ? { ...v, ...patch } : v)) };
}

/** Liters you usually buy: the middle of the last five fill-ups, else 80% of the tank. */
export function usualFill(v: Vehicle, fills: Fill[]): number {
  const last = fills.filter((f) => f.vehicle === (v.id || null)).slice(-5).map((f) => f.liters).sort((a, b) => a - b);
  const liters = last.length ? last[Math.floor(last.length / 2)] : v.tank * 0.8;
  return Math.round(liters * 10) / 10;
}

/** Spent on fuel in a month ("2026-12"). */
export const spentIn = (fills: Fill[], month: string) => fills
  .filter((f) => f.at.startsWith(month))
  .reduce((sum, f) => sum + f.liters * f.price, 0);

export function withReport(saved: MapSaved, place: string, key: string, p: number, at: string): MapSaved {
  return { ...saved, reports: { ...saved.reports, [place]: { ...saved.reports[place], [key]: { p, at } } } };
}

export function withoutReport(saved: MapSaved, place: string, key: string): MapSaved {
  const { [key]: _gone, ...rest } = saved.reports[place] ?? {};
  const { [place]: _place, ...others } = saved.reports;
  return { ...saved, reports: Object.keys(rest).length ? { ...others, [place]: rest } : others };
}

/** A fill-up also tells what the station charges. The last 200 are kept. */
export function withFill(saved: MapSaved, key: string, fill: Fill): MapSaved {
  return { ...withReport(saved, fill.place, key, fill.price, fill.at), fills: [...saved.fills, fill].slice(-200) };
}

export const toggleFav = (saved: MapSaved, id: string): MapSaved => ({
  ...saved, fav: saved.fav.includes(id) ? saved.fav.filter((x) => x !== id) : [...saved.fav, id],
});
