import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BasketView } from '../components/BasketView';
import { CompareView } from '../components/CompareView';
import { Chips, LoadFailed, Loading } from '../components/bits';
import { FaresView } from '../components/FaresView';
import { FoodView } from '../components/FoodView';
import { ForexView } from '../components/ForexView';
import { FuelView } from '../components/FuelView';
import { GadgetsView } from '../components/GadgetsView';
import { GroceryView } from '../components/GroceryView';
import { LocationPicker } from '../components/LocationPicker';
import { MapStart, MapView } from '../components/MapView';
import { MedicineView } from '../components/MedicineView';
import { PowerView } from '../components/PowerView';
import { Sheet } from '../components/Sheet';
import { TodayView } from '../components/TodayView';
import { WaterView } from '../components/WaterView';
import { heading, navButton } from '../lib/a11y';
import { alertScope } from '../lib/alerts';
import { Market, Meta, PlacesFile, useJson } from '../lib/data';
import { manilaDate, periodLabel } from '../lib/format';
import { locate, Spot, useSpot } from '../lib/location';
import { placeName } from '../lib/names';
import { foodSource, nearestPlace } from '../lib/places';
import { usePrefs, withRecent } from '../lib/prefs';
import { usePush } from '../lib/push';
import { t } from '../i18n';
import { C, MAX_WIDTH, R, tabLabel, themed, WIDE } from '../theme';

const TABS = ['today', 'map', 'basket', 'compare', 'rice', 'fuel', 'meat', 'vegetables', 'seafood', 'fruits', 'pantry', 'grocery', 'power',
  'water', 'fares', 'forex', 'gadgets', 'medicine'] as const;
type Tab = (typeof TABS)[number];

// Survive the remount that a theme change or "clear data" does.
let lastTab: Tab | null = null;
let gpsRefreshed = false;
let alertOpened = false;

