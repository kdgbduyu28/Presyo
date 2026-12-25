// Web Push with WebCrypto only: message encryption (RFC 8291 / RFC 8188 aes128gcm) and
// VAPID signing (RFC 8292). Runs in Cloudflare's runtime and in Node.

import { fromB64, toB64, type Bytes } from '../lib/b64.ts';

export type Subscription = { endpoint: string; p256dh: string; auth: string };
export type Vapid = { publicKey: string; privateKey: string; subject: string };

const utf8 = (s: string) => new TextEncoder().encode(s) as Bytes;
const P256 = 'P-256';

function concat(...parts: Bytes[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** JWK for a key pair given as raw base64url (65-byte public point, 32-byte private scalar). */
export function rawToJwk(publicKey: string, privateKey: string): JsonWebKey {
  const point = fromB64(publicKey);
  if (point.length !== 65 || point[0] !== 4) throw new Error('bad public key');
  return { kty: 'EC', crv: P256, x: toB64(point.slice(1, 33)), y: toB64(point.slice(33)), d: privateKey };
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** Encrypt `text` for one subscription. `fixed` (sender keys + salt) is only for the RFC's test vector. */
export async function encrypt(
  text: string, sub: Pick<Subscription, 'p256dh' | 'auth'>, fixed?: { keys: CryptoKeyPair; salt: Bytes },
): Promise<Bytes> {
  const receiver = fromB64(sub.p256dh);
  const receiverKey = await crypto.subtle.importKey('raw', receiver, { name: 'ECDH', namedCurve: P256 }, false, []);
  const keys = fixed?.keys
    ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: P256 }, true, ['deriveBits'])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const sender = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: receiverKey }, keys.privateKey, 256));

  const ikm = await hkdf(fromB64(sub.auth), shared, concat(utf8('WebPush: info\0'), receiver, sender), 32);
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // One record; 0x02 marks the last one.
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(utf8(text), new Uint8Array([2])));
  const header = new Uint8Array([0, 0, 16, 0, sender.length]); // record size 4096, key length
  return concat(salt, header, sender, new Uint8Array(body));
}

/** Authorization header values, one signature per push service. */
export function vapidSigner(v: Vapid, now = Date.now()): (endpoint: string) => Promise<string> {
  const byOrigin = new Map<string, Promise<string>>();
  let key: Promise<CryptoKey> | undefined;
  const sign = async (aud: string) => {
    key ??= crypto.subtle.importKey('jwk', rawToJwk(v.publicKey, v.privateKey), { name: 'ECDSA', namedCurve: P256 }, false, ['sign']);
    const part = (o: object) => toB64(utf8(JSON.stringify(o)));
    const exp = Math.floor(now / 1000) + 12 * 3600; // 24 h is the most allowed
    const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud, exp, sub: v.subject })}`;
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await key, utf8(unsigned));
    return `vapid t=${unsigned}.${toB64(new Uint8Array(sig))}, k=${v.publicKey}`;
  };
  return (endpoint) => {
    const { origin } = new URL(endpoint);
    let header = byOrigin.get(origin);
    if (!header) byOrigin.set(origin, (header = sign(origin)));
    return header;
  };
}

export type Outcome = 'sent' | 'gone' | 'failed';
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Deliver one message. 'gone' = the subscription no longer exists; 'failed' = try again later. */
export async function deliver(
  sub: Subscription, message: object, authorize: (endpoint: string) => Promise<string>, send: Fetcher,
): Promise<Outcome> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10_000);
  try {
    const res = await send(sub.endpoint, {
      method: 'POST',
      redirect: 'manual', // never follow a push service somewhere else
      signal: abort.signal,
      headers: {
        authorization: await authorize(sub.endpoint),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(24 * 3600), // a phone that is off for longer missed the news
        urgency: 'normal',
      },
      body: await encrypt(JSON.stringify(message), sub),
    });
    await res.body?.cancel();
    if (res.status === 404 || res.status === 410) return 'gone';
    return res.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}
