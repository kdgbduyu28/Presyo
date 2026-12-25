import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { parseAmount, peso } from '../lib/format';
import { usePrefs } from '../lib/prefs';
import { usePush } from '../lib/push';
import { useWatch } from '../lib/watch';
import { t } from '../i18n';
import { C, R, themed } from '../theme';
import { PushOffer } from './PushAlerts';

/** "Tell me when it's ₱X or less": a target kept on this device. Today shows
 *  a banner once the price meets it (checked whenever the app opens). A push
 *  notification with the app closed is a separate opt-in (PushAlerts). Setting
 *  a target also stars the item. */
export function AlertControl({ id, current, unit, follows }: {
  id: string;
  /** the price the alert watches, which can differ from the one on screen */
  current: number | null;
  unit?: string;
  /** item whose area average the alert watches, when that isn't the price on screen */
  follows?: string;
}) {
  const { prefs, set } = usePrefs();
  const watch = useWatch();
  const push = usePush();
  const target = prefs.alerts[id];
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const per = unit ? ` ${unit}` : '';

  const save = () => {
    const v = parseAmount(draft);
    setInvalid(v == null);
    if (v == null) return;
    set((p) => ({ alerts: { ...p.alerts, [id]: v } }));
    if (!watch.has(id)) watch.toggle(id);
    setEditing(false);
  };
  const remove = () => {
    set((p) => {
      const next = { ...p.alerts };
      delete next[id];
      return { alerts: next };
    });
    setEditing(false);
  };

  const start = (text: string) => {
    setDraft(text);
    setInvalid(false);
    setEditing(true);
  };
  const note = follows ? <Text style={s.hint}>{t('This alert follows the area average of {item}, now {price}.', { item: follows, price: current != null ? `${peso(current)}${per}` : '—' })}</Text> : null;

  if (target != null && !editing) {
    const met = current != null && current <= target;
    return (
      <View style={[s.box, met && { borderColor: C.down, backgroundColor: C.downBg }]}>
        <Text style={s.text}>
          🔔 {met ? t('Target reached:') : t('Alert at')} <Text style={s.bold}>{peso(target)}{per}</Text>
          {' '}{met ? t('— it’s at or below your price now.')
            : push.status === 'on' ? t('or less. You’ll get a notification when it drops there.')
              : t('or less. Shows on Today when it drops there.')}
        </Text>
        <View style={s.actions}>
          <Pressable onPress={() => start(String(target))} style={s.linkButton} accessibilityRole="button">
            <Text style={s.link}>{t('Change')}</Text>
          </Pressable>
          <Pressable onPress={remove} style={s.linkButton} accessibilityRole="button">
            <Text style={s.link}>{t('Remove')}</Text>
          </Pressable>
        </View>
        {note}
        <PushOffer />
      </View>
    );
  }
  if (!editing) {
    return (
      <Pressable onPress={() => start(current ? String(current < 20 ? +(current * 0.95).toFixed(2) : Math.floor(current * 0.95)) : '')}
        style={s.add} accessibilityRole="button">
        <Text style={s.addText}>🔔 {t('Alert me when it drops')}</Text>
      </Pressable>
    );
  }
  return (
    <View style={s.box}>
      <Text style={s.text}>{t('Tell me when it’s at or below:')}</Text>
      <View style={s.row}>
        <Text style={s.peso}>₱</Text>
        <TextInput value={draft} onChangeText={setDraft} keyboardType="decimal-pad" style={s.input} autoFocus
          onSubmitEditing={save} accessibilityLabel={t('Target price in pesos')} selectTextOnFocus />
        <Pressable onPress={save} style={s.save} accessibilityRole="button">
          <Text style={s.saveText}>{t('Set alert')}</Text>
        </Pressable>
        <Pressable onPress={() => setEditing(false)} style={s.linkButton} accessibilityRole="button">
          <Text style={s.link}>{t('Cancel')}</Text>
        </Pressable>
      </View>
      {invalid ? <Text style={s.error} role="alert">{t('Type a price above zero, like 45 or 1,299.50.')}</Text> : null}
      {note}
      {current != null ? <Text style={s.hint}>{t('Now {price}', { price: `${peso(current)}${per}` })}</Text> : null}
    </View>
  );
}

const s = themed(() => ({
  add: { alignSelf: 'flex-start', borderWidth: 1, borderColor: C.line, borderRadius: R.pill, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  addText: { fontSize: 13, fontWeight: '600', color: C.text },
  box: { borderWidth: 1, borderColor: C.line, borderRadius: R.lg, padding: 12, gap: 8 },
  text: { fontSize: 13, color: C.text, lineHeight: 18 },
  bold: { fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 16 },
  linkButton: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  link: { fontSize: 13, fontWeight: '600', color: C.primary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  peso: { fontSize: 16, fontWeight: '700', color: C.text },
  input: {
    borderWidth: 1, borderColor: C.faint, borderRadius: R.md, paddingHorizontal: 10, minHeight: 44,
    fontSize: 16, color: C.text, backgroundColor: C.card, width: 120,
  },
  save: { backgroundColor: C.primary, borderRadius: R.pill, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
  saveText: { color: C.onPrimary, fontWeight: '700', fontSize: 13 },
  hint: { fontSize: 12, color: C.muted },
  error: { fontSize: 13, color: C.up },
}));
