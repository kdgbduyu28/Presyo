import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { BASKET_ITEMS, BasketLine, basketTotals, priceAt } from '../lib/basket';
import { FuelFile, LatestFile, Market, useFiles, useJson } from '../lib/data';
import { peso, periodLabel, UNIT_LABEL } from '../lib/format';
import { FUEL_SHORT, summarizeFuel } from '../lib/fuel';
import { activeVehicle, MAP_KEY, MapSaved, NOTHING_SAVED, toggleFav, usualFill } from '../lib/garage';
import { heading, pressedButton } from '../lib/a11y';
import { locate, Spot } from '../lib/location';
import type { Pt } from '../lib/map';
import { placeName, shortName } from '../lib/names';
import { compare, Compared, Drive, MapPlace, realCost, SortBy, sortPlaces } from '../lib/nearby';
import { activeMarkets, fuelArea, km as distance, Place, PlacesFile } from '../lib/places';
import { usePrefs } from '../lib/prefs';
import { cellsNear, mergeFiles, shopPrice, ShopFile, ShopIndex, toShop } from '../lib/shops';
import { BASKET_KEY, useStored } from '../lib/stored';
import { t } from '../i18n';
import { itemName } from '../i18n/items';
import { C, R, themed } from '../theme';
import { STARTER } from './BasketView';
import { Chips, LoadFailed, Notice } from './bits';
import { LPG, MarketDetail, ShopDetail } from './PlaceDetail';
import { Sheet } from './Sheet';
import { MapPin, SlippyMap, SlippyMapRef, toneMark } from './SlippyMap';
import { Garage, vehicleLabel } from './Vehicles';

export type Layer = 'fuel' | 'food' | 'basket' | 'lpg';
export type MapStart = { layer: Layer; item?: string };

const RADII = [3, 5, 10, 20];
const PEEK = 106;
const FIRST = 40;

// Kept while you visit another tab.
let last: { layer: Layer; item: string; km: Record<Layer, number>; sort: SortBy } = {
  layer: 'fuel', item: 'rice_well_milled', km: { fuel: 5, food: 10, basket: 10, lpg: 10 }, sort: 'price',
};

type Menu = 'brand' | 'fuel' | 'km' | 'item' | 'vehicle';

