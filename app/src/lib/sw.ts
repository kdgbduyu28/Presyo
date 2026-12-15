import { Platform } from 'react-native';

/** Offline support for the deployed site (public/sw.js). Skipped in development, where it would cache stale bundles. */
export function registerServiceWorker() {
  if (Platform.OS !== 'web' || __DEV__ || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
