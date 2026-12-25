import { Stack, usePathname } from 'expo-router';
import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Platform, Pressable, Text, useColorScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SheetProvider } from '../components/Sheet';
import { heading } from '../lib/a11y';
import { setLang, t } from '../i18n';
import { installErrorReporting, reportError } from '../lib/report';
import { refreshOnReturn } from '../lib/data';
import { registerServiceWorker } from '../lib/sw';
import { PrefsProvider, usePrefs } from '../lib/prefs';
import { PushProvider } from '../lib/push';
import { WatchProvider } from '../lib/watch';
import { C, setScheme } from '../theme';

installErrorReporting();

export default function RootLayout() {
  useEffect(registerServiceWorker, []);
  useEffect(refreshOnReturn, []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PrefsProvider>
          <PushProvider>
            <ThemedRoot />
          </PushProvider>
        </PrefsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Picks light/dark (setting or phone) and the language, then remounts the app
 *  under them: styles and labels are read when rendered, so a remount repaints all. */
function ThemedRoot() {
  const { prefs, ready, epoch } = usePrefs();
  const system = useColorScheme();
  const scheme = prefs.theme === 'system' ? (system === 'dark' ? 'dark' : 'light') : prefs.theme;
  setScheme(scheme);
  setLang(prefs.lang);
  useEffect(() => {
    if (Platform.OS === 'web') document.documentElement.lang = prefs.lang;
  }, [prefs.lang]);
  // expo-router leaves the page title alone, so it is set here.
  const pathname = usePathname();
  useEffect(() => {
    if (Platform.OS === 'web') document.title = pathname === '/settings' ? `${t('Settings')} · Presyo` : 'Presyo';
  }, [pathname, prefs.lang]);
  if (!ready) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <View key={`${scheme}-${prefs.lang}-${epoch}`} style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <WatchProvider>
        <SheetProvider>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
          </Stack>
        </SheetProvider>
      </WatchProvider>
    </View>
  );
}

/** Shown instead of the app when a screen throws while rendering. Uses the palette and
 *  language the layout last set, since the providers above it are gone at this point. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => reportError(error), [error]);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: C.bg }}>
      <Text {...heading(1)} style={{ fontSize: 20, fontWeight: '700', color: C.text, textAlign: 'center' }}>
        {t('Something went wrong')}
      </Text>
      <Text style={{ marginTop: 8, fontSize: 15, color: C.muted, textAlign: 'center', maxWidth: 360 }}>
        {t('This screen hit an error. Try again, and if it keeps happening, restart the app.')}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void retry()}
        style={({ pressed }) => ({ marginTop: 20, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 999, backgroundColor: C.primary, opacity: pressed ? 0.85 : 1 })}
      >
        <Text style={{ color: C.onPrimary, fontSize: 16, fontWeight: '600' }}>{t('Retry')}</Text>
      </Pressable>
    </View>
  );
}
