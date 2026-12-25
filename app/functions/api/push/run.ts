/**
 * Cloudflare Pages Function: POST /api/push/run, checks a page of alerts after a deploy.
 * Called by scripts/send-alerts.mjs from GitHub Actions with the shared PUSH_RUN_SECRET.
 */
import { guarded, run, type Env } from '../../../src/push/api.ts';

export const onRequestPost = ({ request, env }: { request: Request; env: Env }) => guarded(() => run(request, env));
