import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { railFare, RailFile, RailTicket } from '../lib/bills';
import { useJson } from '../lib/data';
import { peso, periodLabel } from '../lib/format';
import { linkTo } from '../lib/a11y';
import { usePrefs } from '../lib/prefs';
import { t } from '../i18n';
import { C, themed } from '../theme';
import { Card, Chips, LoadFailed, Loading, Notice, SectionTitle, Toggle } from './bits';

const ticketName = (id: RailTicket['id']) => (
  id === 'stored' ? t('Beep card (stored value)') : id === 'single' ? t('Single journey ticket') : t('Beep card or single journey ticket'));
const dated = (iso: string) => `${periodLabel(iso)}, ${iso.slice(0, 4)}`;

/** LRT-1, LRT-2 and MRT-3 fares between two stations, from the operators' fare matrices. */
export function RailFares() {
  const file = useJson<RailFile>('rail.json');
  const { prefs, set } = usePrefs();
  const [lineId, setLineId] = useState('lrt1');
  const [trip, setTrip] = useState<{ from: number; to: number } | null>(null);

  if (file.loading) return <Loading />;
  if (!file.data) return <LoadFailed files={[file]} />;
  const f = file.data;
  const line = f.lines.find((l) => l.id === lineId) ?? f.lines[0];
  const { from, to } = trip ?? { from: 0, to: line.stations.length - 1 }; // end to end
  const stations = line.stations.map((name, i) => ({ id: String(i), label: name }));
  const discountPct = prefs.fareDiscount ? f.discount.pct : 0;
  const unrounded = !line.everyone && discountPct > 0 && line.tickets.some((k) => !k.round);

  return (
    <>
      <SectionTitle>{t('LRT and MRT')}</SectionTitle>
      <Chips label={t('Train line')} options={f.lines.map((l) => ({ id: l.id, label: l.name }))} value={line.id}
        onChange={(id) => { setLineId(id); setTrip(null); }} />
      {line.everyone ? (
        <Notice>
          {t('Everyone pays {n}% less on {line} since {date}. Students, senior citizens and PWDs pay the same fare.', { n: line.everyone.pct, line: line.name, date: dated(line.everyone.since) })}
        </Notice>
      ) : null}
      <Text style={s.label}>{t('From')}</Text>
      <Chips label={t('From station')} options={stations} value={String(from)} onChange={(v) => setTrip({ from: Number(v), to })} />
      <Text style={s.label}>{t('To')}</Text>
      <Chips label={t('To station')} options={stations} value={String(to)} onChange={(v) => setTrip({ from, to: Number(v) })} />
      <Card>
        {line.everyone ? null : (
          <View style={s.row}>
            <Text style={[s.rowSub, { flex: 1 }]}>{t(f.discount.who)} ({t('{n}% off', { n: f.discount.pct })})</Text>
            <Toggle label={t('Discounted train fare')} value={prefs.fareDiscount} onChange={(fareDiscount) => set({ fareDiscount })} />
          </View>
        )}
        <View aria-live="polite">
          {from === to ? (
            <View style={s.row}><Text style={s.rowSub}>{t('Pick two different stations.')}</Text></View>
          ) : line.tickets.map((ticket) => {
            const fare = railFare(line, ticket, from, to, discountPct);
            return (
              <View key={ticket.id} style={s.row}>
                <View style={{ flex: 1 }}>
                  <Text style={s.rowName}>{ticketName(ticket.id)}</Text>
                  <Text style={s.rowSub}>{line.stations[from]} → {line.stations[to]}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.rowPrice}>{fare ? peso(fare.pay) : '—'}</Text>
                  {fare && fare.pay !== fare.regular ? (
                    <Text style={s.rowSub}>{t('regular {amount}', { amount: peso(fare.regular) })}</Text>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      </Card>
      {unrounded ? (
        <Text style={s.source}>{t('Exactly half the regular fare: {operator} publishes no discounted fare matrix, so the station may round it.', { operator: line.operator })}</Text>
      ) : null}
      <Pressable {...linkTo(line.source)} style={s.link}>
        <Text style={s.linkText}>
          {line.effective
            ? t('{line} fare matrix by {operator}, effective {date} (last checked {checked})', { line: line.name, operator: line.operator, date: dated(line.effective), checked: periodLabel(f.checked) })
            : t('{line} fare matrix by {operator} (last checked {checked})', { line: line.name, operator: line.operator, checked: periodLabel(f.checked) })}
        </Text>
      </Pressable>
    </>
  );
}

const s = themed(() => ({
  label: { fontSize: 14, color: C.muted, marginHorizontal: 16, marginTop: 4 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line,
  },
  rowName: { fontSize: 15, fontWeight: '700', color: C.text },
  rowSub: { fontSize: 12, color: C.muted, marginTop: 1 },
  rowPrice: { fontSize: 17, fontWeight: '800', color: C.text, fontVariant: ['tabular-nums'] },
  source: { fontSize: 12, color: C.faint, marginHorizontal: 16, marginBottom: 8 },
  link: { minHeight: 44, justifyContent: 'center', marginHorizontal: 16, marginBottom: 16 },
  linkText: { fontSize: 13, fontWeight: '700', color: C.primary },
}));
