/**
 * Cloudflare Pages Function: /api/push, notifications for price alerts.
 *
 *   GET     the public key to subscribe with (null while the feature is off)
 *   POST    switch on for one browser → { id, token }
 *   PUT     replace that record's alerts      Authorization: Bearer <id>.<token>
 *   DELETE  delete that record                Authorization: Bearer <id>.<token>
 *
 * No CORS headers on purpose: only Presyo itself may call this. The logic, limits and tests
 * are in src/push; setup is in docs/push-alerts.md.
 */
import { create, guarded, remove, status, update, type Env } from '../../../src/push/api.ts';

type Ctx = { request: Request; env: Env };

export const onRequestGet = ({ env }: Ctx) => guarded(() => status(env));
export const onRequestPost = ({ request, env }: Ctx) => guarded(() => create(request, env));
export const onRequestPut = ({ request, env }: Ctx) => guarded(() => update(request, env));
export const onRequestDelete = ({ request, env }: Ctx) => guarded(() => remove(request, env));
