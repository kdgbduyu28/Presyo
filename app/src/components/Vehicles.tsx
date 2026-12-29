import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { manilaDate, parseAmount, peso } from '../lib/format';
import { FUEL_SHORT } from '../lib/fuel';
import { Fill, NEW_VEHICLE, spentIn, usualFill, Vehicle, withoutVehicle, withVehicle } from '../lib/garage';
import { heading, pressedButton } from '../lib/a11y';
import { usePrefs } from '../lib/prefs';
import { t } from '../i18n';
import { C, R, themed } from '../theme';

const ICON = { motorcycle: '🛵', car: '🚗' };
const kindName = (kind: Vehicle['kind']) => (kind === 'motorcycle' ? t('Motorcycle') : t('Car'));

export const vehicleLabel = (v: Vehicle & { saved: boolean }) => (v.saved ? `${ICON[v.kind]} ${v.name || kindName(v.kind)}` : `🚗 ${t('Add your vehicle')}`);

/** Pick, add, edit or remove a vehicle. The one in use sets the fuel and mileage for the whole app. */
export function Garage({ fills, onDone }: { fills: Fill[]; onDone: () => void }) {
  const { prefs, set } = usePrefs();
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const spent = spentIn(fills, manilaDate(new Date().toISOString()).slice(0, 7));

  if (editing || !prefs.vehicles.length) {
    return (
      <VehicleForm start={editing} fuel={prefs.fuel} onCancel={editing ? () => setEditing(null) : onDone}
        onSave={(v) => {
          set((p) => withVehicle(p, v));
          setEditing(null);
          if (!prefs.vehicles.length) onDone();
        }}
        onRemove={editing && prefs.vehicles.some((x) => x.id === editing.id) ? () => {
          set((p) => withoutVehicle(p, editing.id));
          setEditing(null);
        } : undefined} />
    );
  }
  return (
    <View style={{ paddingBottom: 16 }}>
      {prefs.vehicles.map((v) => {
        const on = v.id === prefs.vehicle;
        return (
          <View key={v.id} style={s.row}>
            <Pressable onPress={() => {
              set((p) => withVehicle(p, v));
              onDone();
            }} style={s.pick} {...pressedButton(on)}>
              <Text style={[s.name, on && { color: C.primary }]}>{ICON[v.kind]} {v.name || kindName(v.kind)}{on ? ' ✓' : ''}</Text>
              <Text style={s.small}>{t(FUEL_SHORT[v.fuel])} · {v.kmpl} km/L · {t('{liters} L fill', { liters: usualFill(v, fills) })}</Text>
            </Pressable>
            <Pressable onPress={() => setEditing(v)} style={s.edit} accessibilityRole="button" accessibilityLabel={`${t('Edit')}: ${v.name || kindName(v.kind)}`}>
              <Text style={s.editText}>{t('Edit')}</Text>
            </Pressable>
          </View>
        );
      })}
      <Pressable onPress={() => setEditing(blank('car', prefs.fuel))} style={s.add} accessibilityRole="button">
        <Text style={s.editText}>+ {t('Add a vehicle')}</Text>
      </Pressable>
      {spent > 0 ? <Text style={s.small}>{t('Fuel this month, from your saved fill-ups: {price}', { price: peso(spent) })}</Text> : null}
    </View>
  );
}

const blank = (kind: Vehicle['kind'], fuel: string): Vehicle => ({ id: `v${Date.now().toString(36)}`, kind, name: '', fuel, ...NEW_VEHICLE[kind] });

