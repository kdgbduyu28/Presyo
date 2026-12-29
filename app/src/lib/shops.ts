// Fuel stations and LPG shops on the price map, and what one of them charges: the price you
// saved there, or an estimate from DOE's report. Pure (no RN imports) so it runs under node --test.

import { daysAgo, type Price, value } from './format.ts';

export type ShopRow = [
  id: string,
  name: string, // "" when OpenStreetMap has none
  brand: string, // DOE's name, "Independent", "*" (LPG: the area's price) or "" (unknown: no estimate)
  lat: number,
  lng: number,
  city: string,
  area: string | null, // whose report prices it
  street?: string,
];

/** One area's latest report: product -> brand -> price. `to`: the prices include the changes
 *  the oil companies announced after the report, up to this day. */
export type AreaPrices = { start: string; end: string; to?: string; p: Record<string, Record<string, Price>> };
export type ShopFile = { areas: Record<string, AreaPrices>; shops: ShopRow[] };
export type ShopIndex = { checked: string; cell: number; fuel: string[] };

export type Shop = {
  id: string; name: string; brand: string; lat: number; lng: number; city: string; area: string | null; street?: string;
};

export const toShop = (r: ShopRow): Shop => ({
  id: r[0], name: r[1], brand: r[2], lat: r[3], lng: r[4], city: r[5], area: r[6], street: r[7],
});

/** Prices you saved: place -> product -> price and the day (Philippine time). */
export type Reports = Record<string, Record<string, { p: number; at: string }>>;

/** Pump prices move every Tuesday: after this many days a price is no longer trusted (as in lib/fuel.ts). */
export const FRESH_DAYS = 10;

export type ShopPrice = {
  price: number;
  kind: 'mine' | 'estimate';
  /** the day it was saved, or the last day the estimate covers */
  at: string;
  /** DOE's range for the brand, when it is one */
  range?: [number, number];
  /** older than FRESH_DAYS */
  old: boolean;
};

/** A price you saved lately wins; after that DOE's estimate; an old one of yours only if there is nothing else. */
export function shopPrice(shop: Shop, key: string, areas: ShopFile['areas'], reports: Reports, now?: Date): ShopPrice | null {
  const saved = reports[shop.id]?.[key];
  const mine: ShopPrice | null = saved ? { price: saved.p, kind: 'mine', at: saved.at, old: daysAgo(saved.at, now) > FRESH_DAYS } : null;
  if (mine && !mine.old) return mine;
  return estimate(shop, key, areas, now) ?? mine;
}

/** DOE's price for the brand in the area: the middle, when it gives a range. */
export function estimate(shop: Shop, key: string, areas: ShopFile['areas'], now?: Date): ShopPrice | null {
  const area = shop.area && shop.brand ? areas[shop.area] : undefined;
  const p = area?.p[key]?.[shop.brand] ?? null;
  const mid = value(p);
  if (!area || mid == null) return null;
  return {
    price: Math.round(mid * 100) / 100, kind: 'estimate', at: area.to ?? area.end, old: daysAgo(area.to ?? area.end, now) > FRESH_DAYS,
    ...(Array.isArray(p) && p[0] !== p[1] ? { range: p } : {}),
  };
}

/** Ids of the map cells within `km` of a point, out of those that exist. */
export function cellsNear(index: ShopIndex, lat: number, lng: number, km: number): string[] {
  const dLat = km / 111.2;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  const at = (deg: number) => Math.floor(deg / index.cell);
  const exists = new Set(index.fuel);
  const out: string[] = [];
  for (let y = at(lat - dLat); y <= at(lat + dLat); y++) {
    for (let x = at(lng - dLng); x <= at(lng + dLng); x++) if (exists.has(`${y}_${x}`)) out.push(`${y}_${x}`);
  }
  return out;
}

/** Several cell files as one. */
export function mergeFiles(files: ShopFile[]): ShopFile {
  return { areas: Object.assign({}, ...files.map((f) => f.areas)), shops: files.flatMap((f) => f.shops) };
}
