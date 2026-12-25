import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { MAX_ALERTS } from '../lib/alerts';
import { usePrefs } from '../lib/prefs';
import { usePush } from '../lib/push';
import { t } from '../i18n';
import { C, R, themed } from '../theme';

/** Switch notifications for price alerts on or off, saying first what gets stored.
 *  Renders nothing where push isn't available or isn't set up on the server. */
export function PushAlerts() {
  const { status, busy, error, turnOn, turnOff } = usePush();
  const { prefs } = usePrefs();
  if (status === 'hidden') return null;
  if (status === 'install') {
    return (
      <Text style={s.text}>
        {t('On iPhone and iPad, notifications only work once Presyo is on your Home Screen: tap Share, then “Add to Home Screen”, and open it from there. Set your alerts again there, since it keeps its own list.')}
      </Text>
    );
  }
  if (status === 'blocked') {
    return <Text style={s.text}>{t('Notifications are blocked for Presyo. Allow them in your browser’s site settings, then reopen this page.')}</Text>;
  }
  return (
    <View style={s.box}>
      <Text style={s.text}>
        {status === 'on'
          ? t('On. You’ll get one notification when an item reaches your target, and another only if it goes above it and drops again.')
          : t('Get a notification when an item reaches your target, even with Presyo closed.')}
      </Text>
      <Text style={s.hint}>
        {t('What our server keeps while this is on: this browser’s push address, your alert items and targets, the province or city whose prices you follow, your local/imported choice and language. No name, email or exact location. Turning it off deletes all of it.')}
      </Text>
      {Object.keys(prefs.alerts).length > MAX_ALERTS ? (
        <Text style={s.hint}>{t('Notifications cover your {n} newest alerts.', { n: MAX_ALERTS })}</Text>
      ) : null}
      {error ? <Text style={s.error} role="alert">{t('That didn’t work. Check your connection and try again.')}</Text> : null}
      <Pressable onPress={() => (status === 'on' ? turnOff() : turnOn())} disabled={busy}
        style={[s.button, status === 'on' && s.buttonOff, busy && { opacity: 0.6 }]} accessibilityRole="button" aria-busy={busy}
        accessibilityLabel={status === 'on' ? t('Turn off and delete') : t('Turn on notifications')}>
        {busy ? <ActivityIndicator size="small" color={status === 'on' ? C.primary : C.onPrimary} /> : (
          <Text style={[s.buttonText, status === 'on' && { color: C.primary }]}>
            {status === 'on' ? t('Turn off and delete') : t('Turn on notifications')}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

/** Under an alert that is set: a link that opens the choice above. */
export function PushOffer() {
  const { status } = usePush();
  const [open, setOpen] = useState(false);
  if (open) return <PushAlerts />;
  if (status === 'hidden' || status === 'on') return null;
  return (
    <Pressable onPress={() => setOpen(true)} style={s.offer} accessibilityRole="button">
      <Text style={s.link}>{t('Also notify me when Presyo is closed')} ›</Text>
    </Pressable>
  );
}

const s = themed(() => ({
  box: { gap: 8 },
  text: { fontSize: 14, color: C.text, lineHeight: 20 },
  hint: { fontSize: 12, color: C.muted, lineHeight: 17 },
  error: { fontSize: 13, color: C.up },
  offer: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: 13, fontWeight: '600', color: C.primary },
  button: { alignSelf: 'flex-start', backgroundColor: C.primary, borderRadius: R.pill, borderWidth: 1, borderColor: C.primary, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  buttonOff: { backgroundColor: 'transparent' },
  buttonText: { color: C.onPrimary, fontWeight: '700', fontSize: 13 },
}));
