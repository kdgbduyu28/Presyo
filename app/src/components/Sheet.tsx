import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { SlideInDown, SlideInRight, SlideOutDown, SlideOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '../i18n';
import { behindDialog, heading, useFocusOnMount } from '../lib/a11y';
import { C, MAX_WIDTH, themed, WIDE } from '../theme';

type Open = { title?: string; body: ReactNode; onClose?: () => void } | null;
const Ctx = createContext<(s: Open) => void>(() => {});

/** Renders the one open sheet above the whole screen. Sheets are opened from
 *  inside scroll views, so drawing them in place would clip them. */
export function SheetProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open>(null);
  // Web: the control that opened the sheet gets the keyboard back when it closes.
  const opener = useRef<HTMLElement | null>(null);
  const show = useCallback((next: Open) => {
    if (next && Platform.OS === 'web') opener.current ??= document.activeElement as HTMLElement | null;
    setOpen(next);
  }, []);
  const close = useCallback(() => {
    open?.onClose?.();
    setOpen(null);
  }, [open]);
  const isOpen = open != null;
  useEffect(() => {
    if (isOpen || !opener.current) return;
    if (opener.current.isConnected) opener.current.focus();
    opener.current = null;
  }, [isOpen]);
  return (
    <Ctx.Provider value={show}>
      <View style={{ flex: 1 }} {...behindDialog(isOpen)}>{children}</View>
      {open ? <Panel title={open.title} onClose={close}>{open.body}</Panel> : null}
    </Ctx.Provider>
  );
}

/** Declarative sheet: shows `children` at the root while `open` is true. */
export function Sheet({ open, onClose, title, children }: {
  open: boolean; onClose: () => void; title?: string; children: ReactNode;
}) {
  const show = useContext(Ctx);
  const body = useMemo(() => children, [children]);
  // Only the sheet that is showing may clear the panel: a closed sheet
  // elsewhere on screen re-runs this effect on every render of its parent.
  const shown = useRef(false);
  useEffect(() => {
    if (open) {
      show({ title, body, onClose });
      shown.current = true;
    } else if (shown.current) {
      show(null);
      shown.current = false;
    }
  }, [open, title, body, onClose, show]);
  useEffect(() => () => {
    if (shown.current) show(null);
  }, [show]);
  return null;
}

function Panel({ title, onClose, children }: { title?: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE;
  // The dialog itself takes focus: what is inside stays hidden until the slide-in starts.
  const dialog = useFocusOnMount();

  // Esc closes the sheet on the web.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    // capture phase: focused pressables handle key events themselves
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={[s.backdrop, wide && s.backdropWide]}>
        {/* a big target for touch and mouse; everyone else has ✕ and Esc */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} tabIndex={-1} aria-hidden />
      </View>
      {/* Phones: bottom sheet. Wide screens: side panel next to the list. */}
      <KeyboardAvoidingView behavior="padding" style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <View ref={dialog} style={[s.dock, wide && s.dockWide]} pointerEvents="box-none"
        role="dialog" aria-modal aria-label={title} tabIndex={-1}>
        <Animated.View
          entering={wide ? SlideInRight.duration(220) : SlideInDown.duration(240)}
          exiting={wide ? SlideOutRight.duration(160) : SlideOutDown.duration(180)}
          style={[wide ? s.side : s.panel, { paddingBottom: Math.max(insets.bottom, 12), paddingTop: wide ? insets.top : 0 }]}
        >
          <View style={s.head}>
            <Text style={s.title} numberOfLines={2} {...heading(2)}>{title}</Text>
            <Pressable onPress={onClose} style={s.closeButton} accessibilityRole="button" accessibilityLabel={t('Close')}>
              <Text style={s.close}>✕</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={s.body} tabIndex={0} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </Animated.View>
      </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = themed(() => ({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: C.overlay },
  backdropWide: { backgroundColor: 'rgba(0,0,0,0.25)' },
  dock: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', outlineWidth: 0 },
  dockWide: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'stretch' },
  side: {
    width: 460,
    height: '100%',
    backgroundColor: C.card,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: C.line,
  },
  panel: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    maxHeight: '88%',
    backgroundColor: C.card,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  head: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingLeft: 16, paddingRight: 6, paddingTop: 8, paddingBottom: 2,
  },
  title: { flex: 1, fontSize: 18, fontWeight: '700', color: C.text },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  close: { fontSize: 18, color: C.muted },
  body: { paddingHorizontal: 16, paddingBottom: 8 },
}));
