import { forwardRef, ReactNode, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Image, LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { t } from '../i18n';
import { linkTo, onKeys } from '../lib/a11y';
import { project, Pt, tilesFor, unproject, zoomFor } from '../lib/map';
import type { Tone } from '../lib/nearby';
import { LABEL_H, LABEL_UP, layoutPins } from '../lib/pins';
import { tileSource } from '../lib/tiles';
import { C, getScheme, R, themed } from '../theme';

export type MapPin = Pt & {
  id: string;
  /** shop or market name, written before the price */
  name: string;
  /** "₱67.40"; none = a plain dot */
  price?: string;
  tone: Tone | null;
  kind: 'real' | 'estimate' | 'mine';
  fav?: boolean;
};

export type SlippyMapRef = {
  /** Centre on a point; `km` to either side of it fits the width. */
  show: (at: Pt, km?: number) => void;
};

/** ▼ cheaper, ▲ pricier, ★ favourite. The symbol says it too, for people who can't tell the colours apart. */
export const toneMark = (p: Pick<MapPin, 'tone' | 'fav'>) => `${p.fav ? '★ ' : ''}${p.tone === 'low' ? '▼ ' : p.tone === 'high' ? '▲ ' : ''}`;
const nameOf = (p: MapPin) => (p.name.length > 14 ? `${p.name.slice(0, 13)}…` : p.name);
const priceOf = (p: MapPin) => `${p.kind === 'estimate' ? '~' : ''}${p.price}${p.kind === 'mine' ? ' ✓' : ''}`;
const labelWidth = (p: MapPin, named: boolean) => (p.price
  ? Math.ceil(24 + (toneMark(p).length + (named ? nameOf(p).length + 1 : 0)) * 6.3 + priceOf(p).length * 7.6) : 0);
/** Names are left out while so many places are in view that they would crowd each other out. */
const NAMED = { pins: 40, zoom: 15 };

const MIN_Z = 9;
const MAX_Z = 18;
/** the map is drawn this far past its edges and redrawn in steps of STEP, so a drag moves one view only */
const MARGIN = 256;
const STEP = 128;

type View2 = { z: number; x: number; y: number }; // centre, in world pixels at zoom z

/** OpenStreetMap that can be dragged, pinched, scrolled and driven with the keyboard, with price pins on it. */
export const SlippyMap = forwardRef<SlippyMapRef, {
  start: Pt; startKm: number; pins: MapPin[]; you: Pt | null; selected?: string | null;
  onPin: (id: string) => void;
  /** after the map came to rest */
  onRest: (centre: Pt) => void;
  /** keep the zoom buttons clear of what lies over the bottom of the map */
  bottom?: number;
  children?: ReactNode;
}>(function SlippyMap({ start, startKm, pins, you, selected, onPin, onRest, bottom = 0, children }, ref) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View2 | null>(null);
  const [pinch, setPinch] = useState<{ s: number; x: number; y: number } | null>(null);
  const now = useRef<View2 | null>(null);
  const sizeRef = useRef(size);
  const glide = useRef(0);
  const dragged = useRef(0);
  // a ref, not a variable: the worklets compiler gives each gesture callback its own copy of plain variables
  const from = useRef<View2 | null>(null);
  const box = useRef<View>(null);

  const move = useCallback((v: View2) => {
    const world = 256 * 2 ** v.z;
    now.current = { z: v.z, x: Math.min(world, Math.max(0, v.x)), y: Math.min(world, Math.max(0, v.y)) };
    setView(now.current);
  }, []);
  const rest = useCallback(() => {
    if (now.current) onRest(unproject(now.current.x, now.current.y, now.current.z));
  }, [onRest]);
  const stop = useCallback(() => cancelAnimationFrame(glide.current), []);
  useEffect(() => stop, [stop]);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    const h = Math.round(e.nativeEvent.layout.height);
    sizeRef.current = { w, h };
    setSize({ w, h });
    if (!now.current && w > 0) {
      const z = zoomFor(startKm, start.lat, w);
      move({ z, ...project(start.lat, start.lng, z) });
    }
  };

  useImperativeHandle(ref, () => ({
    show: (at, km) => {
      stop();
      const z = km ? zoomFor(km, at.lat, sizeRef.current.w || 400) : now.current?.z ?? 14;
      move({ z, ...project(at.lat, at.lng, z) });
      rest();
    },
  }), [move, rest, stop]);

  /** Zoom by whole levels, keeping the point at (px, py) in the view where it is. */
  const zoom = useCallback((by: number, px?: number, py?: number) => {
    const v = now.current;
    if (!v) return;
    stop();
    const z = Math.min(MAX_Z, Math.max(MIN_Z, v.z + by));
    const dx = (px ?? sizeRef.current.w / 2) - sizeRef.current.w / 2;
    const dy = (py ?? sizeRef.current.h / 2) - sizeRef.current.h / 2;
    const k = 2 ** (z - v.z);
    move({ z, x: (v.x + dx) * k - dx, y: (v.y + dy) * k - dy });
    rest();
  }, [move, rest, stop]);

  const nudge = (dx: number, dy: number) => {
    stop();
    if (now.current) move({ ...now.current, x: now.current.x + dx, y: now.current.y + dy });
    rest();
  };

  const gesture = useMemo(() => {
    const pan = Gesture.Pan().runOnJS(true).minDistance(6).averageTouches(true)
      .onStart(() => {
        stop();
        from.current = now.current;
      })
      .onUpdate((e) => {
        dragged.current = Date.now();
        const f = from.current;
        if (f && now.current?.z === f.z) move({ z: f.z, x: f.x - e.translationX, y: f.y - e.translationY });
      })
      .onEnd((e) => {
        dragged.current = Date.now();
        const calm = Platform.OS === 'web' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        let [vx, vy] = [e.velocityX / 60, e.velocityY / 60];
        if (calm || Math.hypot(vx, vy) < 3) return rest();
        // keep sliding for a moment, like other maps
        const slide = () => {
          if (!now.current || Math.hypot(vx, vy) < 0.5) return rest();
          move({ ...now.current, x: now.current.x - vx, y: now.current.y - vy });
          vx *= 0.92;
          vy *= 0.92;
          glide.current = requestAnimationFrame(slide);
        };
        glide.current = requestAnimationFrame(slide);
      });
    const two = Gesture.Pinch().runOnJS(true)
      .onUpdate((e) => {
        dragged.current = Date.now();
        setPinch({ s: Math.min(4, Math.max(0.25, e.scale)), x: e.focalX, y: e.focalY });
      })
      .onEnd((e) => {
        setPinch(null);
        zoom(Math.round(Math.log2(Math.min(4, Math.max(0.25, e.scale)))), e.focalX, e.focalY);
      })
      .onFinalize(() => setPinch(null));
    return Gesture.Simultaneous(pan, two);
  }, [move, rest, stop, zoom]);

  // Web: the wheel zooms at the pointer. React's own handler can't stop the page from scrolling.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = box.current as unknown as HTMLElement | null;
    if (!el) return;
    let sum = 0;
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.timeStamp - last < 160) return;
      sum += e.deltaY * (e.ctrlKey ? 6 : 1) * (e.deltaMode === 1 ? 30 : 1);
      if (Math.abs(sum) < 60) return;
      const r = el.getBoundingClientRect();
      zoom(sum < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top);
      sum = 0;
      last = e.timeStamp;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoom]);

  const { w, h } = size;
  const z = view?.z ?? 0;
  // Everything drawn is placed from this corner, which only changes in steps while the map moves.
  const left = view ? Math.floor((view.x - w / 2) / STEP) * STEP - MARGIN : 0;
  const top = view ? Math.floor((view.y - h / 2) / STEP) * STEP - MARGIN : 0;
  const spanW = w + MARGIN * 2 + STEP;
  const spanH = h + MARGIN * 2 + STEP;

  const tiles = useMemo(() => (z ? tilesFor({ z, left, top }, spanW, spanH) : []).map((tile) => (
    <Image key={tile.key} accessible={false} aria-hidden source={tileSource(tile.url)} style={[s.tile, { left: tile.x, top: tile.y }]} />
  )), [z, left, top, spanW, spanH]);

  const byId = useMemo(() => new Map(pins.map((p) => [p.id, p])), [pins]);
  const named = pins.length <= NAMED.pins || z >= NAMED.zoom;
  const laid = useMemo(() => (z ? layoutPins(pins.map((p) => ({ id: p.id, ...project(p.lat, p.lng, z), w: labelWidth(p, named) }))) : []),
    [pins, z, named]);
  const press = useRef({ onPin, zoom });
  press.current = { onPin, zoom };
  // The same places are in the list beside the map, so pins are left out for the keyboard and screen readers.
  const drawn = useMemo(() => laid
    .filter((p) => p.x > left - 80 && p.x < left + spanW + 80 && p.y > top - 20 && p.y < top + spanH + 60)
    .map((p) => {
      const at = { left: p.x - left, top: p.y - top };
      // letting go after a drag is not a press
      const tap = (then: () => void) => () => {
        if (Date.now() - dragged.current > 250) then();
      };
      if (p.type === 'group') {
        return (
          <Pressable key={p.id} tabIndex={-1} aria-hidden importantForAccessibility="no-hide-descendants" style={[s.group, at]}
            onPress={tap(() => {
              const v = now.current!;
              press.current.zoom(2, p.x - v.x + sizeRef.current.w / 2, p.y - v.y + sizeRef.current.h / 2);
            })}>
            <Text style={s.groupText}>{p.ids.length}</Text>
          </Pressable>
        );
      }
      const pin = byId.get(p.id)!;
      const open = tap(() => press.current.onPin(p.id));
      if (p.type === 'dot') {
        return (
          <Pressable key={p.id} tabIndex={-1} aria-hidden importantForAccessibility="no-hide-descendants" onPress={open} style={[s.dotHit, at]}>
            <View style={[s.dot, { backgroundColor: look(pin).back === C.card ? C.muted : look(pin).back }]} />
          </Pressable>
        );
      }
      const { back, ink } = look(pin);
      const width = labelWidth(pin, named);
      return (
        <Pressable key={p.id} tabIndex={-1} aria-hidden importantForAccessibility="no-hide-descendants" onPress={open}
          style={[s.pin, { left: at.left - width / 2, top: at.top - LABEL_UP - LABEL_H, width }, p.id === selected && s.pinOn]}>
          <View style={[s.label, { backgroundColor: back, borderColor: ink }, pin.kind === 'estimate' && { borderStyle: 'dashed' }]}>
            <Text style={[s.labelText, { color: ink }]} numberOfLines={1}>
              {toneMark(pin)}{named ? `${nameOf(pin)} ` : ''}<Text style={s.labelPrice}>{priceOf(pin)}</Text>
            </Text>
          </View>
          <View style={[s.tail, { borderTopColor: back === C.card ? C.text : back }]} />
        </Pressable>
      );
    }), [laid, left, top, spanW, spanH, byId, selected, named]);

  const me = you && z ? project(you.lat, you.lng, z) : null;
  const moveBy = view ? { x: left - (view.x - w / 2), y: top - (view.y - h / 2) } : { x: 0, y: 0 };
  const k = pinch?.s ?? 1;
  // while pinching, grow around the fingers
  const px = pinch ? (pinch.x - w / 2) * (1 - k) : 0;
  const py = pinch ? (pinch.y - h / 2) * (1 - k) : 0;

  return (
    <View style={s.fill} onLayout={onLayout}>
      <GestureDetector gesture={gesture}>
        <View ref={box} style={[StyleSheet.absoluteFill, s.map]} collapsable={false} tabIndex={0} role="group"
          aria-label={t('Map. Arrow keys move it, plus and minus zoom. The same places are in the list.')}
          {...onKeys({
            ArrowLeft: () => nudge(-80, 0), ArrowRight: () => nudge(80, 0), ArrowUp: () => nudge(0, -80), ArrowDown: () => nudge(0, 80),
            '+': () => zoom(1), '=': () => zoom(1), '-': () => zoom(-1),
          }, { held: true })}>
          {view ? (
            <View style={[StyleSheet.absoluteFill, { transform: [{ translateX: px }, { translateY: py }, { scale: k }] }]}>
              {/* full size: Android may not pass touches to what lies outside its parent */}
              <View style={[s.layer, { width: spanW, height: spanH, transform: [{ translateX: moveBy.x }, { translateY: moveBy.y }] }]}>
                <View style={tileStyle()}>{tiles}</View>
                {me ? (
                  <View pointerEvents="none" style={[s.halo, { left: me.x - left, top: me.y - top }]}><View style={s.you} /></View>
                ) : null}
                {drawn}
              </View>
            </View>
          ) : null}
        </View>
      </GestureDetector>
      <View style={[s.zoom, { bottom: bottom + 12 }]}>
        <Pressable onPress={() => zoom(1)} style={s.zoomBtn} accessibilityRole="button" accessibilityLabel={t('Zoom in')}>
          <Text style={s.zoomText}>+</Text>
        </Pressable>
        <View style={s.zoomLine} />
        <Pressable onPress={() => zoom(-1)} style={s.zoomBtn} accessibilityRole="button" accessibilityLabel={t('Zoom out')}>
          <Text style={s.zoomText}>−</Text>
        </Pressable>
      </View>
      <Text style={[s.credit, { bottom }]} {...linkTo('https://www.openstreetmap.org/copyright')}>© OpenStreetMap</Text>
      {children}
    </View>
  );
});