/** Prices on a map: fuel stations, DA markets (one item or your whole list) and LPG shops. */
export function MapView({ place, spot, places, markets, wide, start, onSpot }: {
  place: Place; spot: Spot; places: PlacesFile; markets: Market[]; wide?: boolean;
  start?: MapStart | null; onSpot: (s: Spot) => void;
}) {
  const { prefs } = usePrefs();
  const vehicle = activeVehicle(prefs);
  const [layer, setLayerState] = useState<Layer>(start?.layer ?? last.layer);
  const [item, setItem] = useState(BASKET_ITEMS.some((b) => b.key === start?.item) ? start!.item! : last.item);
  const [radii, setRadii] = useState(last.km);
  const [sortState, setSort] = useState<SortBy>(last.sort);
  const [fuel, setFuel] = useState(vehicle.fuel);
  const [brand, setBrand] = useState('');
  const [centre, setCentre] = useState<Pt>(spot);
  const [restAt, setRestAt] = useState<Pt>(spot);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const [stored, setStored] = useStored<MapSaved>(MAP_KEY, NOTHING_SAVED);
  const saved = useMemo(() => ({ ...NOTHING_SAVED, ...stored }), [stored]);
  const [lines] = useStored<BasketLine[]>(BASKET_KEY, STARTER);
  const map = useRef<SlippyMapRef>(null);
  const radius = radii[layer];
  const isShop = layer === 'fuel' || layer === 'lpg';
  const sort = layer === 'food' && sortState === 'real' ? 'price' : sortState;
  useEffect(() => {
    last = { layer, item, km: radii, sort: sortState };
  }, [layer, item, radii, sortState]);

  const setLayer = (l: Layer) => {
    setLayerState(l);
    setBrand('');
    if (radii[l] !== radius) map.current?.show(centre, radii[l]);
  };

  // A new location (header, GPS) moves the map there.
  const lastSpot = useRef(spot);
  useEffect(() => {
    if (lastSpot.current === spot) return;
    lastSpot.current = spot;
    setCentre(spot);
    map.current?.show(spot, radii[layer]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot]);
  // Another vehicle: show the fuel it takes.
  useEffect(() => setFuel(vehicle.fuel), [vehicle.id, vehicle.fuel]);

  // ---- data
  const index = useJson<ShopIndex>(layer === 'fuel' ? 'map/index.json' : null);
  const paths = useMemo(() => {
    if (layer === 'lpg') return ['map/lpg.json'];
    if (layer !== 'fuel' || !index.data) return [];
    return cellsNear(index.data, centre.lat, centre.lng, radius).map((c) => `map/fuel/${c}.json`);
  }, [layer, index.data, centre, radius]);
  const files = useFiles<ShopFile>(paths);
  const shops = useMemo(() => {
    const f = mergeFiles(files.data ?? []);
    return { areas: f.areas, byId: new Map(f.shops.map((r) => [r[0], toShop(r)])) };
  }, [files.data]);
  const latest = useJson<LatestFile>(isShop ? null : 'da/latest.json');
  const sources = layer === 'fuel' ? [index, files] : layer === 'lpg' ? [files] : [latest];
  const loading = sources.some((f) => f.loading);
  const failed = sources.filter((f) => f.error);

  const cities = useMemo(() => new Map(places.rows.map((r) => [r[0], shortName(r[1])])), [places]);
  const product = layer === 'lpg' ? LPG : fuel;
  const all = useMemo((): MapPlace[] => {
    if (isShop) {
      return [...shops.byId.values()].map((x) => {
        const p = shopPrice(x, product, shops.areas, saved.reports);
        return {
          id: x.id, lat: x.lat, lng: x.lng, brand: x.name, name: x.name || (layer === 'fuel' ? t('Fuel station') : t('LPG shop')),
          where: [x.street, cities.get(x.city)].filter(Boolean).join(', '), price: p?.price ?? null, kind: p?.kind ?? 'estimate',
          old: p?.old, fav: saved.fav.includes(x.id),
        };
      });
    }
    if (!latest.data) return [];
    const at = (m: Market) => ({
      id: m.id, lat: m.lat, lng: m.lng, name: m.name.split('/')[0], where: cities.get(m.area ?? '') ?? 'Metro Manila',
      kind: 'real' as const, fav: prefs.favMarkets.includes(m.id), approx: m.approx,
    });
    const active = activeMarkets(markets);
    if (layer === 'food') {
      return active.map((m) => ({ ...at(m), price: priceAt(latest.data!.items, item, m.id, prefs.origin) })).filter((p) => p.price != null);
    }
    return basketTotals(lines, latest.data.items, active, spot.lat, spot.lng, { maxKm: Infinity, origin: prefs.origin })
      .map((r) => ({ ...at(r.market), price: r.total, missing: r.missing.length }));
  }, [isShop, layer, shops, product, saved, cities, latest.data, markets, item, lines, spot, prefs.favMarkets, prefs.origin]);

  // ---- comparison
  const { list, average } = useMemo(() => compare(all, centre, radius, spot), [all, centre, radius, spot]);
  const pump = useLocalFuelPrice(place, spot, places, vehicle.fuel);
  const pumpPrice = pump ?? (layer === 'fuel' ? average : null);
  const liters = usualFill(vehicle, saved.fills);
  const amount = layer === 'fuel' ? liters : 1;
  const drive: Drive | null = useMemo(() => (pumpPrice ? { kmpl: vehicle.kmpl, fuelPrice: pumpPrice } : null), [pumpPrice, vehicle.kmpl]);
  const shown = useMemo(() => {
    const picked = brand ? list.filter((p) => p.brand === brand) : list;
    return sortPlaces(drive && layer !== 'food'
      ? picked.map((p) => (p.price == null ? p : { ...p, real: realCost(p.price, amount, p.km, drive) })) : picked, sort);
  }, [list, brand, drive, layer, amount, sort]);
  const cheapest = useMemo(() => {
    const first = sortPlaces(shown, 'price')[0];
    return first && first.price != null && !first.missing ? first : null;
  }, [shown]);

  const digits = layer === 'basket' || layer === 'lpg' ? 0 : 2;
  const pins = useMemo((): MapPin[] => {
    // the cheapest, your favourites and the prices you saved get their label first
    const rank = (p: Compared) => (p.id === cheapest?.id ? 0 : p.fav ? 1 : p.kind === 'mine' ? 2 : 3);
    return sortPlaces(shown, 'price')
      .sort((a, b) => rank(a) - rank(b))
      .map((p) => ({
        id: p.id, lat: p.lat, lng: p.lng, name: p.name, tone: p.tone, kind: p.kind, fav: p.fav,
        price: p.price == null ? undefined : `${short(p.price, digits)}${p.missing ? '*' : ''}`,
      }));
  }, [shown, cheapest, digits]);

  const brands = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of list) if (p.brand) n.set(p.brand, (n.get(p.brand) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [list]);

  // ---- actions
  const open = useCallback((id: string) => {
    setMenu(null);
    setOpenId(id);
  }, []);
  const close = useCallback(() => {
    setMenu(null);
    setOpenId(null);
  }, []);
  const search = () => setCentre(restAt);
  const moved = distance(centre.lat, centre.lng, restAt.lat, restAt.lng) > Math.max(0.5, radius * 0.35);
  const findMe = async () => {
    setLocating(true);
    setLocateError(null);
    try {
      onSpot(await locate({ precise: true }));
    } catch (e) {
      setLocateError(e instanceof Error ? e.message : String(e));
      map.current?.show(spot, radius);
      setCentre(spot);
    } finally {
      setLocating(false);
    }
  };

  // ---- pieces
  const unit = layer === 'fuel' ? '/L' : layer === 'food' ? UNIT_LABEL[BASKET_ITEMS.find((b) => b.key === item)!.unit] ?? '' : '';
  const thing = layer === 'fuel' ? t(FUEL_SHORT[fuel]) : layer === 'food' ? labelOf(item) : layer === 'basket' ? t('your Basket list') : t('LPG, 11 kg tank');
  const filters = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filters} contentContainerStyle={s.filterRow} keyboardShouldPersistTaps="handled">
      {layer === 'fuel' ? <Filter label={t('Fuel')} value={t(FUEL_SHORT[fuel])} onPress={() => setMenu('fuel')} /> : null}
      {layer === 'food' ? <Filter label={t('Item')} value={labelOf(item)} onPress={() => setMenu('item')} /> : null}
      {isShop ? <Filter label={t('Brand')} value={brand || t('All brands')} on={!!brand} onPress={() => setMenu('brand')} /> : null}
      <Filter label={t('Distance')} value={`${radius} km`} onPress={() => setMenu('km')} />
      {layer !== 'food' ? <Filter label={t('Vehicle')} value={vehicleLabel(vehicle)} onPress={() => setMenu('vehicle')} /> : null}
    </ScrollView>
  );

  const [limit, setLimit] = useState(FIRST);
  useEffect(() => setLimit(FIRST), [layer, centre, radius, brand]);

  const sorts: [SortBy, string][] = [['price', t('Price')], ['distance', t('Distance')], ...(drive && layer !== 'food' ? [['real', t('With the drive')] as [SortBy, string]] : [])];
  const none = !loading && !failed.length && !shown.length;
  const results = (
    <View style={{ paddingBottom: 16 }}>
      <View style={s.sorts} role="group" aria-label={t('Sort by')}>
        {sorts.map(([id, label]) => (
          <Pressable key={id} onPress={() => setSort(id)} style={[s.sort, sort === id && s.sortOn]} {...pressedButton(sort === id)}>
            <Text style={[s.sortText, sort === id && s.sortTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {sort === 'real' && drive ? (
        <Text style={s.note}>
          {layer === 'fuel'
            ? t('{liters} L plus the drive there and back, at {kmpl} km/L.', { liters, kmpl: vehicle.kmpl })
            : t('The price plus the drive there and back, at {kmpl} km/L.', { kmpl: vehicle.kmpl })}
        </Text>
      ) : null}
      {average != null && list.length > 1 ? (
        <Text style={s.note}>{t('Average nearby: {price}', { price: `${peso(average)}${unit}` })}{latest.data && !isShop ? ` · ${periodLabel(latest.data.date)}` : ''}</Text>
      ) : null}
      {shown.slice(0, limit).map((p) => (
        <Row key={p.id} p={p} unit={unit} digits={digits} real={sort === 'real'} onPress={() => open(p.id)} />
      ))}
      {shown.length > limit ? (
        <Pressable onPress={() => setLimit((n) => n + FIRST)} style={s.more} accessibilityRole="button">
          <Text style={s.moreText}>{t('Show more ({n})', { n: shown.length - limit })}</Text>
        </Pressable>
      ) : null}
      {shown.some((p) => p.kind === 'estimate') ? (
        <Text style={s.fine}>
          {layer === 'fuel'
            ? t('~ is an estimate: DOE reports a price range per brand and city, not per station. Open a station to save its real price.')
            : t('~ is an estimate: DOE reports LPG prices per brand and city, not per shop. Open a shop to save its real price.')}
        </Text>
      ) : null}
      {layer === 'basket' && shown.some((p) => p.missing) ? <Text style={s.fine}>{t('* missing some items')}</Text> : null}
      {spot.via === 'pick' ? (
        <Text style={s.fine}>{t('Distances are from the centre of {place}. Tap the target on the map to use where you are.', { place: placeName(place, places, { short: true }) })}</Text>
      ) : null}
    </View>
  );

  const summary = (
    <View style={[s.summary, wide && { paddingTop: 12 }]}>
      <Text style={s.summaryTop} {...heading(2)}>
        {cheapest ? `${distance(centre.lat, centre.lng, spot.lat, spot.lng) > 1 ? t('Cheapest in this area') : t('Cheapest close by')} · ${kmText(cheapest.km)}`
          : thing}
      </Text>
      {loading ? <ActivityIndicator accessibilityLabel={t('Loading')} color={C.primary} style={{ alignSelf: 'flex-start', marginTop: 6 }} />
        : cheapest ? (
          <Pressable onPress={() => open(cheapest.id)} style={s.best} accessibilityRole="button"
            accessibilityLabel={`${cheapest.name}, ${cheapest.where ?? ''}, ${spoken(cheapest, unit, digits)}`}>
            <View style={{ flex: 1 }}>
              <Text style={s.bestName} numberOfLines={1}>{cheapest.name}</Text>
              <Text style={s.bestWhere} numberOfLines={1}>{thing}{cheapest.where ? ` · ${cheapest.where}` : ''}</Text>
            </View>
            <View style={s.bestPrice}><Text style={s.bestPriceText}>{cheapest.kind === 'estimate' ? '~' : ''}{money(cheapest.price!, digits)}</Text></View>
          </Pressable>
        ) : none ? (
          <Text style={s.bestWhere}>
            {isShop ? t('Nothing here within {km} km. Try a longer distance or move the map.', { km: radius })
              : t('No DA-monitored market within {km} km has a price. Markets are only monitored in Metro Manila.', { km: radius })}
          </Text>
        ) : !failed.length ? <Text style={s.bestWhere}>{t('{n} places, none with a price yet. Open one to save its price.', { n: shown.length })}</Text> : null}
    </View>
  );
  const trouble = failed.length ? <LoadFailed files={failed} /> : null;

  // ---- what the sheet over everything shows
  const shop = openId ? shops.byId.get(openId) : undefined;
  const market = openId && !isShop ? markets.find((m) => m.id === openId) : undefined;
  const here = openId ? shown.find((p) => p.id === openId) ?? list.find((p) => p.id === openId) : undefined;
  const pick = (then: () => void) => {
    then();
    setMenu(null);
  };
  const sheet = menu === 'vehicle' ? { title: t('Your vehicles'), body: <Garage fills={saved.fills} onDone={close} /> }
    : menu === 'brand' ? {
      title: t('Brand'),
      body: <Options value={brand} options={[['', t('All brands'), list.length], ...brands.map(([b, n]) => [b, b, n] as Option)]} onPick={(b) => pick(() => setBrand(b))} />,
    } : menu === 'fuel' ? {
      title: t('Fuel'), body: <Options value={fuel} options={Object.entries(FUEL_SHORT).map(([k, v]) => [k, t(v)] as Option)} onPick={(k) => pick(() => setFuel(k))} />,
    } : menu === 'km' ? {
      title: t('Distance'),
      body: <Options value={String(radius)} options={RADII.map((k) => [String(k), t('Within {km} km', { km: k })] as Option)}
        onPick={(k) => pick(() => {
          setRadii((r) => ({ ...r, [layer]: Number(k) }));
          map.current?.show(centre, Number(k));
        })} />,
    } : menu === 'item' ? {
      title: t('Item'), body: <Options value={item} options={BASKET_ITEMS.map((b) => [b.key, labelOf(b.key)] as Option)} onPick={(k) => pick(() => setItem(k))} />,
    } : shop && here ? {
      title: here.name,
      body: <ShopDetail key={shop.id} shop={shop} where={here.where ?? ''} km={here.km} product={product} areas={shops.areas} cities={cities}
        average={average} liters={liters} vehicle={vehicle} saved={saved} onSave={setStored} onFav={() => setStored((x) => toggleFav({ ...NOTHING_SAVED, ...x }, shop.id))} />,
    } : market && here && latest.data ? {
      title: here.name,
      body: <MarketDetail market={market} where={here.where ?? ''} km={here.km} latest={latest.data} lines={lines} highlight={layer === 'food' ? item : undefined} />,
    } : null;

  const theMap = (
    <SlippyMap ref={map} start={centre} startKm={radius} pins={pins} you={spot} selected={openId} onPin={open} onRest={setRestAt} bottom={wide ? 0 : PEEK}>
      <View style={s.over} pointerEvents="box-none">
        {filters}
        <View style={s.legend} pointerEvents="none">
          <Text style={s.legendText}>
            ▼ {t('Cheaper')}{'   '}▲ {t('Pricier')}{isShop ? `   ✓ ${t('Saved by you')}   ~ ${t('Estimate')}` : ''}
          </Text>
        </View>
        {moved ? (
          <Pressable onPress={search} style={s.search} accessibilityRole="button"><Text style={s.searchText}>{t('Search this area')}</Text></Pressable>
        ) : null}
      </View>
      <Pressable onPress={findMe} disabled={locating} aria-busy={locating} style={[s.locate, { bottom: (wide ? 0 : PEEK) + 24 }]}
        accessibilityRole="button" accessibilityLabel={t('Use my location')}>
        {locating ? <ActivityIndicator color={C.primary} /> : <Text style={s.locateText}>◎</Text>}
      </Pressable>
    </SlippyMap>
  );
  const locateNote = locateError ? <View role="alert"><Notice tone="warn">{locateError}</Notice></View> : null;

  return (
    <View style={{ flex: 1 }}>
      <View style={wide ? { paddingTop: 16 } : null}>
        <Chips label={t('Show on the map')} value={layer} onChange={setLayer} options={[
          { id: 'fuel', label: `⛽ ${t('Fuel')}` }, { id: 'food', label: `🥬 ${t('Market food')}` },
          { id: 'basket', label: `🧺 ${t('Basket')}` }, { id: 'lpg', label: `🔥 ${t('LPG')}` },
        ]} />
      </View>
      {wide ? (
        <View style={s.split}>
          <ScrollView style={s.side} tabIndex={0}>{summary}{locateNote}{trouble}{results}</ScrollView>
          <View style={{ flex: 1 }}>{theMap}</View>
        </View>
      ) : (
        <Drawer top={summary} map={theMap}>{locateNote}{trouble}{results}</Drawer>
      )}
      <Sheet open={sheet != null} onClose={close} title={sheet?.title}>{sheet?.body}</Sheet>
    </View>
  );
}

const labelOf = (key: string) => itemName(BASKET_ITEMS.find((b) => b.key === key)?.label ?? key);
const short = (n: number, digits: number) => n.toLocaleString('en-PH', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const money = (n: number, digits: number) => `₱${short(n, digits)}`;
const kmText = (d: number) => `${d < 10 ? d.toFixed(1) : Math.round(d)} km`;

/** The price and what the pin's shape and colour say, for screen readers. */
function spoken(p: Compared, unit: string, digits: number): string {
  if (p.price == null) return `${t('no price yet')}, ${kmText(p.km)}`;
  return [
    `${money(p.price, digits)}${unit}`,
    p.kind === 'estimate' ? t('estimate') : p.kind === 'mine' ? t('saved by you') : '',
    p.old ? t('out of date') : '',
    p.tone === 'low' ? t('cheaper than nearby') : p.tone === 'high' ? t('pricier than nearby') : p.tone ? t('about average') : '',
    kmText(p.km),
  ].filter(Boolean).join(', ');
}

/** Middle pump price of a fuel in your area, to cost the drive with. */
function useLocalFuelPrice(place: Place, spot: Spot, places: PlacesFile, key: string): number | null {
  const area = useMemo(() => fuelArea(places.rows, place, spot.lat, spot.lng), [places, place, spot]);
  const { data } = useJson<FuelFile>(area && area.km < 60 ? `fuel/${area.place.code}.json` : null);
  return useMemo(() => {
    const week = data?.weeks.at(-1);
    return week ? summarizeFuel(week.rows, key)?.main ?? null : null;
  }, [data, key]);
}

function Filter({ label, value, on, onPress }: { label: string; value: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.filter, on && s.filterOn]} accessibilityRole="button" accessibilityLabel={`${label}: ${value}. ${t('Change')}`}>
      <Text style={[s.filterText, on && { color: C.onPrimary }]} numberOfLines={1}>{value}</Text>
      <Text style={[s.filterCaret, on && { color: C.onPrimary }]}>▾</Text>
    </Pressable>
  );
}

type Option = [id: string, label: string, count?: number];

function Options({ value, options, onPick }: { value: string; options: Option[]; onPick: (id: string) => void }) {
  return (
    <View style={{ paddingBottom: 12 }}>
      {options.map(([id, label, count]) => (
        <Pressable key={id} onPress={() => onPick(id)} style={s.option} {...pressedButton(id === value)}>
          <Text style={[s.optionText, id === value && { color: C.primary, fontWeight: '700' }]}>{label}</Text>
          <Text style={s.optionCount}>{id === value ? '✓' : count ?? ''}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Row({ p, unit, digits, real, onPress }: { p: Compared; unit: string; digits: number; real: boolean; onPress: () => void }) {
  const color = p.tone === 'low' ? C.down : p.tone === 'high' ? C.up : C.text;
  const total = real && p.real != null;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: C.bg }]} accessibilityRole="button"
      accessibilityLabel={[p.name, p.where, spoken(p, unit, digits), total ? t('{price} with the drive', { price: money(p.real!, 0) }) : ''].filter(Boolean).join(', ')}>
      <View style={{ flex: 1 }}>
        <Text style={s.rowName} numberOfLines={1}>{p.fav ? <Text style={{ color: C.star }}>★ </Text> : null}{p.name}</Text>
        <Text style={s.rowWhere} numberOfLines={1}>{[p.approx ? t('location approx.') : kmText(p.km), p.where].filter(Boolean).join(' · ')}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {p.price == null ? <Text style={s.rowNone}>{t('no price yet')}</Text> : (
          <Text style={[s.rowPrice, { color: total ? C.text : color }]}>
            {total ? money(p.real!, 0) : `${toneMark({ tone: p.tone })}${p.kind === 'estimate' ? '~' : ''}${money(p.price, digits)}${p.missing ? '*' : ''}`}
          </Text>
        )}
        {total ? <Text style={s.rowKind}>{p.kind === 'estimate' ? '~' : ''}{money(p.price!, digits)}{unit}</Text>
          : p.old ? <Text style={[s.rowKind, { color: C.warn }]}>{t('out of date')}</Text>
            : p.kind === 'mine' ? <Text style={[s.rowKind, { color: C.down }]}>✓ {t('saved by you')}</Text> : null}
      </View>
    </Pressable>
  );
}

/** Phones: the map with a drawer over its lower edge that pulls up into the list. */
function Drawer({ top, map, children }: { top: React.ReactNode; map: React.ReactNode; children: React.ReactNode }) {
  const [up, setUp] = useState(false);
  const [room, setRoom] = useState(0);
  const calm = useReducedMotion();
  const height = useSharedValue(PEEK);
  const target = up ? Math.max(PEEK, Math.round(room * 0.72)) : PEEK;
  useEffect(() => {
    height.value = calm ? target : withTiming(target, { duration: 220 });
  }, [target, calm, height]);
  const style = useAnimatedStyle(() => ({ height: height.value }));
  const from = useRef(0);
  const swiped = useRef(false);
  return (
    <View style={{ flex: 1 }} onLayout={(e: LayoutChangeEvent) => setRoom(e.nativeEvent.layout.height)}>
      {map}
      <Animated.View style={[s.drawer, style]}>
        <View
          onStartShouldSetResponder={() => false}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={(e) => {
            from.current = e.nativeEvent.pageY;
            swiped.current = false;
          }}
          onResponderMove={(e) => {
            const dy = e.nativeEvent.pageY - from.current;
            if (swiped.current || Math.abs(dy) < 24) return;
            swiped.current = true;
            setUp(dy < 0);
          }}>
          <Pressable onPress={() => setUp((x) => !x)} style={s.handle} accessibilityRole="button" aria-expanded={up}
            accessibilityLabel={up ? t('Hide the list') : t('Show the list')}>
            <View style={s.bar} />
          </Pressable>
          {top}
        </View>
        {up ? <ScrollView style={{ flex: 1 }} tabIndex={0}>{children}</ScrollView> : null}
      </Animated.View>
    </View>
  );
}

const s = themed(() => ({
  split: { flex: 1, flexDirection: 'row' },
  side: { width: 380, flexGrow: 0, flexShrink: 0, backgroundColor: C.card, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: C.line },
  over: { position: 'absolute', left: 0, right: 0, top: 0, alignItems: 'flex-start' },
  filters: { flexGrow: 0, width: '100%' },
  filterRow: { gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 },
  filter: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, maxWidth: 220, paddingHorizontal: 14, borderRadius: R.pill, backgroundColor: C.card,
    boxShadow: '0 1px 5px rgba(0,0,0,0.25)',
  },
  filterOn: { backgroundColor: C.primary },
  filterText: { fontSize: 14, fontWeight: '600', color: C.text, flexShrink: 1 },
  filterCaret: { fontSize: 12, color: C.muted },
  legend: { marginLeft: 12, borderRadius: R.pill, backgroundColor: C.card, opacity: 0.94, paddingHorizontal: 10, paddingVertical: 3 },
  legendText: { fontSize: 12, color: C.text },
  search: {
    alignSelf: 'center', marginTop: 10, minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, borderRadius: R.pill, backgroundColor: C.primary,
    boxShadow: '0 1px 6px rgba(0,0,0,0.3)',
  },
  searchText: { fontSize: 14, fontWeight: '700', color: C.onPrimary },
  locate: {
    position: 'absolute', right: 12, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card,
    boxShadow: '0 1px 6px rgba(0,0,0,0.25)',
  },
  locateText: { fontSize: 26, lineHeight: 30, color: C.primary },
  drawer: {
    position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: C.card, borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: 'hidden',
    boxShadow: '0 -2px 10px rgba(0,0,0,0.18)',
  },
  // a tall target that takes little room: it lies over the summary's heading and ends above its button
  handle: { height: 44, marginBottom: -26, alignItems: 'center', paddingTop: 7, zIndex: 1 },
  bar: { width: 42, height: 5, borderRadius: 3, backgroundColor: C.faint },
  summary: { paddingHorizontal: 16, paddingBottom: 10 },
  summaryTop: { fontSize: 13, lineHeight: 18, color: C.muted, fontWeight: '500', marginBottom: 8 },
  best: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  bestName: { fontSize: 17, fontWeight: '800', color: C.text },
  bestWhere: { fontSize: 13, color: C.muted, marginTop: 1, lineHeight: 18 },
  bestPrice: { borderRadius: R.pill, backgroundColor: C.primary, paddingHorizontal: 16, paddingVertical: 9 },
  bestPriceText: { fontSize: 17, fontWeight: '800', color: C.onPrimary, fontVariant: ['tabular-nums'] },
  sorts: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, flexWrap: 'wrap' },
  sort: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: R.pill, borderWidth: 1, borderColor: C.line },
  sortOn: { backgroundColor: C.primary, borderColor: C.primary },
  sortText: { fontSize: 13, fontWeight: '600', color: C.text },
  sortTextOn: { color: C.onPrimary },
  note: { fontSize: 13, color: C.muted, marginHorizontal: 16, marginBottom: 4, lineHeight: 18 },
  fine: { fontSize: 12, color: C.faint, marginHorizontal: 16, marginTop: 10, lineHeight: 17 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  rowName: { fontSize: 15, fontWeight: '600', color: C.text },
  rowWhere: { fontSize: 13, color: C.muted, marginTop: 2 },
  rowPrice: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  rowKind: { fontSize: 12, color: C.muted, marginTop: 1 },
  rowNone: { fontSize: 13, color: C.faint },
  more: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  moreText: { fontSize: 14, fontWeight: '700', color: C.primary },
  option: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  optionText: { fontSize: 15, color: C.text },
  optionCount: { fontSize: 14, color: C.muted },
}));