export default function Home() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const { prefs, set } = usePrefs();
  const [spot, setSpot] = useSpot();
  // The static price pages link to /?tab=fuel and so on; a price notification adds &alert=<item>.
  const { tab: linked, alert } = useLocalSearchParams<{ tab?: string; alert?: string }>();
  // A link to a tab hidden in Settings still opens it.
  const tabs = TABS.filter((id) => id === 'today' || id === linked || !prefs.hiddenTabs.includes(id));
  const start = (tabs as readonly string[]).includes(prefs.startTab) ? (prefs.startTab as Tab) : 'today';
  const [openItem, setOpenItem] = useState<string | null>(
    !alertOpened && (tabs as readonly string[]).includes(linked ?? '') ? alert ?? null : null);
  const itemOpened = useCallback(() => {
    alertOpened = true;
    setOpenItem(null);
  }, []);
  const [tabState, setTab] = useState<Tab>(lastTab ?? ((tabs as readonly string[]).includes(linked ?? '') ? (linked as Tab) : start));
  const tab = tabs.includes(tabState) ? tabState : 'today';
  const scroller = useRef<ScrollView>(null);
  const openTab = (id: string) => {
    lastTab = id as Tab;
    if (id !== 'map') setMapStart(null);
    setTab(id as Tab);
    scroller.current?.scrollTo({ y: 0, animated: false });
  };
  // "See on map" in another tab
  const [mapStart, setMapStart] = useState<MapStart | null>(null);
  const openMap = (to: MapStart) => {
    setMapStart(to);
    openTab('map');
  };
  const [picking, setPicking] = useState(false);
  const places = useJson<PlacesFile>('places.json');
  const markets = useJson<Market[]>('markets.json');
  const meta = useJson<Meta>('meta.json');

  // "Use GPS every time I open": refresh once per app launch, quietly.
  useEffect(() => {
    if (gpsRefreshed || !prefs.gpsOnOpen || spot?.via !== 'gps') return;
    gpsRefreshed = true;
    locate().then(setSpot, () => {});
  }, [prefs.gpsOnOpen, spot, setSpot]);

  const here = useMemo(
    () => (spot && places.data ? nearestPlace(places.data.rows, spot.lat, spot.lng)?.place ?? null : null),
    [spot, places.data],
  );

  // Notifications follow the same area's prices as Today.
  const { setPlace } = usePush();
  const alertPlace = here && places.data ? alertScope(foodSource(here, places.data.psa)) : undefined;
  useEffect(() => {
    if (alertPlace !== undefined) setPlace(alertPlace);
  }, [alertPlace, setPlace]);

  const pick = (sp: Spot, label?: { code: string; name: string }) => {
    setSpot(sp);
    setPicking(false);
    if (label) set((p) => ({ recent: withRecent(p.recent, { ...label, lat: sp.lat, lng: sp.lng }) }));
  };

  const ready = places.data && markets.data && spot !== undefined;

  const content = ready && spot && here ? tab === 'map' ? (
    // clear of the phone's navigation bar
    <View style={{ flex: 1, paddingBottom: insets.bottom, backgroundColor: C.card }}>
      <MapView place={here} spot={spot} places={places.data!} markets={markets.data!} wide={wide} start={mapStart} onSpot={setSpot} />
    </View>
  ) : (
    <ScrollView ref={scroller} contentContainerStyle={{ paddingBottom: insets.bottom + 24, paddingTop: wide ? 16 : 0 }}>
      {tab === 'today' ? (
        <TodayView place={here} spot={spot} places={places.data!} markets={markets.data!} onOpenTab={openTab} onMap={() => openMap({ layer: 'fuel' })} wide={wide} />
      ) : tab === 'basket' ? (
        <BasketView place={here} spot={spot} places={places.data!} markets={markets.data!} wide={wide} onMap={() => openMap({ layer: 'basket' })} />
      ) : tab === 'compare' ? (
        <CompareView place={here} spot={spot} places={places.data!} />
      ) : tab === 'grocery' ? (
        <GroceryView />
      ) : tab === 'power' ? (
        <PowerView place={here} places={places.data!} />
      ) : tab === 'water' ? (
        <WaterView place={here} />
      ) : tab === 'fares' ? (
        <FaresView wide={wide} />
      ) : tab === 'forex' ? (
        <ForexView wide={wide} />
      ) : tab === 'gadgets' ? (
        <GadgetsView wide={wide} openItem={openItem} onOpened={itemOpened} />
      ) : tab === 'medicine' ? (
        <MedicineView />
      ) : tab === 'fuel' ? (
        <FuelView place={here} spot={spot} places={places.data!} wide={wide} onMap={(layer) => openMap({ layer })} />
      ) : (
        <FoodView cat={tab} place={here} spot={spot} places={places.data!} markets={markets.data!} openItem={openItem} onOpened={itemOpened}
          onMap={(item) => openMap({ layer: 'food', item })} />
      )}
      <Text style={s.footer}>
        {t('Data from DA Bantay Presyo, PSA OpenSTAT, DOE (pump prices, LPG, price notices, electricity), DTI (SRP), Meralco and other electric utilities, MWSS, LTFRB, LRT and MRT operators, BSP (exchange rates), DOH (medicine) and store websites (gadgets)')}
        {meta.data ? ` · ${t('updated {date}', { date: periodLabel(manilaDate(meta.data.generated_at)) })}` : ''}.{' '}
        {t('Presyo is not affiliated with the government.')}
      </Text>
    </ScrollView>
  ) : null;

  const onboarding = (
    <ScrollView contentContainerStyle={s.onboard}>
      <Text style={s.h1} {...heading(2)}>{t('Where do you buy?')}</Text>
      <Text style={s.lead}>
        {t('Presyo shows the latest government-monitored prices of rice, fuel, meat, vegetables, seafood, groceries, LPG, electricity, water and fares for your area, plus exchange rates, medicine reference prices and gadget prices across stores.')}
      </Text>
      {places.data ? <LocationPicker places={places.data} onPick={pick} recent={prefs.recent} /> : null}
    </ScrollView>
  );

  const body = !ready
    ? (places.error || markets.error ? <LoadFailed files={[places, markets]} /> : <Loading />)
    : content ?? onboarding;

  const locationButton = here && places.data ? (
    <Pressable onPress={() => setPicking(true)} style={[s.loc, wide && s.locWide]} accessibilityRole="button"
      accessibilityLabel={t('Location: {place}. Change', { place: placeName(here, places.data) })}>
      <Text style={s.locText} numberOfLines={1}>📍 {placeName(here, places.data, { short: true })}</Text>
      <Text style={s.locChange}>{t('Change')}</Text>
    </Pressable>
  ) : null;

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ title: content && tab !== 'today' ? `${tabLabel(tab)} · Presyo` : 'Presyo' }} />
      {wide ? (
        <View style={s.wideRow}>
          <ScrollView style={s.sidebarScroll} contentContainerStyle={s.sidebar}>
            <Text style={s.brand} {...heading(1)}>Presyo</Text>
            <Text style={s.tagline}>{t('Palengke & pump prices near you')}</Text>
            <View style={{ height: 16 }} />
            {locationButton}
            <View style={{ height: 12 }} />
            {content ? <View role="navigation" aria-label={t('Sections')}>{tabs.map((id) => {
              const on = id === tab;
              return (
                <Pressable key={id} onPress={() => openTab(id)} style={[s.nav, on && s.navOn]}
                  {...navButton(on)}>
                  <Text style={[s.navText, on && s.navTextOn]}>{tabLabel(id)}</Text>
                </Pressable>
              );
            })}</View> : null}
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => router.push('/settings')} style={s.nav} accessibilityRole="button">
              <Text style={s.navText}>⚙︎  {t('Settings')}</Text>
            </Pressable>
          </ScrollView>
          <View style={s.wideMain} role="main">{body}</View>
        </View>
      ) : (
        <View style={s.column}>
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.brand} {...heading(1)}>Presyo</Text>
              <Text style={s.tagline}>{t('Palengke & pump prices near you')}</Text>
            </View>
            {locationButton}
            <Pressable onPress={() => router.push('/settings')} style={s.gear}
              accessibilityRole="button" accessibilityLabel={t('Settings')}>
              <Text style={s.gearText}>⚙︎</Text>
            </Pressable>
          </View>
          {content ? (
            <Chips nav label={t('Sections')} options={tabs.map((id) => ({ id, label: tabLabel(id) }))} value={tab} onChange={openTab} />
          ) : null}
          <View style={{ flex: 1 }} role="main">{body}</View>
        </View>
      )}

      {places.data ? (
        <Sheet open={picking} onClose={() => setPicking(false)} title={t('Change location')}>
          <LocationPicker places={places.data} onPick={pick} recent={prefs.recent} />
        </Sheet>
      ) : null}
    </View>
  );
}