function VehicleForm({ start, fuel, onSave, onCancel, onRemove }: {
  start: Vehicle | null; fuel: string; onSave: (v: Vehicle) => void; onCancel: () => void; onRemove?: () => void;
}) {
  const [v, setV] = useState<Vehicle>(() => start ?? blank('motorcycle', fuel));
  const [tank, setTank] = useState(String(v.tank));
  const [kmpl, setKmpl] = useState(String(v.kmpl));
  const [bad, setBad] = useState(false);
  const setKind = (kind: Vehicle['kind']) => {
    setV((x) => ({ ...x, kind }));
    // typical figures for the kind, unless you typed your own
    if (parseAmount(tank) === NEW_VEHICLE[v.kind].tank) setTank(String(NEW_VEHICLE[kind].tank));
    if (parseAmount(kmpl) === NEW_VEHICLE[v.kind].kmpl) setKmpl(String(NEW_VEHICLE[kind].kmpl));
  };
  const save = () => {
    const [l, k] = [parseAmount(tank), parseAmount(kmpl)];
    if (!l || l > 1000 || !k || k > 200) return setBad(true);
    onSave({ ...v, name: v.name.trim(), tank: l, kmpl: k });
  };
  const number = (set: (x: string) => void) => (x: string) => {
    set(x);
    setBad(false);
  };
  return (
    <View style={{ paddingBottom: 16 }}>
      <Text style={s.small}>{t('Used to pick your fuel, cost your fill and count the drive. Saved on this phone only.')}</Text>
      <View style={s.chips} role="group" aria-label={t('Kind')}>
        {(['motorcycle', 'car'] as const).map((k) => (
          <Pressable key={k} onPress={() => setKind(k)} style={[s.chip, v.kind === k && s.chipOn]} {...pressedButton(v.kind === k)}>
            <Text style={[s.chipText, v.kind === k && { color: C.onPrimary }]}>{ICON[k]} {kindName(k)}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.label}>{t('Name (optional)')}</Text>
      <TextInput value={v.name} onChangeText={(name) => setV((x) => ({ ...x, name }))} maxLength={24} style={s.input} accessibilityLabel={t('Name (optional)')} />
      <Text style={s.label} {...heading(3)}>{t('Fuel')}</Text>
      <View style={s.chips} role="group" aria-label={t('Fuel')}>
        {Object.entries(FUEL_SHORT).map(([k, name]) => (
          <Pressable key={k} onPress={() => setV((x) => ({ ...x, fuel: k }))} style={[s.chip, v.fuel === k && s.chipOn]} {...pressedButton(v.fuel === k)}>
            <Text style={[s.chipText, v.fuel === k && { color: C.onPrimary }]}>{t(name)}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.two}>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>{t('Tank (liters)')}</Text>
          <TextInput value={tank} onChangeText={number(setTank)} keyboardType="decimal-pad" selectTextOnFocus style={s.input} accessibilityLabel={t('Tank (liters)')} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>{t('Mileage (km/L)')}</Text>
          <TextInput value={kmpl} onChangeText={number(setKmpl)} keyboardType="decimal-pad" selectTextOnFocus style={s.input} accessibilityLabel={t('Mileage (km/L)')} />
        </View>
      </View>
      {bad ? <Text style={s.bad} role="alert">{t('Check the tank size and the mileage.')}</Text> : null}
      <View style={s.chips}>
        <Pressable onPress={save} style={[s.chip, s.chipOn]} accessibilityRole="button"><Text style={[s.chipText, { color: C.onPrimary }]}>{t('Save')}</Text></Pressable>
        <Pressable onPress={onCancel} style={s.chip} accessibilityRole="button"><Text style={s.chipText}>{t('Cancel')}</Text></Pressable>
        {onRemove ? <Pressable onPress={onRemove} style={s.chip} accessibilityRole="button"><Text style={[s.chipText, { color: C.up }]}>{t('Remove')}</Text></Pressable> : null}
      </View>
    </View>
  );
}

const s = themed(() => ({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  pick: { flex: 1, minHeight: 60, justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '700', color: C.text },
  small: { fontSize: 13, color: C.muted, lineHeight: 18, marginTop: 2 },
  edit: { minWidth: 52, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  editText: { fontSize: 14, fontWeight: '600', color: C.primary },
  add: { minHeight: 52, justifyContent: 'center' },
  label: { fontSize: 13, color: C.muted, marginTop: 14, marginBottom: 4, fontWeight: '400' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: R.pill, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 14, fontWeight: '600', color: C.text },
  two: { flexDirection: 'row', gap: 10 },
  input: {
    borderWidth: 1, borderColor: C.faint, borderRadius: R.md, paddingHorizontal: 10, minHeight: 44,
    fontSize: 16, color: C.text, backgroundColor: C.bg,
  },
  bad: { fontSize: 13, color: C.up, marginTop: 8 },
}));
