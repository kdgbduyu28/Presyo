import { useMemo } from 'react';

import { useFiles, useJson } from './data';
import type { Pt } from './map';
import { cellsNear, mergeFiles, type ShopFile, type ShopIndex, toShop } from './shops';

/** The fuel stations or LPG shops within `km` of a point, with the prices of the areas they are in. */
export function useShops(kind: 'fuel' | 'lpg' | null, at: Pt, km: number) {
  const index = useJson<ShopIndex>(kind === 'fuel' ? 'map/index.json' : null);
  const paths = useMemo(() => {
    if (kind === 'lpg') return ['map/lpg.json'];
    if (kind !== 'fuel' || !index.data) return [];
    return cellsNear(index.data, at.lat, at.lng, km).map((c) => `map/fuel/${c}.json`);
  }, [kind, index.data, at, km]);
  const files = useFiles<ShopFile>(paths);
  const shops = useMemo(() => {
    const f = mergeFiles(files.data ?? []);
    return { areas: f.areas, byId: new Map(f.shops.map((r) => [r[0], toShop(r)])) };
  }, [files.data]);
  return { ...shops, sources: kind === 'fuel' ? [index, files] : [files] };
}
