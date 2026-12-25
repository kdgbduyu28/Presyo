import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { MAX_ALERTS } from './alerts';
import { fromB64 } from './b64';
import { usePrefs } from './prefs';
import { pushSupport, type PushSupport } from './pushSupport';
import { useStored } from './stored';

// Notifications for price alerts while Presyo is closed (web only). Off until the user asks.
// The server (src/push, functions/api/push) keeps the browser's push address and a copy of the
// alerts; this keeps that copy current and holds the secret that lets only this device change it.

type Saved = {
  id: string; token: string; endpoint: string;
  /** the alerts the server has, as sent */
  sent: string;
  /** switched off here, but the server couldn't be reached to delete the record yet */
  deleting?: boolean;
};

// Not under "presyo.": "Clear saved data" must not lose the secret of a record still to be deleted.
const SAVED_KEY = 'push.presyo.v1';
const PLACE_KEY = 'presyo.alertplace.v1';
const API = '/api/push';

/** hidden = not available here, or not set up on the server; install = iPhone, add to Home Screen first. */
export type PushStatus = 'hidden' | 'install' | 'blocked' | 'off' | 'on';

type Ctx = {
  status: PushStatus;
  busy: boolean;
  error: boolean;
  turnOn: () => void;
  turnOff: () => Promise<void>;
  /** Area whose food prices the alerts follow (the one Today shows). */
  setPlace: (scope: string | null) => void;
};
const PushCtx = createContext<Ctx>({
  status: 'hidden', busy: false, error: false, turnOn: () => {}, turnOff: async () => {}, setPlace: () => {},
});

function support(): PushSupport {
  // The service worker isn't registered in development (lib/sw.ts).
  if (Platform.OS !== 'web' || __DEV__ || typeof window === 'undefined') return 'no';
  return pushSupport({
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints ?? 0,
    standalone: (navigator as { standalone?: boolean }).standalone === true
      || window.matchMedia('(display-mode: standalone)').matches,
    hasPush: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  });
}

function call(method: string, body?: string, saved?: Saved): Promise<Response> {
  const headers: Record<string, string> = {};
  if (body) headers['content-type'] = 'application/json';
  if (saved) headers.authorization = `Bearer ${saved.id}.${saved.token}`;
  return fetch(API, { method, body, headers });
}

/** The service worker, or an error if it never becomes ready (blocked, private window). */
function worker(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('no service worker')), 10_000)),
  ]);
}

const browserSubscription = async () => (await worker()).pushManager.getSubscription();

/** Subscribe this browser and store it on the server. Needs permission already granted. */
async function register(publicKey: string, payload: string): Promise<Saved> {
  const { pushManager } = await worker();
  // Always a new address: a leftover one may belong to a record whose secret is gone. Its
  // record goes away by itself the next time the push service reports it expired.
  await (await pushManager.getSubscription())?.unsubscribe();
  const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64(publicKey) });
  try {
    const res = await call('POST', JSON.stringify({ ...JSON.parse(payload), subscription: sub.toJSON() }));
    if (!res.ok) throw new Error(`push ${res.status}`);
    const { id, token } = (await res.json()) as { id: string; token: string };
    return { id, token, endpoint: sub.endpoint, sent: payload };
  } catch (e) {
    await sub.unsubscribe().catch(() => {});
    throw e;
  }
}

/** Delete the server's record; false if it couldn't be reached. */
async function erase(saved: Saved): Promise<boolean> {
  const res = await call('DELETE', undefined, saved).catch(() => null);
  return !!res && (res.ok || res.status === 404);
}

