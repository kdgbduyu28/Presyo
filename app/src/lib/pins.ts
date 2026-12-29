// Fitting price pins on the map: a label where there is room, a dot where there isn't, and a
// number where many dots meet. Pure (no RN imports) so it runs under node --test.

export type PinIn = {
  id: string;
  /** world pixels at the current zoom */
  x: number;
  y: number;
  /** label width; 0 = nothing to write, always a dot */
  w: number;
};

export type PinOut =
  | { type: 'label' | 'dot'; id: string; x: number; y: number }
  | { type: 'group'; id: string; x: number; y: number; ids: string[] };

export const LABEL_H = 30;
/** the label's bottom edge is this far above the point */
export const LABEL_UP = 8;
const GAP = 4;
/** dots closer than this become one number */
export const GROUP = 34;

type Box = { l: number; t: number; r: number; b: number };

/** Earlier pins get the room first, so pass the ones that matter most first. */
export function layoutPins(pins: PinIn[]): PinOut[] {
  const boxes = grid<Box>(128);
  const out: PinOut[] = [];
  const rest: PinIn[] = [];
  for (const p of pins) {
    const box = { l: p.x - p.w / 2 - GAP, r: p.x + p.w / 2 + GAP, t: p.y - LABEL_UP - LABEL_H - GAP, b: p.y + GAP };
    if (!p.w || boxes.near(box).some((o) => box.l < o.r && o.l < box.r && box.t < o.b && o.t < box.b)) {
      rest.push(p);
      continue;
    }
    boxes.add(box, box);
    out.push({ type: 'label', id: p.id, x: p.x, y: p.y });
  }
  // The rest: each joins the first group within reach, or starts one.
  type Group = { x: number; y: number; pins: PinIn[] };
  const groups: Group[] = [];
  const index = grid<Group>(GROUP);
  for (const p of rest) {
    const reach = { l: p.x - GROUP, r: p.x + GROUP, t: p.y - GROUP, b: p.y + GROUP };
    const home = index.near(reach).find((g) => Math.hypot(g.x - p.x, g.y - p.y) < GROUP);
    if (home) {
      home.pins.push(p);
      continue;
    }
    const g = { x: p.x, y: p.y, pins: [p] };
    groups.push(g);
    index.add({ l: p.x, r: p.x, t: p.y, b: p.y }, g);
  }
  for (const g of groups) {
    out.push(g.pins.length === 1
      ? { type: 'dot', id: g.pins[0].id, x: g.x, y: g.y }
      : { type: 'group', id: `g${g.pins[0].id}`, x: g.x, y: g.y, ids: g.pins.map((p) => p.id) });
  }
  return out;
}

/** Finds what is near a box without looking at everything. */
function grid<T>(size: number) {
  const cells = new Map<string, T[]>();
  const keys = (b: Box) => {
    const out: string[] = [];
    for (let y = Math.floor(b.t / size); y <= Math.floor(b.b / size); y++) {
      for (let x = Math.floor(b.l / size); x <= Math.floor(b.r / size); x++) out.push(`${x},${y}`);
    }
    return out;
  };
  return {
    add: (b: Box, v: T) => keys(b).forEach((k) => cells.set(k, [...(cells.get(k) ?? []), v])),
    near: (b: Box) => [...new Set(keys(b).flatMap((k) => cells.get(k) ?? []))],
  };
}