const s = themed(() => ({
  screen: { flex: 1, backgroundColor: C.bg, alignItems: 'center' },
  column: { flex: 1, width: '100%', maxWidth: MAX_WIDTH },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14 },
  brand: { fontSize: 26, fontWeight: '800', color: C.primary, letterSpacing: -0.5 },
  tagline: { fontSize: 13, color: C.muted },
  loc: {
    backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4, minHeight: 44, justifyContent: 'center', maxWidth: 200,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.line, alignItems: 'flex-end',
  },
  locWide: { maxWidth: undefined, alignItems: 'flex-start' },
  locText: { fontSize: 14, fontWeight: '600', color: C.text },
  locChange: { fontSize: 12, color: C.primary, fontWeight: '600' },
  gear: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line,
  },
  gearText: { fontSize: 20, color: C.text },
  onboard: { padding: 16, maxWidth: MAX_WIDTH, width: '100%', alignSelf: 'center' },
  h1: { fontSize: 24, fontWeight: '800', color: C.text, marginBottom: 8 },
  lead: { fontSize: 15, color: C.muted, lineHeight: 21, marginBottom: 20 },
  footer: { fontSize: 12, color: C.faint, marginHorizontal: 16, lineHeight: 17 },
  // wide screens: sidebar + main area
  wideRow: { flex: 1, flexDirection: 'row', width: '100%', maxWidth: 1400 },
  sidebar: {
    flexGrow: 1, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 16,
  },
  sidebarScroll: { width: 248, flexGrow: 0, flexShrink: 0, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: C.line },
  wideMain: { flex: 1 },
  nav: { paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', borderRadius: R.lg, marginBottom: 2 },
  navOn: { backgroundColor: C.primarySoft },
  navText: { fontSize: 15, fontWeight: '600', color: C.text },
  navTextOn: { color: C.primary },
}));
