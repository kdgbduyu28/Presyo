import { useMemo } from 'react';

import { FUEL_SHORT } from '../lib/fuel';
import { activeVehicle, MAP_KEY, MapSaved, NOTHING_SAVED } from '../lib/garage';
import type { Spot } from '../lib/location';
import { km } from '../lib/places';
import { usePrefs } from '../lib/prefs';
import { shopPrice } from '../lib/shops';
import { useStored } from '../lib/stored';
import { useShops } from '../lib/useShops';
import { t } from '../i18n';
import { PriceRow } from './bits';

const NEAR = 5;

/** Today: the station with the lowest price for your fuel within 5 km; opens the map. */
export function TodayStation({ spot, onMap }: { spot: Spot; onMap: () => void }) {
  const { prefs } = usePrefs();
  const { fuel } = activeVehicle(prefs);
  const [saved] = useStored<MapSaved>(MAP_KEY, NOTHING_SAVED);
  const { byId, areas } = useShops('fuel', spot, NEAR);
  const best = useMemo(() => {
    let found: { name: string; price: number; mine: boolean; km: number } | null = null;
    for (const x of byId.values()) {
      const p = shopPrice(x, fuel, areas, saved.reports ?? {});
      const d = km(spot.lat, spot.lng, x.lat, x.lng);
      if (!p || p.old || d > NEAR || (found && (p.price > found.price || (p.price === found.price && d >= found.km)))) continue;
      found = { name: x.name || t('Fuel station'), price: p.price, mine: p.kind === 'mine', km: d };
    }
    return found;
  }, [byId, areas, fuel, saved.reports, spot]);
  if (!best) return null;
  return (
    <PriceRow title={`${t('Cheapest close by')}: ${best.name}`}
      subtitle={[t(FUEL_SHORT[fuel]), `${best.km.toFixed(1)} km`, best.mine ? t('saved by you') : t('estimate')].join(' · ')}
      price={best.price} unit="L" last={null} prev={null} onPress={onMap} />
  );
}
