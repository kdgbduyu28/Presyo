import { router, Stack } from 'expo-router';
import { ReactNode, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LoadFailed, Toggle } from '../components/bits';
import { PushAlerts } from '../components/PushAlerts';
import { heading, linkTo, pressedButton, useFocusOnMount } from '../lib/a11y';
import { Market, Meta, useJson } from '../lib/data';
import { parseAmount, periodLabel } from '../lib/format';
import { fuelPatch } from '../lib/garage';
import { Prefs, usePrefs } from '../lib/prefs';
import { usePush } from '../lib/push';
import { t } from '../i18n';
import { C, MAX_WIDTH, R, tabLabel, themed } from '../theme';

const CONTACT_EMAIL = 'timothyborja28@gmail.com';

const TAB_IDS = ['today', 'map', 'basket', 'compare', 'rice', 'fuel', 'meat', 'vegetables', 'seafood', 'fruits', 'pantry', 'grocery', 'power',
  'water', 'fares', 'forex', 'gadgets', 'medicine'];

const FUELS: [string, string][] = [
  ['fuel_ron91', 'RON 91'], ['fuel_ron95', 'RON 95'], ['fuel_ron97', 'RON 97'],
  ['fuel_ron100', 'RON 100'], ['fuel_diesel', 'Diesel'], ['fuel_diesel_plus', 'Diesel Plus'],
];

const LANGS: [Prefs['lang'], string][] = [['en', 'English'], ['fil', 'Filipino']];

const LPG_BRANDS = ['Gasul', 'Solane', 'Fiesta Gas', 'Pryce Gas', 'Regasco', 'Island Gas',
  'Phoenix', 'Brent Gas', 'Superkalan', 'Shinegaz', 'Eco-Savers Gas'];

const SOURCE_LABEL: Record<string, string> = {
  da_index: 'DA daily price index (NCR)', da_market: 'DA per-market prices (NCR)', psa: 'PSA regional retail prices',
  doe_ncr: 'DOE pump prices: NCR', doe_south_luzon: 'DOE pump prices: South Luzon',
  doe_north_luzon: 'DOE pump prices: North Luzon', doe_visayas: 'DOE pump prices: Visayas',
  doe_mindanao: 'DOE pump prices: Mindanao', doe_lpg: 'DOE LPG', doe_power: 'DOE electricity rates',
  dti_srp: 'DTI suggested retail prices', meralco_bills: 'Meralco bills', bsp_forex: 'BSP exchange rates',
  gadgets: 'Gadget store prices', osm_shops: 'Fuel stations and LPG shops (OpenStreetMap)',
  doh_dpri: 'DOH medicine prices',
  water_table: 'Water rates (checked)', fares_table: 'Jeepney & bus fares (checked)',
  rail_table: 'LRT & MRT fares (checked)', utilities_table: 'Electric utility rates (checked)',
};

