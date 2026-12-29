import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BASKET_ITEMS, type OriginPref, pickVariant } from '../lib/basket';
import { LatestFile, SeriesFile, SeriesItem, SummaryFile, useJson } from '../lib/data';
import { change, lastTwo, peso, pesoPrice, periodLabel, Price, soldInTrays, TRAY, UNIT_LABEL, value } from '../lib/format';
import { activeMarkets, foodSource, km, Market, nearestMarkets, Place, PlacesFile } from '../lib/places';
import type { Spot } from '../lib/location';
import { placeName, shortName } from '../lib/names';
import { heading, pressedButton } from '../lib/a11y';
import { usePrefs } from '../lib/prefs';
import { useWatch } from '../lib/watch';
import { t } from '../i18n';
import { itemName } from '../i18n/items';
import { C, themed } from '../theme';
import { AlertControl } from './AlertControl';
import { Chart } from './Chart';
import { Card, Chips, Delta, LoadFailed, Loading, MapButton, Notice, PriceRow, SectionTitle, ShareButton, StarButton } from './bits';
import { MarketMap } from './MarketMap';
import { ShareImageButton } from './ShareImage';
import { Sheet } from './Sheet';

const RECENT = 30; // periods shown in row sparklines

/** Item to open once the list has loaded (from a notification). */
type OpenItem = {
  openItem?: string | null; onOpened?: () => void;
  /** shows an item at every market on the Map tab */
  onMap?: (item: string) => void;
};

export function FoodView({ cat, place, spot, places, markets, ...opening }: {
  cat: string; place: Place; spot: Spot; places: PlacesFile; markets: Market[];
} & OpenItem) {
  const source = foodSource(place, places.psa);
  if (!source) {
    return <Notice tone="warn">{t('No food price data covers {place} yet.', { place: placeName(place, places) })}</Notice>;
  }
  if (source.kind === 'da') return <DaView cat={cat} spot={spot} markets={markets} places={places} {...opening} />;
  return <PsaView cat={cat} code={source.code} level={source.level} places={places} place={place} {...opening} />;
}

// ---------------------------------------------------------------- Metro Manila

function DaView({ cat, spot, markets, places, ...opening }: { cat: string; spot: Spot; markets: Market[]; places: PlacesFile } & OpenItem) {
  const { prefs } = usePrefs();
  // Favourite markets (Settings) first, then the nearest others.
  const near = useMemo(() => {
    const active = activeMarkets(markets);
    const favs = nearestMarkets(active.filter((m) => prefs.favMarkets.includes(m.id)), spot.lat, spot.lng, 99);
    const others = nearestMarkets(active.filter((m) => !prefs.favMarkets.includes(m.id)), spot.lat, spot.lng, 3);
    return [...favs, ...others].slice(0, Math.max(3, favs.length));
  }, [markets, spot, prefs.favMarkets]);
  // Alerts watch the Metro Manila average, so a notification opens on that.
  const [scope, setScope] = useState<string>(opening.openItem ? 'ncr' : near[0]?.market.id ?? 'ncr');
  const path = scope === 'ncr' ? `da/index-${cat}.json` : `da/m/${scope}.json`;
  const file = useJson<SeriesFile>(path);
  const { data, loading } = file;
  const market = markets.find((m) => m.id === scope);

  const options = [
    ...near.map(({ market: m, km: d }) => ({
      id: m.id,
      label: m.name.split('/')[0],
      hint: `${prefs.favMarkets.includes(m.id) ? '★ ' : ''}${m.approx ? t('in {city}', { city: cityOf(m, places) }) : t('{km} km away', { km: d < 10 ? d.toFixed(1) : Math.round(d) })}`,
    })),
    { id: 'ncr', label: t('Metro Manila average'), hint: t('all items · {n} markets', { n: 34 }) },
  ];

  return (
    <View>
      <Chips label={t('Market')} options={options} value={scope} onChange={setScope} />
      {loading ? <Loading /> : file.error ? <LoadFailed files={[file]} /> : data ? (
        <ItemList
          file={data}
          cat={cat}
          area="ncr"
          sourceLine={scope === 'ncr'
            ? t('Prevailing price across NCR wet markets · DA Bantay Presyo')
            : `${market?.name.split('/')[0]} · ${t('DA Bantay Presyo daily monitoring')}`}
          cadence="day"
          emptyHint={scope === 'ncr' ? undefined : t('DA tracks fewer items per market. Try “Metro Manila average” for the full list.')}
          compare={scope === 'ncr' ? undefined : { spot, markets }}
          {...opening}
        />
      ) : null}
    </View>
  );
}

