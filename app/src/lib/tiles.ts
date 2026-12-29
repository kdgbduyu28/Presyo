import { ImageURISource, Platform } from 'react-native';

/** OpenStreetMap turns away the default name of an Android app's downloads ("okhttp") and asks apps
 *  to say who they are: https://operations.osmfoundation.org/policies/tiles/ Browsers do so themselves. */
export const tileSource = (uri: string): ImageURISource =>
  (Platform.OS === 'web' ? { uri } : { uri, headers: { 'User-Agent': 'Presyo (+https://presyo.pages.dev)' } });
