// Price alerts: which price an alert watches and when it fires. Pure (no RN imports).
// Used by Today's banner, by scripts/alert-prices.mjs (the price table built with each
// deploy) and by the push notifications (src/push), so all three agree.

import { pickVariant, type OriginPref } from './basket.ts';
import type { GadgetFile, SummaryItem } from './data';
import { value } from './format.ts';
import { bestOffer, gadgetId, metAlerts, parseGadgetId } from './gadgets.ts';
import type { FoodSource } from './places.ts';

/** Most alerts one browser can have on the server (src/push); the app sends the newest. */
export const MAX_ALERTS = 50;

export type Prices = Record<string, number | null>;

/** The area whose averages Today shows: 'ncr' or a PSA area code (summary/<scope>.json). */
export function alertScope(source: FoodSource | null): string | null {
  if (!source) return null;
  return source.kind === 'da' ? 'ncr' : source.code;
}

/** Item key -> the price alerts use, for one area's headline items. */
export function foodPrices(items: SummaryItem[], origin: OriginPref): Prices {
  const out: Prices = {};
  for (const it of items) out[it.key] = value(pickVariant(it, origin).last);
  return out;
}

/** Alert id -> lowest price you can buy at now (null = out of stock), for one model. */
export function gadgetPrices(file: Pick<GadgetFile, 'key' | 'variants'>): Prices {
  const out: Prices = {};
  for (const v of file.variants) out[gadgetId(file.key, v.spec)] = bestOffer(v)?.price ?? null;
  return out;
}

/** Every price an alert can watch, in one small file (data/alert-prices.json). */
export type AlertTable = {
  /** meta.json's generated_at of the same build */
  generated: string;
  /** scope -> item key -> price, or [local, imported, cheapest] where the choice matters */
  food: Record<string, Record<string, number | [number | null, number | null, number | null] | null>>;
  /** item key -> name, unit, tab */
  items: Record<string, [name: string, unit: string, cat: string]>;
  gadgets: Prices;
  /** model key -> name */
  models: Record<string, string>;
};

const ORIGINS: OriginPref[] = ['local', 'imported', 'any'];

export function alertTable(generated: string, summaries: Record<string, SummaryItem[]>, gadgets: GadgetFile[]): AlertTable {
  const table: AlertTable = { generated, food: {}, items: {}, gadgets: {}, models: {} };
  // Metro Manila first: its item names win.
  const scopes = Object.keys(summaries).sort((a, b) => Number(b === 'ncr') - Number(a === 'ncr') || a.localeCompare(b));
  for (const scope of scopes) {
    const [local, imported, any] = ORIGINS.map((o) => foodPrices(summaries[scope], o));
    const row: AlertTable['food'][string] = {};
    for (const it of summaries[scope]) {
      const k = it.key;
      table.items[k] ??= [it.item, it.unit, it.cat];
      row[k] = local[k] === imported[k] && local[k] === any[k] ? local[k] : [local[k], imported[k], any[k]];
    }
    table.food[scope] = row;
  }
  for (const g of gadgets) {
    Object.assign(table.gadgets, gadgetPrices(g));
    table.models[g.key] = g.name;
  }
  return table;
}

/** Current prices of these alert ids, for someone in `place` who prefers `origin`. */
export function pricesFor(table: AlertTable, ids: string[], place: string | null, origin: OriginPref): Prices {
  const out: Prices = {};
  const food = (place && table.food[place]) || {};
  for (const id of ids) {
    const p = parseGadgetId(id) ? table.gadgets[id] : food[id];
    const n = Array.isArray(p) ? p[ORIGINS.indexOf(origin)] : p;
    out[id] = typeof n === 'number' ? n : null;
  }
  return out;
}

/**
 * One notification per crossing. `notified` holds the alerts already told about; one leaves
 * the list (re-arms) once its price is seen above the target. A price that is missing, such as
 * a gadget out of stock, is not a rise, so it keeps its place.
 */
export function crossings(alerts: Record<string, number>, prices: Prices, notified: string[]) {
  const met = metAlerts(alerts, prices);
  const fresh: string[] = [];
  const next: string[] = [];
  for (const id of Object.keys(alerts)) {
    const told = notified.includes(id);
    if (Object.hasOwn(met, id)) {
      next.push(id);
      if (!told) fresh.push(id);
    } else if (told && prices[id] == null) {
      next.push(id);
    }
  }
  return { fresh, notified: next };
}

export type AlertPrefs = { alerts: Record<string, number>; place: string | null; origin: OriginPref };

/**
 * The `notified` list after someone edits their alerts. An alert whose target or price basis
 * (area, local/imported) changed starts over: if it is met right now the app already says
 * so on screen, so only a later drop is news. Unchanged alerts keep their state.
 */
export function carryOver(prev: (AlertPrefs & { notified: string[] }) | null, next: AlertPrefs, prices: Prices): string[] {
  const met = metAlerts(next.alerts, prices);
  return Object.keys(next.alerts).filter((id) => {
    const sameBasis = !!prev && prev.alerts[id] === next.alerts[id]
      && (parseGadgetId(id) != null || (prev.place === next.place && prev.origin === next.origin));
    return sameBasis ? prev.notified.includes(id) : Object.hasOwn(met, id);
  });
}
