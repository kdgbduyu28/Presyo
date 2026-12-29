import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { pickVariant } from '../lib/basket';
import { FuelFile, Market, SummaryFile, SummaryItem, useJson } from '../lib/data';
import { peso, periodLabel, soldInTrays, TRAY, value } from '../lib/format';
import { isStale, previousPrice } from '../lib/fuel';
import type { Spot } from '../lib/location';
import { placeName } from '../lib/names';
import { foodSource, fuelArea, Place, PlacesFile } from '../lib/places';
import { SEEN_KEY, useStored } from '../lib/stored';
import { sinceVisit, snapshot } from '../lib/visits';
import { usePrefs } from '../lib/prefs';
import { useWatch } from '../lib/watch';
import { itemName } from '../i18n/items';
import { t } from '../i18n';
import { C, tabLabel, themed } from '../theme';
import { Card, Columns, LoadFailed, Loading, Notice, PriceRow, SectionTitle } from './bits';
import { AdjustmentBanner, useLatestAdjustment, useLpg } from './FuelExtras';
import { Search } from './Search';
import { TodayGadgets } from './TodayGadgets';
import { TodayStation } from './TodayStation';

const GROUPS = ['rice', 'meat', 'seafood', 'vegetables', 'fruits', 'pantry'] as const;

/** The home tab: headline prices for where you are, in one screen. */
export function TodayView({ place, spot, places, markets, onOpenTab, onMap, wide }: {
  place: Place; spot: Spot; places: PlacesFile; markets: Market[]; onOpenTab: (tab: string) => void; onMap: () => void; wide?: boolean;
}) {
  const { prefs } = usePrefs();
  const source = foodSource(place, places.psa);
  const scope = source?.kind === 'da' ? 'ncr' : source?.code ?? null;
  const summary = useJson<SummaryFile>(scope ? `summary/${scope}.json` : null);
  const watch = useWatch();
  const adjustment = useLatestAdjustment();
  const fuel = useFuelHeadline(place, spot, places, prefs.fuel);
  const lpg = useLpg(place, spot, places);
  const items = useMemo(() => (summary.data?.items ?? []).map((it) => pickVariant(it, prefs.origin)),
    [summary.data, prefs.origin]);
  const sinceLast = useSinceLastVisit(scope, summary.data?.items, items);
  const newest = items.map((it) => it.period).sort().at(-1);
  const mine = items.filter((it) => watch.has(it.key));
  const where = source?.kind === 'da'
    ? t('Metro Manila average (DA, daily)')
    : source ? t('{area} average (PSA, monthly)', { area: source.level === 'city' ? placeName(place, places, { short: true }) : places.names[source.code] }) : '';

  const row = (it: SummaryItem) => {
    const delta = (sinceLast[it.key] ?? 0) * (soldInTrays(it.item, it.unit, prefs.eggs) ? TRAY : 1);
    return (
      <PriceRow
        key={it.key}
        title={itemName(it.item)}
        item={it.item}
        subtitle={[
          it.origin === 'imported' && !/imported/i.test(it.item) ? t('Imported') : null,
          it.period !== newest ? t('as of {date}', { date: periodLabel(it.period) }) : null,
          delta ? `${delta > 0 ? '▲' : '▼'} ${t('{amount} since your last visit', { amount: peso(Math.abs(delta)) })}` : null,
        ].filter(Boolean).join(' · ') || undefined}
        starred={watch.has(it.key)}
        price={it.last}
        unit={it.unit}
        last={value(it.last)}
        prev={value(it.prev ?? null)}
        spark={it.spark.map(value)}
        onPress={() => onOpenTab(it.cat)}
      />
    );
  };

  // Settings → LPG brand: that brand's price when DOE lists it here.
  const lpgBrand = lpg && prefs.lpgBrand ? lpg.summary.brands.find((b) => b.brand === prefs.lpgBrand) : undefined;

  const left = (
    <>
      <Search source={source} spot={spot} markets={markets} />
      <TodayGadgets food={items} onOpenTab={onOpenTab} />
      {adjustment ? <AdjustmentBanner week={adjustment} /> : null}

      {fuel || lpg ? (
        <>
          <SectionTitle>{t('Fuel & cooking gas')}</SectionTitle>
          <Card>
            {fuel?.rows.map((f) => (
              <PriceRow key={f.key} title={f.label} subtitle={[fuel.where, fuel.asOf].filter(Boolean).join(' · ')} price={f.price} unit="L"
                last={f.price} prev={f.prev} onPress={() => onOpenTab('fuel')} />
            ))}
            <TodayStation spot={spot} onMap={onMap} />
            {lpg ? (
              <PriceRow
                title={lpgBrand ? `LPG, 11 kg · ${lpgBrand.brand}` : t('LPG, 11 kg tank')}
                subtitle={`${placeName(lpg.area.place, places, { short: true })} · ${periodLabel(lpg.month.start.slice(0, 7))}`}
                price={lpgBrand ? lpgBrand.p : lpg.summary.main} unit="tank" last={null} prev={null}
                onPress={() => onOpenTab('fuel')} />
            ) : null}
          </Card>
        </>
      ) : null}

      {mine.length ? (
        <>
          <SectionTitle>{t('My items')}</SectionTitle>
          <Card>{mine.map(row)}</Card>
        </>
      ) : items.length ? (
        <Notice>{t('Tip: open any item and tap “☆ Add to my items” to pin it here.')}</Notice>
      ) : null}
    </>
  );

  const right = summary.loading ? <Loading /> : summary.error ? (
    <LoadFailed files={[summary]} missing={t('No food price data covers {place} yet.', { place: placeName(place, places) })} />
  ) : !items.length ? (
    <Notice tone="warn">{t('No food price data covers {place} yet.', { place: placeName(place, places) })}</Notice>
  ) : (
    <>
      {GROUPS.map((g) => {
        const list = items.filter((it) => it.cat === g && !watch.has(it.key));
        if (!list.length) return null;
        return (
          <View key={g}>
            <SectionTitle>{tabLabel(g)}</SectionTitle>
            <Card>{list.map(row)}</Card>
          </View>
        );
      })}
      <Text style={s.source}>
        {where} · {t('latest {date}. Tap an item for the full list.', { date: periodLabel(newest!) })}
      </Text>
    </>
  );

  return <Columns wide={wide} left={left} right={right} />;
}

