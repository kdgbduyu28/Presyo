// Checks on everything the public endpoints accept.

import { MAX_ALERTS, type AlertPrefs } from '../lib/alerts.ts';
import { fromB64 } from '../lib/b64.ts';
import type { Subscription } from './webpush.ts';

export const MAX_BODY = 16 * 1024;

export type PushPrefs = AlertPrefs & { lang: 'en' | 'fil' };

/** The browsers' own push services. The server only ever calls these. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge on Android, Samsung Internet, Opera, Brave
  /^jmt17\.google\.com$/, // some Chrome versions
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, // Firefox
  /^([a-z0-9-]+\.)*push\.apple\.com$/, // Safari, iPhone
  /^([a-z0-9-]+\.)+notify\.windows\.com$/, // Edge
];

export function isPushEndpoint(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 1024) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function bytesOf(v: unknown): number[] | Uint8Array {
  if (typeof v !== 'string' || v.length > 200) return [];
  try {
    return fromB64(v);
  } catch {
    return [];
  }
}

export function parseSubscription(v: unknown): Subscription | null {
  if (!isObject(v) || !isObject(v.keys) || !isPushEndpoint(v.endpoint)) return null;
  const point = bytesOf(v.keys.p256dh);
  if (point.length !== 65 || point[0] !== 4 || bytesOf(v.keys.auth).length !== 16) return null;
  return { endpoint: v.endpoint, p256dh: v.keys.p256dh as string, auth: v.keys.auth as string };
}

const FOOD_ID = /^[a-z][a-z0-9_]{1,59}$/;
const GADGET_ID = /^g:[a-z0-9-]{1,120}\|[^|\u0000-\u001f\u007f]{1,60}$/;

/** Only the known fields survive, so nothing else can be stored. */
export function parsePrefs(v: unknown): PushPrefs | null {
  if (!isObject(v) || !isObject(v.alerts)) return null;
  const entries = Object.entries(v.alerts);
  if (entries.length > MAX_ALERTS) return null;
  const alerts: Record<string, number> = {};
  for (const [id, target] of entries) {
    if (!FOOD_ID.test(id) && !GADGET_ID.test(id)) return null;
    if (typeof target !== 'number' || !(target > 0 && target <= 10_000_000)) return null;
    alerts[id] = target;
  }
  const { place, origin, lang } = v;
  if (place !== null && !(typeof place === 'string' && /^(ncr|\d{9})$/.test(place))) return null;
  if (origin !== 'local' && origin !== 'imported' && origin !== 'any') return null;
  if (lang !== 'en' && lang !== 'fil') return null;
  return { alerts, place, origin, lang };
}

/** The JSON body, or null when it is too big or not JSON. Stops reading at the limit. */
export async function readJson(request: Request, max = MAX_BODY): Promise<unknown> {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '') || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    return null;
  }
}
