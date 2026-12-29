// Small slippy map without a map library: OpenStreetMap tiles placed by hand and
// pins positioned in pixels (Web Mercator). Pure (no RN imports) so it runs under node --test.

export const TILE = 256;

/** World pixel position of a point at zoom `z`. */
export function project(lat: number, lng: number, z: number): { x: number; y: number } {
  const size = TILE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
}

/** The point at a world pixel position: undoes `project`. */
export function unproject(x: number, y: number, z: number): Pt {
  const size = TILE * 2 ** z;
  return {
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI,
    lng: (x / size) * 360 - 180,
  };
}

/** Whole zoom level at which `km` to either side of a point roughly fills `w` pixels. */
export function zoomFor(km: number, lat: number, w: number, { min = 10, max = 15 } = {}): number {
  const perPixel = (2 * km) / w;
  const z = Math.round(Math.log2((40_075 * Math.cos((lat * Math.PI) / 180)) / (TILE * perPixel)));
  return Math.min(max, Math.max(min, z));
}

export type Pt = { lat: number; lng: number };

/** Highest zoom (up to `max`) at which every point fits in w×h with `pad` px to spare,
 *  and the view's top-left world pixel when centred on the points. */
export function fitView(points: Pt[], w: number, h: number, { pad = 28, max = 15, min = 8 } = {}) {
  for (let z = max; z >= min; z--) {
    const px = points.map((p) => project(p.lat, p.lng, z));
    const xs = px.map((p) => p.x);
    const ys = px.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if (x1 - x0 <= w - pad * 2 && y1 - y0 <= h - pad * 2 || z === min) {
      return { z, left: (x0 + x1) / 2 - w / 2, top: (y0 + y1) / 2 - h / 2 };
    }
  }
  throw new Error('unreachable');
}

/** Tiles covering the view, each with its offset inside the view. */
export function tilesFor(view: { z: number; left: number; top: number }, w: number, h: number) {
  const n = 2 ** view.z;
  const out: { key: string; url: string; x: number; y: number }[] = [];
  for (let ty = Math.floor(view.top / TILE); ty * TILE < view.top + h; ty++) {
    for (let tx = Math.floor(view.left / TILE); tx * TILE < view.left + w; tx++) {
      if (ty < 0 || ty >= n) continue;
      const wx = ((tx % n) + n) % n;
      out.push({
        key: `${view.z}/${tx}/${ty}`,
        url: `https://tile.openstreetmap.org/${view.z}/${wx}/${ty}.png`,
        x: tx * TILE - view.left,
        y: ty * TILE - view.top,
      });
    }
  }
  return out;
}

export type Label = { x: number; y: number; w: number; h: number };

/** Nudge labels (centred above their point) up or down so none overlap;
 *  earlier labels keep their spot. Returns each label's top-left. */
export function placeLabels(labels: Label[], gap = 2): { left: number; top: number }[] {
  const placed: { left: number; top: number; w: number; h: number }[] = [];
  const hits = (r: { left: number; top: number; w: number; h: number }) => placed.some((p) =>
    r.left < p.left + p.w + gap && p.left < r.left + r.w + gap && r.top < p.top + p.h + gap && p.top < r.top + r.h + gap);
  return labels.map((l) => {
    const base = { left: l.x - l.w / 2, top: l.y - l.h - 6, w: l.w, h: l.h };
    // try the default spot, then alternately further up and below the point
    const tries = [0, -1, 1, -2, 2, -3, 3].map((k) => ({ ...base, top: k <= 0 ? base.top + k * (l.h + gap) : l.y + 6 + (k - 1) * (l.h + gap) }));
    const spot = tries.find((r) => !hits(r)) ?? base;
    placed.push(spot);
    return { left: spot.left, top: spot.top };
  });
}
