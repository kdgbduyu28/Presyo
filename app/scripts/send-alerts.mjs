// After a deploy: ask the site to check everyone's price alerts, a page at a time.
// Always exits 0: a problem here is a warning, never a failed price update. Anything not
// sent is picked up by the next run, because the site remembers who was told what.
//
//   PUSH_RUN_SECRET=… node scripts/send-alerts.mjs [https://presyo.pages.dev]

import { readFileSync } from 'node:fs';

const site = process.argv[2] ?? 'https://presyo.pages.dev';
const secret = process.env.PUSH_RUN_SECRET;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function page(body) {
  const res = await fetch(`${site}/api/push/run`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const answer = await res.json().catch(() => ({ error: 'not JSON' }));
  return { status: res.status, answer };
}

async function main() {
  if (!secret) {
    console.log('::notice::PUSH_RUN_SECRET is not set; push price alerts are off.');
    return;
  }
  const { generated_at: generated } = JSON.parse(readFileSync(new URL('../dist/data/meta.json', import.meta.url), 'utf8'));
  const total = { checked: 0, sent: 0, expired: 0, failed: 0 };
  let after = null;
  let waits = 0;
  for (;;) {
    const { status, answer } = await page({ generated, after });
    if (status === 409 && waits++ < 12) {
      await wait(10_000); // the new deployment isn't live everywhere yet
      continue;
    }
    if (status === 503 && answer.error === 'off') {
      console.log('::notice::Push price alerts are not configured on Cloudflare; skipped.');
      return;
    }
    if (status !== 200) throw new Error(`the site answered ${status} (${answer.error ?? 'no reason'})`);
    for (const k of Object.keys(total)) total[k] += answer[k];
    after = answer.next;
    if (after === null) break;
  }
  console.log(`Price alerts: ${total.checked} checked, ${total.sent} sent, ${total.expired} expired, ${total.failed} failed.`);
  if (total.failed) console.log(`::warning::${total.failed} price alert notifications failed; they are retried next time.`);
}

await main().catch((e) => console.log(`::warning::Price alerts were not sent: ${e.message}`));