export function PushProvider({ children }: { children: ReactNode }) {
  const { prefs, ready: prefsReady } = usePrefs();
  const [can] = useState(support);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [saved, setSaved, savedReady] = useStored<Saved | null>(SAVED_KEY, null);
  // Remembered so alerts can be switched on from Settings before Today has worked out the area.
  const [lastPlace, setLastPlace, placeReady] = useStored<string | null>(PLACE_KEY, null);
  const [placeNow, setPlace] = useState<string | null | undefined>(undefined);
  const place = placeNow === undefined ? lastPlace : placeNow;
  useEffect(() => {
    if (placeReady && placeNow !== undefined && placeNow !== lastPlace) setLastPlace(placeNow);
  }, [placeReady, placeNow, lastPlace, setLastPlace]);
  const [blocked, setBlocked] = useState(() => can === 'yes' && Notification.permission === 'denied');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const payload = useMemo(
    () => JSON.stringify({ alerts: Object.fromEntries(Object.entries(prefs.alerts).slice(-MAX_ALERTS)), place, origin: prefs.origin, lang: prefs.lang }),
    [prefs.alerts, place, prefs.origin, prefs.lang],
  );
  const latest = useRef(payload);
  latest.current = payload;

  // One change at a time.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback((job: () => Promise<void>) => {
    const next = queue.current.then(job);
    queue.current = next.catch(() => {});
    return next;
  }, []);

  /** What is stored now; another tab may have switched notifications off or on. */
  const reread = useCallback(async () => {
    const raw = await AsyncStorage.getItem(SAVED_KEY).catch(() => null);
    return raw ? (JSON.parse(raw) as Saved | null) : null;
  }, []);

  useEffect(() => {
    if (can === 'no') return;
    // Without the server part this answers with the app's HTML; the option then stays hidden.
    fetch(API).then((r) => r.json()).then((c: { publicKey?: string | null }) => setPublicKey(c.publicKey ?? null)).catch(() => {});
  }, [can]);

  // Keep the server's copy in step with the alerts, and check once per visit that the browser
  // still has the subscription (browsers replace or drop them now and then).
  const checked = useRef(false);
  useEffect(() => {
    if (can !== 'yes' || !prefsReady || !savedReady || !placeReady || !saved) return;
    if (!saved.deleting && (!publicKey || (checked.current && saved.sent === payload))) return;
    const timer = setTimeout(() => {
      enqueue(async () => {
        const now = await reread();
        if (!now) return setSaved(null);
        if (now.deleting) {
          if (await erase(now)) setSaved(null);
          return;
        }
        if (!publicKey) return;
        const sub = await browserSubscription();
        checked.current = true;
        const body = latest.current;
        let lost = sub?.endpoint !== now.endpoint;
        if (lost) await erase(now);
        else if (now.sent !== body) {
          const res = await call('PUT', body, now);
          if (res.ok) return setSaved({ ...now, sent: body });
          lost = res.status === 404; // the push service had reported it expired
        }
        if (!lost) return;
        // Still wanted, so subscribe again, unless notifications were since blocked in the browser.
        setSaved(Notification.permission === 'granted' ? await register(publicKey, body) : null);
      }).catch(() => {}); // offline: tried again on the next change or visit
    }, 1500);
    return () => clearTimeout(timer);
  }, [can, prefsReady, savedReady, placeReady, saved, publicKey, payload, enqueue, reread, setSaved]);

  const turnOn = useCallback(() => {
    if (!publicKey) return;
    setBusy(true);
    setError(false);
    // Ask first: browsers want the question to come straight from the tap.
    Notification.requestPermission()
      .then((permission) => {
        setBlocked(permission === 'denied');
        if (permission !== 'granted') return;
        return enqueue(async () => {
          const old = await reread();
          if (old) await erase(old);
          setSaved(await register(publicKey, latest.current));
          checked.current = true;
        });
      })
      .catch(() => setError(true))
      .finally(() => setBusy(false));
  }, [publicKey, enqueue, reread, setSaved]);

  const turnOff = useCallback(async () => {
    setBusy(true);
    setError(false);
    await enqueue(async () => {
      const now = await reread();
      if (!now) return setSaved(null);
      setSaved((await erase(now)) ? null : { ...now, deleting: true });
      // Even if the server couldn't be reached, nothing can arrive any more.
      await (await browserSubscription())?.unsubscribe();
    }).catch(() => {});
    setBusy(false);
  }, [enqueue, reread, setSaved]);

  const status: PushStatus = can === 'no' || !savedReady ? 'hidden'
    : can === 'yes' && saved && !saved.deleting ? 'on'
      : !publicKey ? 'hidden'
        : can === 'install' ? 'install' : blocked ? 'blocked' : 'off';

  const value = useMemo(() => ({ status, busy, error, turnOn, turnOff, setPlace }),
    [status, busy, error, turnOn, turnOff, setPlace]);
  return <PushCtx.Provider value={value}>{children}</PushCtx.Provider>;
}

export const usePush = () => useContext(PushCtx);
