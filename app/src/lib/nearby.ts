// The places around a point on the price map: how each compares, and in what order to list them.
// Pure (no RN imports) so it runs under node --test.

import { km } from './places.ts';

export type Tone = 'low' | 'mid' | 'high';

export type MapPlace = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** street or city */
  where?: string;
  price: number | null;
  /** real = reported for this very place; estimate = its brand's or area's price; mine = you saved it */
  kind: 'real' | 'estimate' | 'mine';
  old?: boolean;
  fav?: boolean;
  brand?: string;
  /** Basket: how many items have no price here */
  missing?: number;
  /** the exact spot is unknown */
  approx?: boolean;
};

export type Compared = MapPlace & {
  /** from you */
  km: number;
  /** against the average nearby; null when there is no price or nothing to compare with */
  tone: Tone | null;
  /** the price for the amount you buy plus the drive there and back */
  real?: number;
};

/** Differences smaller than this don't count as cheaper or pricier. */
export const SAME = 0.0075;
/** Roads are longer than the straight line between two points. */
export const ROAD = 1.3;

type Pt = { lat: number; lng: number };

/** Every place within `radius` km of `centre`, with its distance from `you` and how its price compares. */
export function compare(places: MapPlace[], centre: Pt, radius: number, you: Pt): { list: Compared[]; average: number | null } {
  const near = places.filter((p) => km(centre.lat, centre.lng, p.lat, p.lng) <= radius);
  // A basket with items missing looks cheaper than it is, so it doesn't count.
  const prices = near.filter((p) => p.price != null && !p.missing).map((p) => p.price as number);
  const average = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null;
  const comparable = average != null && prices.length > 1;
  return {
    average,
    list: near.map((p) => ({
      ...p,
      km: km(you.lat, you.lng, p.lat, p.lng),
      tone: p.price == null || p.missing || !comparable ? null : toneOf(p.price, average),
    })),
  };
}

export function toneOf(price: number, average: number): Tone {
  const d = (price - average) / average;
  return d < -SAME ? 'low' : d > SAME ? 'high' : 'mid';
}

export type Drive = { kmpl: number; fuelPrice: number };

/** Fuel for the way there and back. */
export const driveCost = (distance: number, { kmpl, fuelPrice }: Drive) => ((distance * ROAD * 2) / kmpl) * fuelPrice;

/** What the trip costs in all: `amount` units at `price`, plus the drive. */
export const realCost = (price: number, amount: number, distance: number, drive: Drive) => price * amount + driveCost(distance, drive);

export type SortBy = 'price' | 'distance' | 'real';

/** Places without a (complete) price go last, whatever the order. */
export function sortPlaces(list: Compared[], by: SortBy): Compared[] {
  const rank = (p: Compared) => (p.price == null ? 2 : p.missing ? 1 : 0);
  const cost = (p: Compared) => (by === 'real' ? p.real ?? p.price ?? 0 : p.price ?? 0);
  return [...list].sort((a, b) => (by === 'distance'
    ? a.km - b.km
    : rank(a) - rank(b) || cost(a) - cost(b) || a.km - b.km));
}