/** Green = cheaper, red = pricier, as everywhere in the app; plain = about average or no comparison. */
function look(p: MapPin): { back: string; ink: string } {
  if (p.tone === 'low') return { back: C.down, ink: C.onPrimary };
  if (p.tone === 'high') return { back: C.up, ink: C.onPrimary };
  return { back: C.card, ink: C.text };
}

/** OpenStreetMap has light tiles only. Browsers can turn them dark; elsewhere they are dimmed. */
function tileStyle(): object | null {
  if (getScheme() !== 'dark') return null;
  return Platform.OS === 'web' ? { filter: 'invert(1) hue-rotate(180deg) brightness(0.85) contrast(0.9)' } : { opacity: 0.6 };
}

const s = themed(() => ({
  fill: { flex: 1, overflow: 'hidden', backgroundColor: C.line },
  map: { overflow: 'hidden', ...(Platform.OS === 'web' ? { cursor: 'grab', userSelect: 'none', outlineOffset: -3 } as object : null) },
  layer: { position: 'absolute', left: 0, top: 0 },
  tile: { position: 'absolute', width: 256, height: 256 },
  halo: {
    position: 'absolute', width: 40, height: 40, marginLeft: -20, marginTop: -20, borderRadius: 20,
    backgroundColor: 'rgba(42,120,214,0.22)', alignItems: 'center', justifyContent: 'center',
  },
  you: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#2a78d6', borderWidth: 3, borderColor: '#fff' },
  // over the dots and numbers, or those would hide the prices
  pin: { position: 'absolute', height: LABEL_H + LABEL_UP, alignItems: 'center', zIndex: 1 },
  pinOn: { zIndex: 5, transform: [{ scale: 1.12 }] },
  label: {
    height: LABEL_H, width: '100%', borderRadius: R.pill, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6,
    boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
  },
  labelText: { fontSize: 12, fontWeight: '500' },
  labelPrice: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tail: {
    width: 0, height: 0, borderLeftWidth: 6, borderRightWidth: 6, borderTopWidth: 7,
    borderLeftColor: 'transparent', borderRightColor: 'transparent',
  },
  dotHit: { position: 'absolute', width: 32, height: 32, marginLeft: -16, marginTop: -16, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: C.card },
  group: {
    position: 'absolute', minWidth: 30, height: 30, marginLeft: -15, marginTop: -15, borderRadius: 15, paddingHorizontal: 6,
    backgroundColor: C.text, borderWidth: 2, borderColor: C.card, alignItems: 'center', justifyContent: 'center',
  },
  groupText: { color: C.card, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  zoom: {
    position: 'absolute', left: 12, borderRadius: R.lg, backgroundColor: C.card, boxShadow: '0 1px 6px rgba(0,0,0,0.25)',
  },
  zoomBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  zoomText: { fontSize: 22, fontWeight: '700', color: C.text },
  zoomLine: { height: StyleSheet.hairlineWidth, backgroundColor: C.line },
  credit: {
    position: 'absolute', right: 0, fontSize: 10, color: '#333', backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 4, paddingVertical: 1,
  },
}));
