// Push price alerts, server side. The Pages Functions in functions/api/push are thin wrappers
// around these. Everything answers "off" until the D1 binding and the keys are configured.

import { carryOver, crossings, pricesFor, type AlertTable } from '../lib/alerts.ts';
import { toB64, type Bytes } from '../lib/b64.ts';
import { alertMessage, welcomeMessage } from './message.ts';
import { isPushEndpoint, parsePrefs, parseSubscription, readJson, type PushPrefs } from './validate.ts';
import { deliver, vapidSigner, type Fetcher, type Vapid } from './webpush.ts';

// The parts of Cloudflare's D1 this uses (no workers-types dependency).
type Result<T> = { results: T[]; meta: { changes: number } };
type Statement = {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<Result<T>>;
  run(): Promise<Result<unknown>>;
};
export type Db = { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<Result<unknown>[]> };

export type Env = {
  PUSH_DB?: Db;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** Contact for the push services: https: or mailto:. Defaults to the site. */
  VAPID_SUBJECT?: string;
  PUSH_RUN_SECRET?: string;
  ASSETS?: { fetch(url: string): Promise<Response> };
};

type Row = { id: string; endpoint: string; p256dh: string; auth: string; prefs: string; notified: string };

/** Each call checks this many subscriptions: at most as many pushes, well under the free plan's
 *  50 outgoing requests and light enough for its 10 ms of CPU. */
export const PAGE = 20;
/** Keeps a full run (and the count below) far from the free D1 limits. */
export const MAX_SUBSCRIPTIONS = 2000;

const defaultFetch: Fetcher = (url, init) => fetch(url, init);

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}
const off = () => json(503, { error: 'off' });
const invalid = () => json(400, { error: 'invalid' });

function configOf(env: Env): { db: Db; vapid: Vapid; secret: string } | null {
  const { PUSH_DB: db, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, PUSH_RUN_SECRET: secret } = env;
  if (!db || !publicKey || !privateKey || !secret) return null;
  return { db, secret, vapid: { publicKey, privateKey, subject: env.VAPID_SUBJECT || 'https://presyo.pages.dev' } };
}

async function sha256(text: string): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Compares digests, always all 32 bytes, so timing says nothing about the secret. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const bearer = (request: Request) => /^Bearer (\S{1,200})$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';

/** The prices published with this same deployment. */
async function loadTable(request: Request, env: Env): Promise<AlertTable | null> {
  try {
    const res = await env.ASSETS?.fetch(new URL('/data/alert-prices.json', request.url).toString());
    // A missing file is answered with the app's HTML, which fails to parse.
    const table = res?.ok ? ((await res.json()) as AlertTable) : null;
    return table?.food && table.gadgets ? table : null;
  } catch {
    return null;
  }
}

/** The record this request may change: its id plus the secret given out when it was created. */
async function owned(request: Request, db: Db): Promise<Row | null> {
  const [id, token] = bearer(request).split('.');
  if (!id || !token) return null;
  const row = await db.prepare('SELECT * FROM subs WHERE id = ?').bind(id).first<Row & { token_hash: string }>();
  return row && (await sameSecret(toB64(await sha256(token)), row.token_hash)) ? row : null;
}

/** GET /api/push: the key to subscribe with, or null while the feature is off. */
export function status(env: Env): Response {
  return json(200, { publicKey: configOf(env)?.vapid.publicKey ?? null });
}

/** POST /api/push: switch notifications on for one browser. */
export async function create(request: Request, env: Env, send: Fetcher = defaultFetch): Promise<Response> {
  const config = configOf(env);
  if (!config) return off();
  const body = (await readJson(request)) as { subscription?: unknown } | null;
  const sub = parseSubscription(body?.subscription);
  const prefs = parsePrefs(body);
  if (!sub || !prefs) return invalid();

  const { db } = config;
  const count = await db.prepare('SELECT count(*) AS n FROM subs').first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_SUBSCRIPTIONS) return json(503, { error: 'full' });

  const table = await loadTable(request, env);
  const prices = table ? pricesFor(table, Object.keys(prefs.alerts), prefs.place, prefs.origin) : {};
  const id = crypto.randomUUID();
  const token = toB64(crypto.getRandomValues(new Uint8Array(32)));
  const made = await db
    .prepare('INSERT INTO subs (id, token_hash, endpoint, p256dh, auth, prefs, notified) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(id, toB64(await sha256(token)), sub.endpoint, sub.p256dh, sub.auth, JSON.stringify(prefs),
      JSON.stringify(carryOver(null, prefs, prices)))
    .run();
  // Someone else's record, or this browser's from before its data was cleared: it needs a new address.
  if (!made.meta.changes) return json(409, { error: 'exists' });

  // Only addresses the push service accepts are kept.
  if ((await deliver(sub, welcomeMessage(prefs.lang), vapidSigner(config.vapid), send)) !== 'sent') {
    await db.prepare('DELETE FROM subs WHERE id = ?').bind(id).run();
    return json(502, { error: 'rejected' });
  }
  return json(201, { id, token });
}

