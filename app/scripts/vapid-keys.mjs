// Makes the key pair that signs push notifications (one-time setup, see docs/push-alerts.md).
// Writes two files into the folder you name and prints nothing secret.
//
//   node scripts/vapid-keys.mjs ~/presyo-push

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/vapid-keys.mjs <folder outside the repository>');
  process.exit(2);
}
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const point = Buffer.from(await crypto.subtle.exportKey('raw', publicKey)).toString('base64url');
const { d } = await crypto.subtle.exportKey('jwk', privateKey);
const options = { mode: 0o600, flag: 'wx' }; // never overwrite: new keys cut off everyone subscribed
mkdirSync(dir, { recursive: true, mode: 0o700 });
writeFileSync(join(dir, 'vapid-public.txt'), point, options);
writeFileSync(join(dir, 'vapid-private.txt'), d, options);
console.log(`Wrote vapid-public.txt and vapid-private.txt to ${dir}`);
