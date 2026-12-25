import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { locate, Spot } from '../lib/location';
import { placeName } from '../lib/names';
import { PlacesFile, searchPlaces } from '../lib/places';
import type { RecentPlace } from '../lib/prefs';
import { t } from '../i18n';
import { C, R, themed } from '../theme';

const MAX = 12;

type Picked = { code: string; name: string };

/** GPS button + recent places + city search. Used on first run and from the location chip. */
export function LocationPicker({ places, onPick, recent = [] }: {
  places: PlacesFile; onPick: (s: Spot, place?: Picked) => void; recent?: RecentPlace[];
}) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const results = searchPlaces(places, q, MAX);

  const useGps = async () => {
    setBusy(true);
    setErr(null);
    try {
      onPick(await locate());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Pressable onPress={useGps} style={({ pressed }) => [s.gps, pressed && { opacity: 0.85 }]}
        accessibilityRole="button" accessibilityLabel={t('Use my location')} aria-busy={busy} disabled={busy}>
        {busy ? <ActivityIndicator color={C.onPrimary} /> : <Text style={s.gpsText}>📍  {t('Use my location')}</Text>}
      </Pressable>
      {err ? <Text style={s.err} role="alert">{err} {t('You can search for your city instead.')}</Text> : null}
      {recent.length ? (
        <View style={s.recent}>
          {recent.map((r) => (
            <Pressable key={r.code} onPress={() => onPick({ lat: r.lat, lng: r.lng, via: 'pick' }, r)} style={s.recentChip}
              accessibilityRole="button" accessibilityLabel={t('Use {place}', { place: r.name })}>
              <Text style={s.recentText}>🕘 {r.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={s.or}>{t('or choose your city / town')}</Text>
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder={t('e.g. Quezon City, Cebu, Tagum')}
        placeholderTextColor={C.faint}
        style={s.input}
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel={t('Search city or town')}
      />
      <View aria-live="polite">
        {q.trim().length > 1 ? (
          <Text style={s.found}>
            {results.length ? t('{n} found', { n: results.length < MAX ? results.length : `${MAX}+` }) : t('No city or town matches “{q}”.', { q })}
          </Text>
        ) : null}
      </View>
      {results.map((p) => (
        <Pressable key={p.code} onPress={() => onPick({ lat: p.lat, lng: p.lng, via: 'pick' }, { code: p.code, name: placeName(p, places, { short: true }) })}
          style={({ pressed }) => [s.result, pressed && { backgroundColor: C.bg }]} accessibilityRole="button">
          <Text style={s.resultText}>{placeName(p, places)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const s = themed(() => ({
  gps: { backgroundColor: C.primary, borderRadius: R.lg, paddingVertical: 14, alignItems: 'center' },
  gpsText: { color: C.onPrimary, fontSize: 16, fontWeight: '700' },
  err: { color: C.up, fontSize: 13, marginTop: 8 },
  recent: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  recentChip: { borderRadius: R.pill, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', backgroundColor: C.card },
  recentText: { fontSize: 13, color: C.text, fontWeight: '600' },
  or: { color: C.muted, fontSize: 13, textAlign: 'center', marginVertical: 14 },
  input: {
    borderWidth: 1, borderColor: C.faint, borderRadius: R.lg, paddingHorizontal: 14, minHeight: 48,
    fontSize: 16, color: C.text, backgroundColor: C.card,
  },
  found: { color: C.muted, fontSize: 13, marginTop: 8 },
  result: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  resultText: { fontSize: 15, color: C.text },
}));
