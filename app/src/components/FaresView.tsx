import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { fare, FaresFile } from '../lib/bills';
import { useJson } from '../lib/data';
import { parseAmount, peso, periodLabel } from '../lib/format';
import { usePrefs } from '../lib/prefs';
import { t } from '../i18n';
import { C, R, themed } from '../theme';
import { RailFares } from './RailFares';
import { Card, Chips, Columns, LoadFailed, Loading, Notice, SectionTitle, Toggle } from './bits';

const MATRIX_KM = Array.from({ length: 20 }, (_, i) => i + 1);

/** LTFRB jeepney and bus fares: trip fare by distance, plus a fare matrix; then LRT and MRT. */
export function FaresView({ wide }: { wide?: boolean }) {
  const file = useJson<FaresFile>('fares.json');
  const { prefs, set } = usePrefs();
  const [kmText, setKmText] = useState(String(prefs.fareKm));
  const [matrixMode, setMatrixMode] = useState('jeep');
  const setKm = (v: string) => {
    setKmText(v);
    const n = parseAmount(v);
    if (n) set({ fareKm: n });
  };

  if (file.loading) return <Loading />;
  if (!file.data) return <LoadFailed files={[file]} />;
  const f = file.data;
  const km = parseAmount(kmText);
  const opts = { rounding: f.rounding, discountPct: prefs.fareDiscount ? f.discount.pct : 0 };
  const mode = f.modes.find((m) => m.id === matrixMode) ?? f.modes[0];

  const trip = (
    <>
      <Notice>{f.status}</Notice>
      <SectionTitle>{t('Your trip')}</SectionTitle>
      <Card style={{ padding: 16 }}>
        <View style={s.inputRow}>
          <Text style={s.label}>{t('Distance')}</Text>
          <TextInput value={kmText} onChangeText={setKm} keyboardType="decimal-pad" style={s.input}
            accessibilityLabel={t('Trip distance in kilometers')} selectTextOnFocus />
          <Text style={s.label}>km</Text>
        </View>
        <View style={s.inputRow}>
          <Text style={[s.label, { flex: 1 }]}>{t(f.discount.who)} ({t('{n}% off', { n: f.discount.pct })})</Text>
          <Toggle label={t('Discounted fare')} value={prefs.fareDiscount} onChange={(fareDiscount) => set({ fareDiscount })} />
        </View>
      </Card>
      <Card>
        {f.modes.map((m) => {
          const now = km ? fare(m, km, opts) : null;
          const before = km && m.prev_base != null && m.prev_per_km != null
            ? fare({ base: m.prev_base, base_km: m.base_km, per_km: m.prev_per_km }, km, opts) : null;
          return (
            <View key={m.id} style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.rowName}>{t(m.name)}</Text>
                <Text style={s.rowSub}>
                  {t('{base} first {km} km, then {perKm}/km', { base: peso(m.base), km: m.base_km, perKm: peso(m.per_km) })}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={s.rowPrice}>{now == null ? '—' : peso(now)}</Text>
                {before != null && now != null && before !== now ? (
                  <Text style={s.was}>{t('was {amount}', { amount: peso(before) })}</Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </Card>
      <Text style={s.source}>
        {t("LTFRB fares effective {date}, {year}. Fares are rounded to the nearest 25 centavos, like the official fare matrix. Taxi, UV Express and TNVS fares aren't included yet.", { date: periodLabel(f.effective), year: f.effective.slice(0, 4) })}
      </Text>
      <RailFares />
    </>
  );

  const matrix = (
    <>
      <SectionTitle>{t('Fare matrix')}</SectionTitle>
      <Chips label={t('Vehicle')} options={f.modes.map((m) => ({ id: m.id, label: t(m.name) }))} value={mode.id} onChange={setMatrixMode} />
      <Card>
        <View style={[s.mRow, s.mHead]}>
          <Text style={[s.mCell, s.mHeadText]}>km</Text>
          <Text style={[s.mCell, s.mHeadText, s.mNum]}>{t('Regular')}</Text>
          <Text style={[s.mCell, s.mHeadText, s.mNum]}>{t('Discounted')}</Text>
        </View>
        {MATRIX_KM.map((k) => (
          <Pressable key={k} onPress={() => setKm(String(k))}
            style={({ pressed }) => [s.mRow, (pressed || k === km) && { backgroundColor: C.primarySoft }]}
            accessibilityRole="button"
            accessibilityLabel={[`${k} km`, `${t('Regular')} ${peso(fare(mode, k, { rounding: f.rounding }))}`,
              `${t('Discounted')} ${peso(fare(mode, k, { rounding: f.rounding, discountPct: f.discount.pct }))}`].join(', ')}>
            <Text style={s.mCell}>{k}</Text>
            <Text style={[s.mCell, s.mNum]}>{peso(fare(mode, k, { rounding: f.rounding }))}</Text>
            <Text style={[s.mCell, s.mNum]}>{peso(fare(mode, k, { rounding: f.rounding, discountPct: f.discount.pct }))}</Text>
          </Pressable>
        ))}
      </Card>
    </>
  );

  return <Columns wide={wide} left={trip} right={matrix} />;
}

const s = themed(() => ({
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  label: { fontSize: 14, color: C.muted },
  input: {
    borderWidth: 1, borderColor: C.faint, borderRadius: R.md, paddingHorizontal: 10, minHeight: 44,
    fontSize: 16, color: C.text, backgroundColor: C.card, width: 80, textAlign: 'right',
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  rowName: { fontSize: 15, fontWeight: '700', color: C.text },
  rowSub: { fontSize: 12, color: C.muted, marginTop: 1 },
  rowPrice: { fontSize: 17, fontWeight: '800', color: C.text, fontVariant: ['tabular-nums'] },
  was: { fontSize: 12, color: C.faint, marginTop: 1, fontVariant: ['tabular-nums'] },
  mRow: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  mHead: { backgroundColor: C.bg },
  mHeadText: { fontWeight: '700', color: C.muted, fontSize: 12, textTransform: 'uppercase' },
  mCell: { flex: 1, fontSize: 14, color: C.text },
  mNum: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  source: { fontSize: 12, color: C.faint, marginHorizontal: 16, marginBottom: 24 },
}));
