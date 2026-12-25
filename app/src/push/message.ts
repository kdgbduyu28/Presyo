// The words of a notification, in the subscriber's language.

import type { AlertTable, Prices } from '../lib/alerts.ts';
import { peso, UNIT_LABEL } from '../lib/format.ts';
import { parseGadgetId } from '../lib/gadgets.ts';
import { setLang, t } from '../i18n/index.ts';
import { itemName } from '../i18n/items.ts';
import type { PushPrefs } from './validate.ts';

export type Message = { title: string; body: string; url: string };

const whole = (n: number) => peso(n).replace(/\.00$/, '');
const LISTED = 4;

/** Runs without awaiting, so requests can't see each other's language. */
function inLang<T>(lang: PushPrefs['lang'], make: () => T): T {
  setLang(lang);
  try {
    return make();
  } finally {
    setLang('en');
  }
}

function nameOf(id: string, table: AlertTable): string {
  const g = parseGadgetId(id);
  if (g) return `${table.models[g.key] ?? g.key} ${g.spec}`;
  const item = table.items[id];
  return item ? itemName(item[0]) : id;
}

/** One message for all the alerts met in this run. */
export function alertMessage(ids: string[], prefs: PushPrefs, prices: Prices, table: AlertTable): Message {
  return inLang(prefs.lang, () => {
    const price = (id: string, n: number) => `${whole(n)}${UNIT_LABEL[table.items[id]?.[1] ?? ''] ?? ''}`;
    if (ids.length === 1) {
      const [id] = ids;
      const tab = parseGadgetId(id) ? 'gadgets' : table.items[id]?.[2] ?? 'today';
      return {
        title: t('{item} is now {price}', { item: nameOf(id, table), price: price(id, prices[id] as number) }),
        body: t('At or below your {target} target.', { target: price(id, prefs.alerts[id]) }),
        url: `/?tab=${encodeURIComponent(tab)}&alert=${encodeURIComponent(id)}`,
      };
    }
    const lines = ids.slice(0, LISTED).map((id) => `${nameOf(id, table)}: ${price(id, prices[id] as number)}`);
    if (ids.length > LISTED) lines.push(t('and {n} more', { n: ids.length - LISTED }));
    return { title: t('{n} items reached your target price', { n: ids.length }), body: lines.join('\n'), url: '/?tab=today' };
  });
}

/** Sent once when alerts are switched on: shows it works and proves the address is real. */
export function welcomeMessage(lang: PushPrefs['lang']): Message {
  return inLang(lang, () => ({
    title: t('Price notifications are on'),
    body: t("We'll tell you here when an item reaches your target price."),
    url: '/',
  }));
}
