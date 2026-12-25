// Chart geometry and the figures read out in its place. Pure (no RN imports) so it
// runs under node --test.

type Values = (number | null)[];

/** Positions of the lowest, highest and latest value, or null when there is none. */
export function chartStats(values: Values): { lo: number; hi: number; last: number } | null {
  let out: { lo: number; hi: number; last: number } | null = null;
  values.forEach((v, i) => {
    if (v == null) return;
    out = out
      ? { lo: v < (values[out.lo] as number) ? i : out.lo, hi: v > (values[out.hi] as number) ? i : out.hi, last: i }
      : { lo: i, hi: i, last: i };
  });
  return out;
}

/** Pixel position of value `i`. One point sits in the middle, and so does a price that never changed. */
export function pointAt(values: Values, i: number, w: number, h: number, pad: number): { x: number; y: number } {
  const st = chartStats(values)!;
  const lo = values[st.lo] as number;
  const span = (values[st.hi] as number) - lo;
  return {
    x: values.length === 1 ? w / 2 : (i / (values.length - 1)) * w,
    y: pad + (span ? 1 - ((values[i] as number) - lo) / span : 0.5) * (h - pad * 2),
  };
}

/** SVG path that breaks at missing periods. A report with none on either side becomes a dot
 *  (a tiny stroke; draw with round caps). */
export function linePath(values: Values, w: number, h: number, pad: number): string {
  let d = '';
  values.forEach((v, i) => {
    if (v == null) return;
    const { x, y } = pointAt(values, i, w, h, pad);
    const joined = i > 0 && values[i - 1] != null;
    d += `${joined ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    if (!joined && values[i + 1] == null) d += 'h0.01';
  });
  return d;
}
