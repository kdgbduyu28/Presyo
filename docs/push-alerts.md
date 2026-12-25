# Push price alerts

Opt-in notifications when an item reaches its target price with Presyo closed. Web only
(including Android browsers, and iPhone/iPad once added to the Home Screen); the Android APK
keeps the on-device banner. Everything fits Cloudflare's free plan.

## Setup (once)

Until every step is done the app hides the option and the workflow skips its step.
Run from `app/`, signed in with `npx wrangler@4 login`.

1. Create the database and its table:

   ```bash
   npx wrangler@4 d1 create presyo-push
   npx wrangler@4 d1 execute presyo-push --remote --file src/push/schema.sql
   ```

   If wrangler offers to add the binding to a config file, say no: a `wrangler.toml` would take
   over the project's dashboard settings.
2. Cloudflare dashboard → Workers & Pages → `presyo` → Settings → Bindings → Add → D1
   database: variable name `PUSH_DB`, database `presyo-push` (Production).
3. Make the signing keys and a shared secret, in a folder outside the repository:

   ```bash
   node scripts/vapid-keys.mjs ~/presyo-push
   openssl rand -hex 32 | tr -d '\n' > ~/presyo-push/run-secret.txt
   ```
4. Store them. The last command needs the same value as the third:

   ```bash
   npx wrangler@4 pages secret put VAPID_PUBLIC_KEY --project-name presyo < ~/presyo-push/vapid-public.txt
   npx wrangler@4 pages secret put VAPID_PRIVATE_KEY --project-name presyo < ~/presyo-push/vapid-private.txt
   npx wrangler@4 pages secret put PUSH_RUN_SECRET --project-name presyo < ~/presyo-push/run-secret.txt
   gh secret set PUSH_RUN_SECRET --repo kdgbduyu28/Presyo < ~/presyo-push/run-secret.txt
   ```

   Optional: `VAPID_SUBJECT`, a `mailto:` or `https:` contact for the push services. It defaults
   to the site's address.
5. Redeploy so the settings take effect: Actions → Update prices → Run workflow. The "Send
   price alerts" step should print `Price alerts: 0 checked, …`.
6. Open https://presyo.pages.dev → Settings → Price alert notifications → turn it on. A
   "Price notifications are on" notification confirms it works.

Keep the VAPID keys in a password manager, then delete the folder. New keys cut off everyone
already subscribed (they'd have to turn notifications off and on again).

To switch the feature off, delete the `VAPID_PRIVATE_KEY` secret and redeploy; people can still
turn theirs off. To erase all records: `npx wrangler@4 d1 execute presyo-push --remote --command "DELETE FROM subs"`.

## What is stored

One row per browser: a random id, a hash of the secret that lets that browser change its row, the
push address and its encryption keys, the alerts and targets, the area whose food prices apply
(`ncr` or a province/city code), local/imported, the language, and which alerts were already
sent. Turning it off deletes the row, and so does the push service reporting the address as gone.
D1's own point-in-time recovery can still hold deleted rows for several days.

## How it works

- `scripts/release.sh` writes `data/alert-prices.json` into the build with `src/lib/alerts.ts`,
  the code behind Today's banner. Food uses the area's average, as on Today, not one market.
- After the deploy, `app/scripts/send-alerts.mjs` calls `/api/push/run` a page (20 records) at a
  time. It names the build it expects, so prices from an older deployment are never used.
- An alert is sent once, then waits until its price is seen above the target. Out of stock or not
  reported doesn't count as above. Alerts already met when they are set don't notify.
- Being notified is recorded before sending, so nothing is sent twice. If the push service
  refuses, the alert is armed again for the next run.

## Limits

50 alerts per browser, 16 KB per request, 2,000 browsers (`MAX_SUBSCRIPTIONS`). Only the browser
vendors' push hosts are accepted (`src/push/validate.ts`); a browser on another service gets an
error when turning notifications on. The endpoints have no per-visitor rate limit: add a
Cloudflare rate limiting rule for `/api/push` if they are ever abused.