/** PUT /api/push: replace the alerts of one's own record. */
export async function update(request: Request, env: Env): Promise<Response> {
  const config = configOf(env);
  if (!config) return off();
  const row = await owned(request, config.db);
  if (!row) return json(404, { error: 'unknown' });
  const prefs = parsePrefs(await readJson(request));
  if (!prefs) return invalid();

  const table = await loadTable(request, env);
  const prices = table ? pricesFor(table, Object.keys(prefs.alerts), prefs.place, prefs.origin) : {};
  const prev = { ...(JSON.parse(row.prefs) as PushPrefs), notified: JSON.parse(row.notified) as string[] };
  await config.db.prepare('UPDATE subs SET prefs = ?, notified = ? WHERE id = ?')
    .bind(JSON.stringify(prefs), JSON.stringify(carryOver(prev, prefs, prices)), row.id).run();
  return json(200, { ok: true });
}

/** DELETE /api/push: delete one's own record. Needs only the database, so it works even with the feature switched off. */
export async function remove(request: Request, env: Env): Promise<Response> {
  if (!env.PUSH_DB) return off();
  const row = await owned(request, env.PUSH_DB);
  if (!row) return json(404, { error: 'unknown' });
  await env.PUSH_DB.prepare('DELETE FROM subs WHERE id = ?').bind(row.id).run();
  return json(200, { ok: true });
}

/**
 * POST /api/push/run: check one page of subscriptions against the deployed prices and notify.
 * Called by scripts/send-alerts.mjs until `next` is null. 409 = this deployment isn't the
 * expected one yet.
 */
export async function run(request: Request, env: Env, send: Fetcher = defaultFetch): Promise<Response> {
  const config = configOf(env);
  if (!config) return off();
  if (!(await sameSecret(bearer(request), config.secret))) return json(401, { error: 'unauthorized' });
  const body = (await readJson(request)) as { after?: unknown; generated?: unknown } | null;
  if (!body) return invalid();
  const after = typeof body.after === 'string' ? body.after.slice(0, 64) : '';
  const table = await loadTable(request, env);
  if (!table) return json(503, { error: 'no prices' });
  if (body.generated !== table.generated) return json(409, { error: 'other deployment' });

  const { db, vapid } = config;
  const { results: rows } = await db
    .prepare('SELECT id, endpoint, p256dh, auth, prefs, notified FROM subs WHERE id > ? ORDER BY id LIMIT ?')
    .bind(after, PAGE).all<Row>();

  const changed = rows.flatMap((row) => {
    const prefs = JSON.parse(row.prefs) as PushPrefs;
    const prices = pricesFor(table, Object.keys(prefs.alerts), prefs.place, prefs.origin);
    const { fresh, notified } = crossings(prefs.alerts, prices, JSON.parse(row.notified) as string[]);
    const next = JSON.stringify(notified);
    return next === row.notified ? [] : [{ row, prefs, prices, fresh, notified, next }];
  });

  // Record first, send second: a crash or an overlapping run can lose a notification but never
  // repeat one. The old values in WHERE make each change happen once, and not over a newer edit.
  const set = (c: (typeof changed)[number], to: string, from: string) =>
    db.prepare('UPDATE subs SET notified = ? WHERE id = ? AND prefs = ? AND notified = ?').bind(to, c.row.id, c.row.prefs, from);
  const claimed = changed.length ? await db.batch(changed.map((c) => set(c, c.next, c.row.notified))) : [];
  const due = changed.filter((c, i) => c.fresh.length > 0 && claimed[i].meta.changes === 1);

  const authorize = vapidSigner(vapid);
  const outcomes = await Promise.all(due.map((c) => (isPushEndpoint(c.row.endpoint)
    ? deliver(c.row, alertMessage(c.fresh, c.prefs, c.prices, table), authorize, send) : 'gone' as const)));

  const fixes = due.flatMap((c, i) => {
    if (outcomes[i] === 'gone') return [db.prepare('DELETE FROM subs WHERE id = ?').bind(c.row.id)];
    // Not delivered: arm these again so the next run retries.
    if (outcomes[i] === 'failed') return [set(c, JSON.stringify(c.notified.filter((id) => !c.fresh.includes(id))), c.next)];
    return [];
  });
  if (fixes.length) await db.batch(fixes);

  const n = (o: string) => outcomes.filter((x) => x === o).length;
  return json(200, {
    checked: rows.length, sent: n('sent'), expired: n('gone'), failed: n('failed'),
    next: rows.length === PAGE ? rows[rows.length - 1].id : null,
  });
}

/** Never leak an error's details to the caller. */
export async function guarded(handler: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (e) {
    console.error('push:', e instanceof Error ? e.message : 'error');
    return json(500, { error: 'server' });
  }
}
