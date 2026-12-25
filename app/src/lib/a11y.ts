// Accessibility props that work on the web too: react-native-web drops accessibilityState
// and accessibilityHint, so states are also given as aria-* props.

import { useEffect, useRef } from 'react';
import { Linking, Platform, View } from 'react-native';

const web = Platform.OS === 'web';

export const heading = (level: 1 | 2 | 3) => ({ accessibilityRole: 'header' as const, 'aria-level': level });

/** A button that is on or off, or one choice out of a group. */
export const pressedButton = (on: boolean) => ({
  accessibilityRole: 'button' as const, 'aria-pressed': on, accessibilityState: { selected: on },
});

/** A button in a menu of screens; `on` marks the one showing. */
export const navButton = (on: boolean) => ({
  accessibilityRole: 'button' as const, 'aria-current': on ? 'page' : undefined, accessibilityState: { selected: on },
});

/** A link out of the app: a real <a href> on the web, so it works with Enter and "open in new tab". */
export const linkTo = (url: string) => (web
  ? {
    accessibilityRole: 'link' as const, href: url,
    hrefAttrs: url.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : undefined,
  }
  : { accessibilityRole: 'link' as const, onPress: () => { Linking.openURL(url).catch(() => {}); } });

type KeyEvent = { key: string; repeat: boolean; preventDefault: () => void };

/** Key handlers for the web by key name; nothing elsewhere. A held key counts once unless `held`. */
export function onKeys(keys: Record<string, () => void>, { held = false } = {}): object {
  if (!web) return {};
  return {
    onKeyDown: (e: KeyEvent) => {
      if (!Object.hasOwn(keys, e.key)) return;
      e.preventDefault(); // Space and the arrows would scroll the page
      if (held || !e.repeat) keys[e.key]();
    },
  };
}

/** Hides what is behind an open dialog from the keyboard and screen readers. */
export const behindDialog = (open: boolean): object => (web
  ? { inert: open }
  : { accessibilityElementsHidden: open, importantForAccessibility: open ? 'no-hide-descendants' : 'auto' });

/** Web: moves the keyboard to this control when it appears (a new screen or a dialog). */
export function useFocusOnMount() {
  const ref = useRef<View>(null);
  useEffect(() => {
    if (web) ref.current?.focus();
  }, []);
  return ref;
}
