import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FuelFile, useJson } from '../lib/data';
import { peso, pesoPrice, pesoRange, rangeLabel } from '../lib/format';
import { FuelSummary, isStale, previousPrice, summarizeFuel, weekBefore } from '../lib/fuel';
import type { Spot } from '../lib/location';
import { heading } from '../lib/a11y';
import { placeName } from '../lib/names';
import { fuelArea, Place, PlacesFile } from '../lib/places';
import { t } from '../i18n';
import { C, themed } from '../theme';
import { Chart } from './Chart';
import { Card, Columns, Delta, LoadFailed, Loading, MapButton, Notice, PriceRow, SectionTitle } from './bits';
import { AdjustmentBanner, LpgSection, TripCost, useLatestAdjustment } from './FuelExtras';
import { Sheet } from './Sheet';

const PRODUCTS: [key: string, label: string, hint: string][] = [
  ['fuel_ron91', 'Gasoline RON 91', 'Regular unleaded'],
  ['fuel_ron95', 'Gasoline RON 95', 'Premium'],
  ['fuel_diesel', 'Diesel', ''],
  ['fuel_ron97', 'Gasoline RON 97', 'Super premium'],
  ['fuel_ron100', 'Gasoline RON 100', ''],
  ['fuel_diesel_plus', 'Diesel Plus', 'Premium diesel'],
  ['fuel_kerosene', 'Kerosene', 'Gaas'],
];

export function FuelView({ place, spot, places, wide, onMap }: {
  place: Place; spot: Spot; places: PlacesFile; wide?: boolean; onMap: (layer: 'fuel' | 'lpg') => void;
}) {
  const area = useMemo(() => fuelArea(places.rows, place, spot.lat, spot.lng), [places, place, spot]);
  const file = useJson<FuelFile>(area ? `fuel/${area.place.code}.json` : null);
  const [open, setOpen] = useState<string | null>(null);
  const adjustment = useLatestAdjustment();

  if (!area) return <Notice tone="warn">{t('No DOE fuel monitoring near you yet.')}</Notice>;
  const { data, loading } = file;
  if (loading) return <Loading />;
  if (file.error) return <LoadFailed files={[file]} missing={t('No DOE fuel monitoring near you yet.')} />;
  if (!data?.weeks.length) return <Notice tone="warn">{t('No DOE fuel monitoring near you yet.')}</Notice>;

  const weeks = data.weeks;
  const latest = weeks[weeks.length - 1];
  const previous = weeks.length > 1 ? weeks[weeks.length - 2] : null;
  const summaries = PRODUCTS.flatMap(([key, label, hint]) => {
    const x: FuelSummary | null = summarizeFuel(latest.rows, key);
    return x ? [{ ...x, label, hint }] : [];
  });
  const prevMain = (key: string) => previousPrice(weeks, key);
  const stale = isStale(latest.end);
  const name = placeName(area.place, places);
  const sel = summaries.find((x) => x.key === open);

  const left = (
    <>
      {adjustment ? <AdjustmentBanner week={adjustment} /> : null}
      {area.km > 0 ? (
        <Notice>
          {t("DOE doesn't monitor pump prices in {place}. Showing {area}, the nearest monitored area ({km} km away).", {
            place: placeName(place, places, { short: true }), area: name, km: area.km.toFixed(area.km < 10 ? 1 : 0),
          })}
        </Notice>
      ) : null}
      {stale ? (
        <Notice tone="warn">
          {t("The latest DOE report for this area is for {dates}. Newer weeks weren't readable (scanned PDFs), so these may be out of date.", { dates: rangeLabel(latest.start, latest.end) })}
        </Notice>
      ) : null}
      <SectionTitle>{t('Week of {dates}', { dates: rangeLabel(latest.start, latest.end) })}</SectionTitle>
      <Card>
        {summaries.map((x) => (
          <PriceRow
            key={x.key}
            title={t(x.label)}
            subtitle={[x.hint && t(x.hint), x.lo != null && x.hi != null && x.lo !== x.hi ? t('{range} across stations', { range: pesoRange(x.lo, x.hi) }) : null]
              .filter(Boolean).join(' · ') || undefined}
            price={x.main}
            unit="L"
            last={x.main}
            prev={prevMain(x.key)}
            spark={weeks.map((w) => summarizeFuel(w.rows, x.key)?.main ?? null)}
            onPress={() => setOpen(x.key)}
          />
        ))}
      </Card>
      <MapButton onPress={() => onMap('fuel')} />
      <Text style={s.source}>
        {name} · {t('DOE weekly retail pump price monitoring. Prices change every Tuesday.')}
      </Text>
    </>
  );

  return (
    <>
      <Columns wide={wide} left={left} right={<LpgSection place={place} spot={spot} places={places} onMap={() => onMap('lpg')} />} />

      <Sheet open={sel != null} onClose={() => setOpen(null)} title={sel ? t(sel.label) : undefined}>
        {sel ? (
          <View>
            <View style={s.big}>
              <Text style={s.bigPrice}>{sel.main != null ? peso(sel.main) : '—'}<Text style={s.bigUnit}>/L</Text></Text>
              <Delta last={sel.main} prev={prevMain(sel.key)} />
            </View>
            <Text style={s.caption}>
              {sel.common ? t('Common price in {area}', { area: name }) : t('Middle of the brand prices in {area}', { area: name })}
              {previous && prevMain(sel.key) != null
                ? ` · ${weekBefore(weeks) ? t('vs previous week') : t('vs week of {dates}', { dates: rangeLabel(previous.start, previous.end) })}` : ''}
            </Text>
            <View style={{ marginTop: 16 }}>
              <Chart periods={weeks.map((w) => w.start)} values={weeks.map((w) => summarizeFuel(w.rows, sel.key)?.main ?? null)} />
            </View>
            <Text style={[s.h3, { marginTop: 20 }]} {...heading(3)}>{t('By brand · lowest to highest')}</Text>
            {sel.brands.map((b) => (
              <View key={b.brand} style={s.brandRow}>
                <Text style={s.brand}>{b.brand}</Text>
                <Text style={s.brandPrice}>{pesoPrice(b.p)}</Text>
              </View>
            ))}
            <Text style={[s.caption, { marginTop: 8 }]}>
              {t('Ranges are the lowest and highest pump price DOE saw at that brand’s stations in the area.')}
            </Text>
            {sel.main != null && sel.key !== 'fuel_kerosene' ? <TripCost pricePerLiter={sel.main} /> : null}
          </View>
        ) : null}
      </Sheet>
    </>
  );
}

const s = themed(() => ({
  source: { fontSize: 12, color: C.faint, marginHorizontal: 16, marginBottom: 24 },
  big: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  bigPrice: { fontSize: 30, fontWeight: '800', color: C.text, fontVariant: ['tabular-nums'] },
  bigUnit: { fontSize: 15, fontWeight: '400', color: C.muted },
  caption: { color: C.muted, fontSize: 13, marginTop: 2 },
  h3: { fontSize: 15, fontWeight: '700', color: C.text, marginBottom: 6 },
  brandRow: {
    flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  brand: { fontSize: 14, color: C.text },
  brandPrice: { fontSize: 14, fontWeight: '600', color: C.text, fontVariant: ['tabular-nums'] },
}));
