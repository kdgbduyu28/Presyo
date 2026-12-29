import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { BASKET_ITEMS, BasketLine, priceAt } from '../lib/basket';
import type { LatestFile, Market } from '../lib/data';
import { manilaDate, parseAmount, peso, pesoRange, periodLabel, rangeLabel, UNIT_LABEL } from '../lib/format';
import { FUEL_LABEL } from '../lib/fuel';
import { MapSaved, NOTHING_SAVED, Vehicle, withFill, withoutReport, withReport } from '../lib/garage';
import { heading, linkTo, pressedButton } from '../lib/a11y';
import { usePrefs } from '../lib/prefs';
import { estimate, Shop, ShopFile, shopPrice } from '../lib/shops';
import { t } from '../i18n';
import { itemName } from '../i18n/items';
import { C, R, themed } from '../theme';
import { Notice } from './bits';

/** catalog key of the only LPG size DOE reports */
export const LPG = 'lpg_11kg';

const label = (key: string) => t(key === LPG ? 'LPG, 11 kg tank' : FUEL_LABEL[key]);
const today = () => manilaDate(new Date().toISOString());

/** Is this a price for that product? Catches a slipped decimal point ("6740") without a table to maintain. */
function plausible(p: number, key: string, guess: number | null): boolean {
  const near = guess ?? (key === LPG ? 1000 : 70);
  return p > near * 0.4 && p < near * 2.5;
}