function cityOf(m: Market, places: PlacesFile): string {
  const row = places.rows.find((r) => r[0] === m.area);
  return row ? shortName(row[1]) : 'Metro Manila';
}

// ---------------------------------------------------------------- elsewhere

function PsaView({ cat, code, level, places, place, ...opening }: {
  cat: string; code: string; level: 'city' | 'province' | 'region'; places: PlacesFile; place: Place;
} & OpenItem) {
  const file = useJson<SeriesFile>(`psa/${code}.json`);
  const { data, loading } = file;
  const area = level === 'city' ? placeName(place, places, { short: true }) : places.names[code] ?? code;
  const what = level === 'city' ? t('city') : level === 'province' ? t('province') : t('region');
  if (loading) return <Loading />;
  if (!data) return <LoadFailed files={[file]} />;
  return (
    <View>
      <Notice>
        {t("Average retail prices for {area} {what} from the Philippine Statistics Authority. They're published monthly, about a month late. Prices at your own palengke may differ.", { area, what })}
      </Notice>
      <ItemList file={data} cat={cat} area={code} sourceLine={`${t('{area} {what} average', { area, what })} · PSA`} cadence="month" {...opening} />
    </View>
  );
}

// ---------------------------------------------------------------- list + detail

/** The variant of `key` that Today and the alerts use (local, imported or cheapest). */
function preferred(items: SeriesItem[], key: string, origin: OriginPref): SeriesItem | null {
  type Row = { origin?: string; last: Price; it: SeriesItem; variants?: Omit<Row, 'variants'>[] };
  const rows: Row[] = [];
  for (const it of items) {
    if (it.key !== key || rows.some((r) => r.origin === it.origin)) continue;
    rows.push({ origin: it.origin, last: it.s[lastTwo(it.s).lastIdx] ?? null, it });
  }
  return rows.length ? pickVariant<Row>({ ...rows[0], variants: rows.slice(1) }, origin).it : null;
}

function ItemList({ file, cat, area, sourceLine, cadence, emptyHint, compare, openItem, onOpened, onMap }: {
  file: SeriesFile;
  cat: string;
  /** whose averages Today and the alerts use here: 'ncr' or a PSA area code */
  area: string;
  sourceLine: string;
  cadence: 'day' | 'month';
  emptyHint?: string;
  compare?: { spot: Spot; markets: Market[] };
} & OpenItem) {
  const [open, setOpen] = useState<SeriesItem | null>(null);
  const [gone, setGone] = useState(false);
  const watch = useWatch();
  const { prefs } = usePrefs();
  const items = useMemo(() => {
    // Settings → Local or imported: your choice lists first within an item.
    const rank = (o?: string) => (prefs.origin === 'any' || !o ? 1 : o === prefs.origin ? 0 : 2);
    const recent = Math.max(0, file.periods.length - (cadence === 'day' ? 14 : 3));
    return file.items
      .filter((it) => it.cat === cat && it.s.slice(recent).some((v) => v != null))
      .sort((a, b) => Number(!a.key) - Number(!b.key) || a.item.localeCompare(b.item)
        || rank(a.origin) - rank(b.origin));
  }, [file, cat, cadence, prefs.origin]);

  useEffect(() => {
    if (!openItem) return;
    const it = preferred(items, openItem, prefs.origin);
    setOpen(it);
    setGone(!it);
    onOpened?.();
  }, [openItem, onOpened, items, prefs.origin]);

  const latestIdx = Math.max(-1, ...items.map((it) => lastTwo(it.s).lastIdx));
  const asOf = latestIdx >= 0 ? file.periods[latestIdx] : null;

  // A notification or shared link can name an item that is no longer reported.
  const goneNote = gone ? <Notice tone="warn">{t('That item has no recent price in this area.')}</Notice> : null;
  if (!items.length) {
    return <>{goneNote}<Notice>{emptyHint ?? t('No prices reported for this category recently.')}</Notice></>;
  }
  return (
    <View>
      {goneNote}
      <SectionTitle>{asOf ? (cadence === 'day' ? t('As of {date}', { date: periodLabel(asOf) }) : t('For {date}', { date: periodLabel(asOf) })) : ''}</SectionTitle>
      <Card>
        {items.map((it) => {
          const { last, prev, lastIdx } = lastTwo(it.s);
          return (
            <PriceRow
              key={`${it.item}|${it.spec}|${it.origin}`}
              title={itemName(it.item)}
              item={it.item}
              subtitle={[it.spec, lastIdx !== latestIdx && lastIdx >= 0 ? t('as of {date}', { date: periodLabel(file.periods[lastIdx]) }) : null]
                .filter(Boolean).join(' · ') || undefined}
              badge={it.origin === 'imported' ? t('Imported') : it.origin === 'local' ? t('Local') : undefined}
              starred={watch.has(it.key)}
              price={it.s[lastIdx] ?? null}
              unit={it.unit}
              last={last}
              prev={prev}
              spark={it.s.slice(-RECENT).map(value)}
              onPress={() => setOpen(it)}
            />
          );
        })}
      </Card>
      <Text style={s.source}>{sourceLine}</Text>
      <Sheet open={open != null} onClose={() => setOpen(null)} title={open ? titleOf(open) : ''}>
        {open ? <ItemDetail item={open} periods={file.periods} area={area} cadence={cadence} compare={compare} where={sourceLine} onMap={onMap} /> : null}
      </Sheet>
    </View>
  );
}