const FUEL_LABEL: Record<string, string> = {
  fuel_ron91: 'Gasoline RON 91', fuel_ron95: 'Gasoline RON 95', fuel_ron97: 'Gasoline RON 97',
  fuel_ron100: 'Gasoline RON 100', fuel_diesel: 'Diesel', fuel_diesel_plus: 'Diesel Plus',
};

/** Your fuel (Settings) plus RON 91 / diesel: common price in the nearest DOE-monitored area. */
export function useFuelHeadline(place: Place, spot: Spot, places: PlacesFile, preferred: string) {
  const area = useMemo(() => fuelArea(places.rows, place, spot.lat, spot.lng), [places, place, spot]);
  const { data } = useJson<FuelFile>(area ? `fuel/${area.place.code}.json` : null);
  return useMemo(() => {
    if (!area || !data?.weeks.length) return null;
    const weeks = data.weeks;
    const latest = weeks[weeks.length - 1];
    const common = (key: string) => value(latest.rows.find((r) => r.key === key && !r.brand)?.p ?? null);
    const keys = [preferred, ...['fuel_ron91', 'fuel_diesel'].filter((k) => k !== preferred)].slice(0, 2);
    const rows = keys
      .map((key) => ({ key, label: t(FUEL_LABEL[key] ?? key), price: common(key), prev: previousPrice(weeks, key) }))
      .filter((r) => r.price != null);
    const where = `${placeName(area.place, places, { short: true })}${area.km > 0 ? ` (${area.km.toFixed(0)} km)` : ''}`;
    /** said next to the price when DOE hasn't reported this area lately */
    const asOf = isStale(latest.end) ? t('as of {date}', { date: periodLabel(latest.end) }) : null;
    return rows.length ? { rows, where, asOf } : null;
  }, [area, data, places, preferred]);
}

/** Price change per key since the previous visit (stored on the device). */
function useSinceLastVisit(scope: string | null, items: SummaryItem[] | undefined, shown: SummaryItem[]) {
  const [seen, setSeen, ready] = useStored<Record<string, number>>(SEEN_KEY, {});
  const [baseline, setBaseline] = useState<Record<string, number> | null>(null);
  const saved = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || !scope || !items?.length || saved.current === scope) return;
    saved.current = scope;
    setBaseline(seen);
    setSeen({ ...seen, ...snapshot(scope, items) });
  }, [ready, scope, items, seen, setSeen]);

  return useMemo(() => (baseline && scope ? sinceVisit(scope, shown, baseline) : {}), [baseline, scope, shown]);
}

const s = themed(() => ({
  source: { fontSize: 12, color: C.faint, marginHorizontal: 16, marginBottom: 24 },
}));
