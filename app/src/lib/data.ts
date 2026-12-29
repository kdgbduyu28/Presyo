import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { createLoader, LoadError } from './loader';
import type { Market, PlacesFile } from './places';
import type { Price } from './format';

// The ingest publishes plain JSON next to the web app. Native builds fetch it
// from the deployed site.
const BASE =
  process.env.EXPO_PUBLIC_DATA_URL ?? (Platform.OS === 'web' ? '/data' : 'https://presyo.pages.dev/data');

export type SeriesItem = {
  cat: string;
  item: string;
  unit: string;
  spec?: string;
  origin?: 'local' | 'imported';
  key?: string;
  s: Price[];
};
export type SeriesFile = { periods: string[]; items: SeriesItem[] };

export type FuelRow = { key: string; brand?: string; p: Price };
export type FuelFile = { weeks: { start: string; end: string; rows: FuelRow[] }[] };

export type LpgFile = { months: { start: string; end: string; rows: { brand?: string; p: Price }[] }[] };
export type LpgMonthly = { periods: string[]; s: [number, number][] };

export type AdjustWeek = {
  start: string;
  end: string;
  status: 'ok' | 'partial';
  products: Record<string, { median: number; min: number; max: number; n: number }>;
  companies: { name: string; gasoline?: number; diesel?: number; kerosene?: number }[];
};
export type AdjustFile = { weeks: AdjustWeek[] };

export type SummaryItem = {
  key: string; item: string; unit: string; cat: string; origin?: string;
  last: Price; period: string; prev?: Price; prev_period?: string; spark: Price[];
  /** other origins of the same item (the top-level one is local first) */
  variants?: Omit<SummaryItem, 'variants'>[];
};
export type SummaryFile = { source: 'psa' | 'da_index'; items: SummaryItem[] };

export type LatestFile = {
  date: string;
  items: (Omit<SeriesItem, 's'> & { m: Record<string, Price> })[];
};

export type Meta = {
  generated_at: string;
  tabs: string[];
  sources: Record<string, { latest: string; places?: number }>;
};

export type GadgetStore = { id: string; name: string; url: string; official?: boolean; checked: string; slot: number };
export type GadgetDeal = { pct: number; drop: number; store: string; spec: string; since: string; price: number };
export type GadgetModel = {
  key: string; name: string; cat: string; make: string; specs: string[]; stores: number;
  from?: number; from_store?: string; from_spec?: string; srp?: number; deal?: GadgetDeal; low30?: boolean;
};
export type GadgetCountry = {
  cc: string; name: string; cur: string; note: string; rate: number; rate_date: string; checked: string;
};
export type GadgetIndex = {
  stores: GadgetStore[];
  end: string;
  countries: GadgetCountry[];
  categories: { id: string; label: string; count: number }[];
  models: GadgetModel[];
  /** model keys with the biggest recent price drops */
  deals: string[];
};
/** One store's offer for a model + variant; `h` = [date, price | null (not listed)] at each change. */
export type GadgetOffer = {
  store: string; price?: number; was?: number; stock?: boolean; colors?: string[]; pre?: boolean; url?: string;
  note?: string; drop?: number; since?: string; low30?: boolean;
  h: [string, number | null][];
};
export type GadgetVariant = {
  spec: string; offers: GadgetOffer[]; abroad?: { cc: string; price: number; php: number; url: string }[];
};
export type GadgetFile = { key: string; name: string; cat: string; end: string; variants: GadgetVariant[] };

export type MedicineItem = {
  name: string; desc?: string; lo?: number; med?: number; hi?: number; prev?: number; mrp?: number; use?: string;
};
export type MedicineFile = {
  dpri: { date: string; url: string } | null;
  mrp: { date: string; url: string } | null;
  items: MedicineItem[];
};

export type { Market, PlacesFile };

// Files the home screen needs, kept on the device so the app still opens
// (with the last prices) without a connection. Small files only.
const OFFLINE = /^(places|markets|meta|forex|water|fares|rail)\.json$|^(summary|fuel|lpg|power)\/|^da\/latest\.json$|^grocery\/|^gadgets\/index\.json$|^medicine\.json$/;
const OFFLINE_MAX = 250_000;

const loader = createLoader({
  fetch: (path) => fetch(`${BASE}/${path}`),
  keep: (path, size) => OFFLINE.test(path) && size <= OFFLINE_MAX,
  read: (path) => AsyncStorage.getItem(`presyo.cache.${path}`),
  write: (path, body) => AsyncStorage.setItem(`presyo.cache.${path}`, body),
});
export const load = loader.load;

// An installed app can stay open for days. Coming back to it after an hour fetches the prices again.
const MAX_AGE = 3_600_000;
let round = 0;
const screens = new Set<() => void>();

export function refreshOnReturn(): () => void {
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'active' || !loader.expire(MAX_AGE)) return;
    round++;
    screens.forEach((changed) => changed());
  });
  return () => sub.remove();
}

/** Goes up each time the prices are fetched anew. */
export const useRound = () => useSyncExternalStore(
  (changed) => {
    screens.add(changed);
    return () => screens.delete(changed);
  },
  () => round,
  () => round,
);

export type Loaded<T> = {
  data?: T;
  error?: string;
  /** failed because the site has no such file, so trying again won't help */
  missing?: boolean;
  loading: boolean;
  retry: () => void;
};

/** Fetch several files of the same kind; the ones the site doesn't have are left out. */
export function useFiles<T>(paths: string[]): Loaded<T[]> {
  const key = paths.join('|');
  const [state, setState] = useState<Omit<Loaded<T[]>, 'retry'> & { key: string }>({ loading: key !== '', key });
  const [tries, setTries] = useState(0);
  const fetched = useRound();
  const retry = useCallback(() => setTries((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    const kept = (s: typeof state) => s.key === key && s.data !== undefined;
    setState((s) => (kept(s) ? s : { loading: key !== '', key }));
    const one = (path: string) => load<T>(path).catch((e: Error) => {
      if (e instanceof LoadError && e.missing) return null;
      throw e;
    });
    Promise.all(key ? key.split('|').map(one) : []).then(
      (all) => live && setState({ data: all.filter((x): x is Awaited<T> => x != null), loading: false, key }),
      (e: Error) => live && setState((s) => (kept(s) ? s : { error: e.message, loading: false, key })),
    );
    return () => {
      live = false;
    };
  }, [key, tries, fetched]);
  if (state.key !== key) return { loading: key !== '', retry };
  return { ...state, retry };
}

/** Fetch one JSON file; `null` path = nothing to load. */
export function useJson<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<Omit<Loaded<T>, 'retry'> & { path: string | null }>({ loading: path != null, path });
  const [tries, setTries] = useState(0);
  const fetched = useRound();
  const retry = useCallback(() => setTries((n) => n + 1), []);
  useEffect(() => {
    if (path == null) {
      setState({ loading: false, path });
      return;
    }
    let live = true;
    // During a refresh the prices on screen stay, also when it fails.
    const kept = (s: typeof state) => s.path === path && s.data !== undefined;
    setState((s) => (kept(s) ? s : { loading: true, path }));
    load<T>(path).then(
      (data) => live && setState({ data, loading: false, path }),
      (e: Error) => live && setState((s) => (kept(s) ? s : { error: e.message, missing: e instanceof LoadError && e.missing, loading: false, path })),
    );
    return () => {
      live = false;
    };
  }, [path, tries, fetched]);
  // Until the effect catches up with a new path, report it as loading
  // (otherwise callers flash "no results" for one render).
  if (state.path !== path) return { loading: path != null, retry };
  return { ...state, retry };
}