/** A fuel station or LPG shop: its prices, what your fill costs there, and saving what you saw. */
export function ShopDetail({ shop, where, km, product, areas, cities, average, liters, vehicle, saved, onSave, onFav }: {
  shop: Shop; where: string; km: number; product: string; areas: ShopFile['areas']; cities: Map<string, string>;
  average: number | null; liters: number; vehicle: Vehicle & { saved: boolean }; saved: MapSaved;
  onSave: (next: (s: MapSaved) => MapSaved) => void; onFav: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const fuel = product !== LPG;
  const unit = fuel ? '/L' : '';
  const now = shopPrice(shop, product, areas, saved.reports);
  const area = shop.area ? areas[shop.area] : undefined;
  const change = (f: (s: MapSaved) => MapSaved) => onSave((s) => f({ ...NOTHING_SAVED, ...s }));
  const save = (key: string, p: number) => {
    change((s) => withReport(s, shop.id, key, p, today()));
    setEditing(null);
    setDone(t('Saved on this phone.'));
  };
  const keys = (fuel ? Object.keys(FUEL_LABEL) : [LPG]).filter((k) => k === product || shopPrice(shop, k, areas, saved.reports));
  const mine = saved.fills.filter((f) => f.place === shop.id).slice(-3).reverse();
  const fav = saved.fav.includes(shop.id);
  const diff = now && average != null ? (now.price - average) * (fuel ? liters : 1) : null;

  return (
    <View style={{ paddingBottom: 16 }}>
      <Text style={s.where}>{[where, `${km < 10 ? km.toFixed(1) : Math.round(km)} km`].filter(Boolean).join(' · ')}</Text>

      <View style={s.buttons}>
        <Pressable {...linkTo(`https://www.google.com/maps/dir/?api=1&destination=${shop.lat},${shop.lng}`)} style={s.button}>
          <Text style={s.buttonText}>➤ {t('Directions')}</Text>
        </Pressable>
        <Pressable onPress={onFav} style={[s.button, fav && s.favOn]} {...pressedButton(fav)}>
          <Text style={[s.buttonText, fav && { color: C.onPrimary }]}>{fav ? '★' : '☆'} {t('Favourite')}</Text>
        </Pressable>
        {fuel ? (
          <Pressable onPress={() => {
            setFilling((x) => !x);
            setDone(null);
          }} style={s.button} accessibilityRole="button" aria-expanded={filling}>
            <Text style={s.buttonText}>⛽ {t('I filled up here')}</Text>
          </Pressable>
        ) : null}
      </View>

      {filling ? (
        <FillUp price={now?.price ?? null} liters={liters} product={product} onCancel={() => setFilling(false)}
          onSave={(l, p) => {
            change((x) => withFill(x, product, { place: shop.id, name: shop.name, at: today(), liters: l, price: p, vehicle: vehicle.id || null }));
            setFilling(false);
            setDone(t('Fill-up saved: {liters} L for {price}.', { liters: l, price: peso(l * p) }));
          }} />
      ) : null}
      <View aria-live="polite">{done ? <Text style={s.done}>✓ {done}</Text> : null}</View>

      {editing !== product && now?.kind !== 'mine' ? (
        <View style={s.ask}>
          <Text style={s.askTop}>{t('Know the price here?')}</Text>
          <Text style={s.askPrice}>{label(product)}{now ? ` · ~${peso(now.price)}` : ''}</Text>
          <Text style={s.small}>
            {now ? t('This is only an estimate. Your answer is saved on this phone and used here for 10 days.')
              : t('There is no estimate for this place. A price you save stays on this phone.')}
          </Text>
          <View style={s.buttons}>
            {now ? (
              <Pressable onPress={() => save(product, now.price)} style={[s.button, s.main]} accessibilityRole="button">
                <Text style={[s.buttonText, { color: C.onPrimary }]}>✓ {t('Yes, that is right')}</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setEditing(product)} style={s.button} accessibilityRole="button">
              <Text style={s.buttonText}>{now ? t('It is different') : t('Add the price')}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {editing === product ? <PriceEntry product={product} guess={now?.price ?? null} onCancel={() => setEditing(null)} onSave={(p) => save(product, p)} /> : null}

      {now && diff != null ? (
        <View style={s.fill}>
          <Text style={s.fillTop}>{label(product)}{fuel ? ` · ${t('{liters} L fill', { liters })}` : ''}</Text>
          <Text style={s.fillTotal}>{now.kind === 'estimate' ? '~' : ''}{peso(now.price * (fuel ? liters : 1))}</Text>
          <Text style={[s.fillDiff, { color: Math.abs(diff) < 0.5 ? C.muted : diff > 0 ? C.up : C.down }]}>
            {Math.abs(diff) < 0.5 ? t('About the same as the average nearby')
              : diff > 0 ? t('▲ {amount} more than the average nearby', { amount: peso(diff) })
                : t('▼ {amount} less than the average nearby', { amount: peso(-diff) })}
          </Text>
          <Text style={s.small}>{t('Average nearby: {price}', { price: `${peso(average!)}${unit}` })}</Text>
        </View>
      ) : null}

      <Text style={s.h3} {...heading(3)}>{t('Prices')}</Text>
      {keys.map((k) => {
        const p = shopPrice(shop, k, areas, saved.reports);
        const guess = estimate(shop, k, areas);
        const yours = saved.reports[shop.id]?.[k];
        return (
          <View key={k} style={s.line}>
            <View style={s.price}>
              <View style={{ flex: 1 }}>
                <Text style={s.name}>{label(k)}</Text>
                <Text style={s.small}>
                  {p?.kind === 'mine' ? t('Saved by you, {date}', { date: periodLabel(p.at) })
                    : p ? `${t('DOE estimate')}${p.range ? `, ${pesoRange(...p.range)}` : ''}` : t('no price yet')}
                </Text>
                {p?.old ? <Text style={[s.small, { color: C.warn }]}>{t('Out of date: prices change every Tuesday.')}</Text> : null}
                {p?.kind === 'estimate' && yours ? <Text style={s.small}>{t('You saved {price} on {date}.', { price: peso(yours.p), date: periodLabel(yours.at) })}</Text> : null}
              </View>
              <Text style={s.amount}>{p ? `${p.kind === 'estimate' ? '~' : ''}${peso(p.price)}` : '—'}</Text>
            </View>
            {editing === k && k !== product ? <PriceEntry product={k} guess={guess?.price ?? null} onCancel={() => setEditing(null)} onSave={(v) => save(k, v)} /> : (
              <View style={s.links}>
                <Pressable onPress={() => {
                  setEditing(k);
                  setDone(null);
                }} style={s.link} accessibilityRole="button" accessibilityLabel={`${t('Update price')}: ${label(k)}`}>
                  <Text style={s.linkText}>{t('Update price')}</Text>
                </Pressable>
                {yours ? (
                  <Pressable onPress={() => change((x) => withoutReport(x, shop.id, k))} style={s.link} accessibilityRole="button"
                    accessibilityLabel={`${t('Remove mine')}: ${label(k)}`}>
                    <Text style={s.linkText}>{t('Remove mine')}</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>
        );
      })}
      {area ? (
        <Text style={s.source}>
          {fuel ? t('Estimates: DOE pump prices for {brand} in {area}, {dates}.', { brand: brandText(shop), area: cities.get(shop.area!) ?? '', dates: rangeLabel(area.start, area.end) })
            : t('Estimates: DOE LPG prices in {area}, {month}.', { area: cities.get(shop.area!) ?? '', month: periodLabel(area.start.slice(0, 7)) })}
          {area.to ? ` ${t('Includes the price changes announced since, up to {date}.', { date: periodLabel(area.to) })}` : ''}
        </Text>
      ) : null}

      {mine.length ? (
        <>
          <Text style={s.h3} {...heading(3)}>{t('Your fill-ups here')}</Text>
          {mine.map((f, i) => (
            <View key={i} style={[s.line, s.price]}>
              <Text style={s.name}>{periodLabel(f.at)}</Text>
              <Text style={s.small}>{f.liters} L × {peso(f.price)}</Text>
              <Text style={s.amount}>{peso(f.liters * f.price)}</Text>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

const brandText = (shop: Shop) => (shop.brand === 'Independent' ? t('independent stations') : shop.name);

function PriceEntry({ product, guess, onSave, onCancel }: { product: string; guess: number | null; onSave: (p: number) => void; onCancel: () => void }) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const submit = () => {
    const p = parseAmount(text);
    if (p == null || !plausible(p, product, guess)) return setBad(true);
    onSave(Math.round(p * 100) / 100);
  };
  const what = product === LPG ? t('Price per tank') : t('Price per liter');
  return (
    <View style={s.form}>
      <Text style={s.fieldLabel}>{label(product)} · {what}</Text>
      <View style={s.formRow}>
        <TextInput value={text} onChangeText={(v) => {
          setText(v);
          setBad(false);
        }} placeholder={guess ? guess.toFixed(2) : ''} placeholderTextColor={C.faint} keyboardType="decimal-pad" autoFocus style={[s.input, { flex: 1 }]}
          accessibilityLabel={what} aria-invalid={bad} onSubmitEditing={submit} />
        <Pressable onPress={submit} style={[s.button, s.main]} accessibilityRole="button"><Text style={[s.buttonText, { color: C.onPrimary }]}>{t('Save')}</Text></Pressable>
        <Pressable onPress={onCancel} style={s.button} accessibilityRole="button"><Text style={s.buttonText}>{t('Cancel')}</Text></Pressable>
      </View>
      {bad ? <Text style={s.bad} role="alert">{t('That doesn’t look like a price for this. Check the number.')}</Text> : null}
    </View>
  );
}

function FillUp({ price, liters, product, onSave, onCancel }: {
  price: number | null; liters: number; product: string; onSave: (liters: number, price: number) => void; onCancel: () => void;
}) {
  const [l, setL] = useState(String(liters));
  const [p, setP] = useState(price ? price.toFixed(2) : '');
  const [bad, setBad] = useState(false);
  const [vl, vp] = [parseAmount(l), parseAmount(p)];
  const submit = () => {
    if (!vl || vl > 500 || !vp || !plausible(vp, product, price)) return setBad(true);
    onSave(Math.round(vl * 100) / 100, Math.round(vp * 100) / 100);
  };
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setBad(false);
  };
  return (
    <View style={s.form}>
      <Text style={s.askTop}>{label(product)}</Text>
      <View style={s.formRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.fieldLabel}>{t('Liters')}</Text>
          <TextInput value={l} onChangeText={edit(setL)} keyboardType="decimal-pad" style={s.input} accessibilityLabel={t('Liters')} selectTextOnFocus />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.fieldLabel}>{t('Price per liter')}</Text>
          <TextInput value={p} onChangeText={edit(setP)} keyboardType="decimal-pad" style={s.input} accessibilityLabel={t('Price per liter')} selectTextOnFocus />
        </View>
      </View>
      <Text style={s.fillTotal} aria-live="polite">{vl && vp ? peso(vl * vp) : '—'}</Text>
      {bad ? <Text style={s.bad} role="alert">{t('Check the liters and the price.')}</Text> : null}
      <View style={s.buttons}>
        <Pressable onPress={submit} style={[s.button, s.main]} accessibilityRole="button"><Text style={[s.buttonText, { color: C.onPrimary }]}>{t('Save fill-up')}</Text></Pressable>
        <Pressable onPress={onCancel} style={s.button} accessibilityRole="button"><Text style={s.buttonText}>{t('Cancel')}</Text></Pressable>
      </View>
      <Text style={s.small}>{t('Saved on this phone only. It also updates the price here.')}</Text>
    </View>
  );
}

/** A DA market: what it charged for every tracked item on the latest report, and your list there. */
export function MarketDetail({ market, where, km, latest, lines, highlight }: {
  market: Market; where: string; km: number; latest: LatestFile; lines: BasketLine[]; highlight?: string;
}) {
  const { prefs } = usePrefs();
  const priced = BASKET_ITEMS.map((b) => ({ ...b, p: priceAt(latest.items, b.key, market.id, prefs.origin) }))
    .filter((b) => b.p != null)
    .sort((a, b) => Number(b.key === highlight) - Number(a.key === highlight));
  const byKey = new Map(priced.map((b) => [b.key, b.p as number]));
  const total = lines.reduce((sum, l) => sum + (byKey.get(l.key) ?? 0) * l.qty, 0);
  const missing = lines.filter((l) => !byKey.has(l.key)).length;
  return (
    <View style={{ paddingBottom: 16 }}>
      <Text style={s.where}>{where} · {market.approx ? t('location approx.') : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`}</Text>
      <View style={s.buttons}>
        <Pressable {...linkTo(`https://www.google.com/maps/dir/?api=1&destination=${market.lat},${market.lng}`)} style={s.button}>
          <Text style={s.buttonText}>➤ {t('Directions')}</Text>
        </Pressable>
      </View>
      {market.approx ? <Notice>{t('The exact spot of this market is unknown; the pin is at the centre of its city.')}</Notice> : null}
      {total > 0 ? (
        <View style={s.fill}>
          <Text style={s.fillTop}>{t('Your Basket list here')}</Text>
          <Text style={s.fillTotal}>{peso(total)}</Text>
          {missing ? <Text style={s.small}>{t('Items without a price here: {n}', { n: missing })}</Text> : null}
        </View>
      ) : null}
      <Text style={s.h3} {...heading(3)}>{t('Prices')} · {periodLabel(latest.date)}</Text>
      {priced.map((b) => (
        <View key={b.key} style={[s.line, s.price]}>
          <Text style={[s.name, { flex: 1 }, b.key === highlight && { fontWeight: '800' }]}>{itemName(b.label)}</Text>
          <Text style={s.amount}>{peso(b.p as number)}<Text style={s.small}>{UNIT_LABEL[b.unit]}</Text></Text>
        </View>
      ))}
      <Text style={s.source}>{t('DA Bantay Presyo daily monitoring')}</Text>
    </View>
  );
}

const s = themed(() => ({
  where: { fontSize: 14, color: C.muted, marginBottom: 10 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  button: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: R.pill, borderWidth: 1, borderColor: C.line, backgroundColor: C.card,
  },
  main: { backgroundColor: C.primary, borderColor: C.primary },
  favOn: { backgroundColor: C.star, borderColor: C.star },
  buttonText: { fontSize: 14, fontWeight: '600', color: C.text },
  done: { fontSize: 14, fontWeight: '600', color: C.down, marginTop: 10 },
  ask: { marginTop: 14, padding: 14, borderRadius: R.xl, borderWidth: 1.5, borderColor: C.primary, backgroundColor: C.card },
  askTop: { fontSize: 13, color: C.muted, fontWeight: '600' },
  askPrice: { fontSize: 19, fontWeight: '800', color: C.text, marginTop: 2, marginBottom: 4 },
  small: { fontSize: 13, color: C.muted, lineHeight: 18 },
  fill: { marginTop: 14, padding: 14, borderRadius: R.xl, backgroundColor: C.bg },
  fillTop: { fontSize: 14, color: C.muted, fontWeight: '600' },
  fillTotal: { fontSize: 28, fontWeight: '800', color: C.text, marginTop: 2, fontVariant: ['tabular-nums'] },
  fillDiff: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  h3: { fontSize: 15, fontWeight: '700', color: C.text, marginTop: 20, marginBottom: 4 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line, paddingVertical: 8 },
  price: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { fontSize: 15, color: C.text },
  amount: { fontSize: 16, fontWeight: '700', color: C.text, fontVariant: ['tabular-nums'] },
  links: { flexDirection: 'row', gap: 16 },
  link: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  linkText: { fontSize: 13, fontWeight: '600', color: C.primary },
  source: { fontSize: 12, color: C.faint, marginTop: 10, lineHeight: 17 },
  form: { marginTop: 12, padding: 14, borderRadius: R.xl, backgroundColor: C.bg, gap: 6 },
  formRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
  fieldLabel: { fontSize: 13, color: C.muted },
  input: {
    borderWidth: 1, borderColor: C.faint, borderRadius: R.md, paddingHorizontal: 10, minHeight: 44, minWidth: 0,
    fontSize: 16, color: C.text, backgroundColor: C.card, width: '100%',
  },
  bad: { fontSize: 13, color: C.up },
}));