export default function Settings() {
  const insets = useSafeAreaInsets();
  const { prefs, set, clearAll } = usePrefs();
  const markets = useJson<Market[]>('markets.json');
  const meta = useJson<Meta>('meta.json');
  const push = usePush();
  const [confirmClear, setConfirmClear] = useState(false);
  const back = useFocusOnMount();

  const toggle = <K extends keyof Prefs>(key: K, value: string) =>
    set((p) => {
      const list = p[key] as unknown as string[];
      return { [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] } as Partial<Prefs>;
    });

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ title: `${t('Settings')} · Presyo` }} />
      <View style={s.column} role="main">
        <View style={s.header}>
          <Pressable ref={back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={s.backButton}
            accessibilityRole="button" accessibilityLabel={t('Back')}>
            <Text style={s.back}>‹ {t('Back')}</Text>
          </Pressable>
          <Text style={s.title} {...heading(1)}>{t('Settings')}</Text>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
          <Section title={t('Language')} hint={t('Labels and headings. Market items use their Filipino names where DA and PSA give them.')}>
            <Segmented value={prefs.lang} options={LANGS} onChange={(lang) => set({ lang: lang as Prefs['lang'] })} />
          </Section>

          <Section title={t('Appearance')}>
            <Segmented
              value={prefs.theme}
              options={[['system', t('Follow phone')], ['light', t('Light')], ['dark', t('Dark')]]}
              onChange={(theme) => set({ theme: theme as Prefs['theme'] })}
            />
          </Section>

          {push.status !== 'hidden' ? (
            <Section title={t('Price alert notifications')}>
              <PushAlerts />
            </Section>
          ) : null}

          <Section title={t('Location')}>
            <Row label={t('Use GPS every time I open Presyo')}
              hint={t('Only after you\'ve used “Use my location” once. Otherwise your chosen city stays.')}>
              <Toggle label={t('Use GPS every time I open Presyo')} value={prefs.gpsOnOpen} onChange={(gpsOnOpen) => set({ gpsOnOpen })} />
            </Row>
            {prefs.recent.length ? (
              <Row label={t('Recent places: {list}', { list: prefs.recent.map((r) => r.name).join(', ') })}>
                <Pressable onPress={() => set({ recent: [] })} style={s.linkButton} accessibilityRole="button">
                  <Text style={s.link}>{t('Clear')}</Text>
                </Pressable>
              </Row>
            ) : null}
          </Section>

          <Section title={t('Start on')}>
            <Chips value={prefs.startTab} options={TAB_IDS.filter((id) => !prefs.hiddenTabs.includes(id)).map((id) => [id, tabLabel(id)])}
              onChange={(startTab) => set({ startTab })} />
          </Section>

          <Section title={t('Tabs')} hint={t('Hide the tabs you never use.')}>
            {TAB_IDS.filter((id) => id !== 'today').map((id) => (
              <Row key={id} label={tabLabel(id)}>
                <Toggle label={t('Show {tab} tab', { tab: tabLabel(id) })} value={!prefs.hiddenTabs.includes(id)}
                  onChange={() => toggle('hiddenTabs', id)} />
              </Row>
            ))}
          </Section>

          <Section title={t('Fuel')} hint={t('Your fuel shows first on Today; mileage fills the trip calculator.')}>
            <Chips value={prefs.fuel} options={FUELS} onChange={(fuel) => set((p) => fuelPatch(p, { fuel }))} />
            <Row label={t('Mileage (km per liter)')}>
              <NumberField label={t('Mileage (km per liter)')} value={prefs.kmpl} onChange={(kmpl) => set((p) => fuelPatch(p, { kmpl }))} />
            </Row>
          </Section>

          <Section title={t('Electricity')} hint={t('Pick your utility in the Electricity tab.')}>
            <Row label={t('Usual monthly use (kWh)')}>
              <NumberField label={t('Usual monthly use (kWh)')} value={prefs.kwh} onChange={(kwh) => set({ kwh })} />
            </Row>
          </Section>

          <Section title={t('LPG brand')} hint={t("Today shows this brand's price when DOE lists it near you.")}>
            <Chips value={prefs.lpgBrand ?? ''} options={[['', t('Any (common price)')], ...LPG_BRANDS.map((b) => [b, b] as [string, string])]}
              onChange={(b) => set({ lpgBrand: b || null })} />
          </Section>

          <Section title={t('Eggs')}>
            <Segmented value={prefs.eggs} options={[['pc', t('Per piece')], ['tray', t('Per tray (30)')]]}
              onChange={(eggs) => set({ eggs: eggs as Prefs['eggs'] })} />
          </Section>

          <Section title={t('Local or imported')} hint={t('Used for the Basket and to list your choice first.')}>
            <Segmented value={prefs.origin} options={[['local', t('Local')], ['imported', t('Imported')], ['any', t('Cheapest')]]}
              onChange={(origin) => set({ origin: origin as Prefs['origin'] })} />
          </Section>

          <Section title={t('Basket')} hint={t('Markets within this distance are compared; favourites always are.')}>
            <Chips value={String(prefs.basketKm)} options={[5, 10, 15, 20, 30].map((k) => [String(k), `${k} km`] as [string, string])}
              onChange={(k) => set({ basketKm: Number(k) })} />
            <Text style={s.sub} {...heading(3)}>{t('Favourite markets (Metro Manila)')}</Text>
            {markets.error ? <LoadFailed files={[markets]} /> : null}
            {(markets.data ?? []).map((m) => (
              <Row key={m.id} label={m.name.split('/')[0]}>
                <Toggle label={t('Favourite {market}', { market: m.name })} value={prefs.favMarkets.includes(m.id)}
                  onChange={() => toggle('favMarkets', m.id)} color={C.star} />
              </Row>
            ))}
          </Section>

          <Section title={t('Data')}>
            {meta.data ? Object.entries(meta.data.sources).map(([k, v]) => (
              <Row key={k} label={SOURCE_LABEL[k] ? t(SOURCE_LABEL[k]) : k}>
                <Text style={s.value}>{periodLabel(v.latest)}</Text>
              </Row>
            )) : null}
            <Pressable
              onPress={async () => {
                if (!confirmClear) return setConfirmClear(true);
                if (push.status === 'on') await push.turnOff();
                await clearAll();
                router.replace('/');
              }}
              style={[s.danger, confirmClear && s.dangerOn]}
              accessibilityRole="button"
            >
              <Text aria-live="polite" style={[s.dangerText, confirmClear && { color: C.onPrimary }]}>
                {confirmClear ? t('Tap again to erase everything') : t('Clear saved data')}
              </Text>
            </Pressable>
            <Text style={s.hint}>
              {push.status === 'on'
                ? t('Removes your location, starred items, basket, vehicles, saved prices, settings and offline copy from this device, and turns off notifications, which deletes your alerts from our server.')
                : t('Removes your location, starred items, basket, vehicles, saved prices, settings and offline copy from this device. Nothing is stored anywhere else.')}
            </Text>
          </Section>

          <Section title={t('Contact')}>
            <Pressable {...linkTo(`mailto:${CONTACT_EMAIL}?subject=Presyo`)}
              style={[s.row, { borderBottomWidth: 0 }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>{t('Contact me')}</Text>
                <Text style={s.rowHint}>{t('Wrong price, missing item or an idea?')} {CONTACT_EMAIL}</Text>
              </View>
              <Text style={s.link}>{t('Email')} ›</Text>
            </Pressable>
          </Section>

          <Text style={s.about}>
            {t('Presyo shows prices published by DA (Bantay Presyo), PSA (OpenSTAT), DOE and DTI. It is not affiliated with the government. Data updates twice a day.')}
          </Text>
        </ScrollView>
      </View>
    </View>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle} {...heading(2)}>{title}</Text>
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
      <View style={s.card} role="group" aria-label={title}>{children}</View>
    </View>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={s.row}>
      <View style={{ flex: 1 }}>
        <Text style={s.label}>{label}</Text>
        {hint ? <Text style={s.rowHint}>{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function Segmented({ value, options, onChange }: {
  value: string; options: [string, string][]; onChange: (v: string) => void;
}) {
  return (
    <View style={s.segment}>
      {options.map(([id, label]) => {
        const on = id === value;
        return (
          <Pressable key={id} onPress={() => onChange(id)} style={[s.segItem, on && s.segOn]}
            {...pressedButton(on)}>
            <Text style={[s.segText, on && s.segTextOn]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Chips({ value, options, onChange }: {
  value: string; options: [string, string][]; onChange: (v: string) => void;
}) {
  return (
    <View style={s.chips}>
      {options.map(([id, label]) => {
        const on = id === value;
        return (
          <Pressable key={id} onPress={() => onChange(id)} style={[s.chip, on && s.chipOn]}
            {...pressedButton(on)}>
            <Text style={[s.chipText, on && s.segTextOn]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  return (
    <TextInput
      value={text}
      onChangeText={(v) => {
        setText(v);
        const n = parseAmount(v);
        if (n) onChange(n);
      }}
      keyboardType="decimal-pad"
      style={s.input}
      accessibilityLabel={label}
      selectTextOnFocus
    />
  );
}

const s = themed(() => ({
  screen: { flex: 1, backgroundColor: C.bg, alignItems: 'center' },
  column: { flex: 1, width: '100%', maxWidth: MAX_WIDTH },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingVertical: 6 },
  backButton: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  back: { color: C.primary, fontSize: 16, fontWeight: '600' },
  title: { fontSize: 22, fontWeight: '800', color: C.text },
  section: { marginHorizontal: 16, marginTop: 16 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  hint: { fontSize: 13, color: C.muted, marginTop: 4, lineHeight: 18 },
  sub: { fontSize: 13, fontWeight: '700', color: C.muted, marginTop: 14, marginBottom: 4 },
  card: {
    backgroundColor: C.card, borderRadius: R.xl, marginTop: 8, padding: 12,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.line,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  label: { fontSize: 15, color: C.text },
  rowHint: { fontSize: 12, color: C.muted, marginTop: 2 },
  value: { fontSize: 14, color: C.muted },
  linkButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  link: { color: C.primary, fontWeight: '600' },
  segment: { flexDirection: 'row', backgroundColor: C.bg, borderRadius: R.lg, padding: 3 },
  segItem: { flex: 1, minHeight: 44, justifyContent: 'center', borderRadius: R.md, alignItems: 'center' },
  segOn: { backgroundColor: C.primary },
  segText: { fontSize: 14, fontWeight: '600', color: C.text },
  segTextOn: { color: C.onPrimary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: R.pill, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  chipOn: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: C.text },
  input: {
    borderWidth: 1, borderColor: C.faint, borderRadius: R.md, paddingHorizontal: 10, minHeight: 44,
    fontSize: 16, color: C.text, backgroundColor: C.bg, width: 80, textAlign: 'right',
  },
  danger: { marginTop: 12, borderWidth: 1, borderColor: C.up, borderRadius: R.lg, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  dangerOn: { backgroundColor: C.up },
  dangerText: { color: C.up, fontWeight: '700' },
  about: { fontSize: 12, color: C.faint, marginHorizontal: 16, marginTop: 20, lineHeight: 17 },
}));