export function titleOf(it: { item: string; origin?: string }) {
  const origin = it.origin === 'imported' ? ` (${t('imported')})` : it.origin === 'local' ? ` (${t('local')})` : '';
  return `${itemName(it.item)}${origin}`;
}

const RANGES = [
  { id: '1M', label: '1M', days: 31 },
  { id: '3M', label: '3M', days: 92 },
  { id: 'all', label: 'All', days: 0 },
] as const;

export function ItemDetail({ item, periods, area, cadence, compare, where, onMap }: {
  item: SeriesItem; periods: string[]; area: string; cadence: 'day' | 'month'; compare?: { spot: Spot; markets: Market[] };
  /** source line for the share image */
  where?: string;
  onMap?: (item: string) => void;
}) {
  const { last, prev, lastIdx } = lastTwo(item.s);
  const [range, setRange] = useState<(typeof RANGES)[number]['id']>(cadence === 'day' ? '3M' : 'all');
  const from = useMemo(() => {
    const r = RANGES.find((x) => x.id === range)!;
    if (!r.days || lastIdx < 0) return 0;
    const cutoff = new Date(new Date(`${periods[lastIdx]}T00:00:00Z`).getTime() - r.days * 86_400_000)
      .toISOString().slice(0, 10);
    const i = periods.findIndex((p) => p >= cutoff);
    return i < 0 ? 0 : i;
  }, [range, periods, lastIdx]);
  const values = item.s.map(value);
  const egg = soldInTrays(item.item, item.unit, 'tray') && last != null;
  // Today and the alerts only cover the area's headline items, at the area's average.
  const { prefs } = usePrefs();
  const watch = useWatch();
  const summary = useJson<SummaryFile>(item.key ? `summary/${area}.json` : null);
  const top = summary.data?.items.find((it) => it.key === item.key);
  const watched = top ? pickVariant(top, prefs.origin) : null;
  const watchedPrice = watched ? value(watched.last) : null;

  const shareText = `${titleOf(item)}: ${pesoPrice(item.s[lastIdx] ?? null)}${UNIT_LABEL[item.unit] ?? ''}`
    + (lastIdx >= 0 ? ` (${periodLabel(periods[lastIdx])})` : '') + ' — via Presyo';
  return (
    <View>
      <View style={s.detailHead}>
        <View style={{ flex: 1 }}>
          {item.spec ? <Text style={s.spec}>{item.spec}</Text> : null}
          <View style={s.big}>
            <Text style={s.bigPrice}>{pesoPrice(item.s[lastIdx] ?? null)}<Text style={s.bigUnit}>{UNIT_LABEL[item.unit]}</Text></Text>
            <Delta last={last} prev={prev} />
          </View>
          {egg ? <Text style={s.tray}>≈ {t('{amount} per tray of 30', { amount: peso((last as number) * TRAY) })}</Text> : null}
          <Text style={s.caption}>
            {lastIdx >= 0 ? `${periodLabel(periods[lastIdx])} · ${cadence === 'day' ? t('change vs previous report') : t('change vs previous month')}` : ''}
          </Text>
        </View>
        {top || watch.has(item.key) ? <StarButton itemKey={item.key} /> : null}
      </View>
      {cadence === 'day' ? (
        <View style={s.ranges} role="group" aria-label={t('Chart period')}>
          {RANGES.map((r) => (
            <Pressable key={r.id} onPress={() => setRange(r.id)} style={[s.range, range === r.id && s.rangeOn]}
              {...pressedButton(range === r.id)} accessibilityLabel={r.days ? `${r.label}, ${t('last {n} days', { n: r.days })}` : undefined}>
              <Text style={[s.rangeText, range === r.id && s.rangeTextOn]}>{t(r.label)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={{ marginTop: 12 }}>
        <Chart periods={periods.slice(from)} values={values.slice(from)} />
      </View>
      {item.key && (watched || prefs.alerts[item.key] != null) ? (
        <View style={{ marginTop: 16 }}>
          <AlertControl id={item.key} current={watchedPrice} unit={UNIT_LABEL[watched?.unit ?? item.unit]}
            follows={watched && watchedPrice !== last ? titleOf(watched) : undefined} />
        </View>
      ) : null}
      {compare && item.key ? <NearbyMarkets item={item} {...compare} /> : null}
      {onMap && area === 'ncr' && BASKET_ITEMS.some((b) => b.key === item.key) ? (
        <MapButton onPress={() => onMap(item.key!)} style={{ marginHorizontal: 0, marginTop: 14, marginBottom: 0 }} />
      ) : null}
      <View style={s.shares}>
        <ShareImageButton text={shareText} card={{
          title: titleOf(item), price: pesoPrice(item.s[lastIdx] ?? null), unit: UNIT_LABEL[item.unit] ?? '',
          change: change(last, prev), changeLabel: cadence === 'day' ? t('vs previous report') : t('vs previous month'), noChange: t('no change'),
          where: where ?? '', date: lastIdx >= 0 ? periodLabel(periods[lastIdx]) : '', values: values.slice(from),
        }} />
        <ShareButton text={shareText} />
      </View>
    </View>
  );
}

/** Same item at the other DA markets on the latest report, cheapest first. */
function NearbyMarkets({ item, spot, markets }: { item: SeriesItem; spot: Spot; markets: Market[] }) {
  const { data } = useJson<LatestFile>('da/latest.json');
  if (!data) return null;
  const match = data.items.find((x) => x.item === item.item && x.origin === item.origin && x.unit === item.unit);
  if (!match) return null;
  const byId = new Map(markets.map((m) => [m.id, m]));
  const rows = Object.entries(match.m)
    .map(([id, p]) => ({ m: byId.get(id), p: p as Price }))
    .filter((r): r is { m: Market; p: Price } => r.m != null && value(r.p) != null)
    .map((r) => ({ ...r, d: km(spot.lat, spot.lng, r.m.lat, r.m.lng) }))
    .filter((r) => r.d <= 8)
    .sort((a, b) => (value(a.p) as number) - (value(b.p) as number));
  if (rows.length < 2) return null;
  return (
    <View style={{ marginTop: 20 }}>
      <Text style={s.h3} {...heading(3)}>{t('Within {km} km', { km: 8 })} · {periodLabel(data.date)}</Text>
      <MarketMap you={spot} height={240} style={{ marginHorizontal: 0, marginTop: 4 }} pins={rows.map((r, i) => ({
        id: r.m.id, lat: r.m.lat, lng: r.m.lng, label: pesoPrice(value(r.p)), best: i === 0,
      }))} />
      {rows.map((r, i) => (
        <View key={r.m.id} style={s.cmpRow}>
          <Text style={[s.cmpName, i === 0 && { color: C.down, fontWeight: '700' }]} numberOfLines={1}>
            {r.m.name.split('/')[0]}
          </Text>
          <Text style={s.cmpKm}>{r.m.approx ? t('approx.') : `${r.d.toFixed(1)} km`}</Text>
          <Text style={[s.cmpPrice, i === 0 && { color: C.down }]}>{pesoPrice(r.p)}</Text>
        </View>
      ))}
    </View>
  );
}

const s = themed(() => ({
  source: { fontSize: 12, color: C.faint, marginHorizontal: 16, marginBottom: 24 },
  spec: { color: C.muted, fontSize: 14, marginBottom: 8 },
  detailHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  tray: { color: C.text, fontSize: 14, marginTop: 2 },
  ranges: { flexDirection: 'row', gap: 6, marginTop: 14 },
  range: { paddingHorizontal: 14, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: C.line },
  rangeOn: { backgroundColor: C.text, borderColor: C.text },
  rangeText: { fontSize: 13, fontWeight: '600', color: C.muted },
  rangeTextOn: { color: C.onPrimary },
  big: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  bigPrice: { fontSize: 30, fontWeight: '800', color: C.text, fontVariant: ['tabular-nums'] },
  bigUnit: { fontSize: 15, fontWeight: '400', color: C.muted },
  caption: { color: C.muted, fontSize: 13, marginTop: 2 },
  h3: { fontSize: 15, fontWeight: '700', color: C.text, marginBottom: 6 },
  shares: { flexDirection: 'row', gap: 24, flexWrap: 'wrap' },
  cmpRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  cmpName: { flex: 1, color: C.text, fontSize: 14 },
  cmpKm: { color: C.faint, fontSize: 12, width: 56, textAlign: 'right' },
  cmpPrice: { color: C.text, fontSize: 14, fontWeight: '600', width: 120, textAlign: 'right', fontVariant: ['tabular-nums'] },
}));
