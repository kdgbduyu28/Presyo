// DOE pump prices: one figure per product and week. Pure (no RN imports) so it
// runs under node --test.

import type { FuelFile, FuelRow } from './data';
import { daysAgo, value } from './format.ts';

/** Products a station can have on the map, most bought first. */
export const FUEL_LABEL: Record<string, string> = {
  fuel_ron91: 'Gasoline RON 91', fuel_ron95: 'Gasoline RON 95', fuel_diesel: 'Diesel',
  fuel_ron97: 'Gasoline RON 97', fuel_ron100: 'Gasoline RON 100', fuel_diesel_plus: 'Diesel Plus',
};
/** The same, short enough for a button. */
export const FUEL_SHORT: Record<string, string> = {
  fuel_ron91: 'RON 91', fuel_ron95: 'RON 95', fuel_diesel: 'Diesel',
  fuel_ron97: 'RON 97', fuel_ron100: 'RON 100', fuel_diesel_plus: 'Diesel Plus',
};

type Week = FuelFile['weeks'][number];

export type FuelSummary = {
  key: string;
  /** DOE's "common price" for the week, or the middle of the brand ranges. */
  main: number | null;
  /** `main` is DOE's common price */
  common: boolean;
  lo: number | null;
  hi: number | null;
  brands: FuelRow[];
};

export function summarizeFuel(rows: FuelRow[], key: string): FuelSummary | null {
  const mine = rows.filter((r) => r.key === key);
  if (!mine.length) return null;
  const brands = mine.filter((r) => r.brand).sort((a, b) => (value(a.p) ?? 0) - (value(b.p) ?? 0));
  const common = value(mine.find((r) => !r.brand)?.p ?? null);
  const lows = brands.map((b) => (typeof b.p === 'number' ? b.p : b.p?.[0])).filter((v): v is number => v != null);
  const highs = brands.map((b) => (typeof b.p === 'number' ? b.p : b.p?.[1])).filter((v): v is number => v != null);
  const mids = brands.map((b) => value(b.p)).filter((v): v is number => v != null).sort((a, b) => a - b);
  return {
    key, brands,
    main: common ?? (mids.length ? mids[Math.floor(mids.length / 2)] : null),
    common: common != null,
    lo: lows.length ? Math.min(...lows) : null,
    hi: highs.length ? Math.max(...highs) : null,
  };
}

/** The report before the latest one, to compare with: only when both weeks have the same kind of
 *  figure, since a common price against the middle of the brands is not a price change. */
export function previousPrice(weeks: Week[], key: string): number | null {
  if (weeks.length < 2) return null;
  const [before, latest] = weeks.slice(-2).map((w) => summarizeFuel(w.rows, key));
  return before && latest && before.common === latest.common ? before.main : null;
}

/** DOE skips weeks in some areas: is the report before the latest one really the week before? */
export function weekBefore(weeks: Week[]): boolean {
  if (weeks.length < 2) return true;
  const [a, b] = weeks.slice(-2).map((w) => Date.parse(w.start));
  return b - a <= 8 * 86_400_000;
}

/** DOE reports weekly; older than this and the pump price has likely moved on. */
export const isStale = (end: string, now?: Date) => daysAgo(end, now) > 10;
