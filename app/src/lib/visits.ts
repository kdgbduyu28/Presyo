// "₱2 since your last visit" on Today. Pure (no RN imports) so it runs under node --test.

import type { SummaryItem } from './data';
import { value } from './format.ts';

/** Local and imported prices of one item are remembered apart. */
const seenKey = (scope: string, it: { key: string; origin?: string }) =>
  `${scope}:${it.key}${it.origin === 'imported' ? ':imported' : ''}`;

/** What to remember from this visit: every variety of every headline item. */
export function snapshot(scope: string, items: SummaryItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of items.flatMap((x) => [x, ...(x.variants ?? [])])) {
    const v = value(it.last);
    if (v != null) out[seenKey(scope, it)] = v;
  }
  return out;
}

/** Item key -> price change since `before`, for the varieties on screen. */
export function sinceVisit(scope: string, shown: SummaryItem[], before: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of shown) {
    const was = before[seenKey(scope, it)];
    const now = value(it.last);
    if (was != null && now != null && Math.abs(now - was) >= 0.01) out[it.key] = now - was;
  }
  return out;
}
