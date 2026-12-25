// Formatting + series helpers. Pure (no RN imports) so they run under node --test.

export type Price = number | [number, number] | null;

/** Midpoint for ranges, so a series can be charted and compared. */
export function value(p: Price): number | null {
  if (p == null) return null;
  return typeof p === 'number' ? p : (p[0] + p[1]) / 2;
}

export function peso(n: number): string {
  return `₱${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function pesoPrice(p: Price): string {
  if (p == null) return '—';
  if (typeof p === 'number') return peso(p);
  return pesoRange(p[0], p[1]);
}

/** "₱1,030.61–1,535.61" */
export function pesoRange(lo: number, hi: number): string {
  return `${peso(lo)}–${peso(hi).slice(1)}`;
}

/** A number typed by hand: "1,200", "₱49.50" or "5,5" (= 5.5). Null unless it is above zero. */
export function parseAmount(text: string): number | null {
  const n = parseFloat(text.replace(/[₱\s]/g, '').replace(/,(?=\d{3}(?!\d))/g, '').replace(',', '.'));
  return n > 0 && Number.isFinite(n) ? n : null;
}

export const UNIT_LABEL: Record<string, string> = {
  kg: '/kg', pc: '/pc', L: '/L', tank: '/tank', bottle: '/bottle', tray: '/tray',
};

/** Multiply a price (or both ends of a range), e.g. per piece -> per tray of 30. */
export function scale(p: Price, k: number): Price {
  if (p == null) return null;
  return typeof p === 'number' ? p * k : [p[0] * k, p[1] * k];
}

export const TRAY = 30;

/** Settings → Eggs: does this item (its English name) show per tray instead of per piece? */
export function soldInTrays(item: string, unit: string, eggs: 'pc' | 'tray'): boolean {
  return eggs === 'tray' && unit === 'pc' && /\beggs?\b/i.test(item);
}

/** Latest non-null value and the one before it. */
export function lastTwo(series: Price[]): { last: number | null; lastIdx: number; prev: number | null } {
  let lastIdx = -1;
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i] != null) {
      lastIdx = i;
      break;
    }
  }
  if (lastIdx < 0) return { last: null, lastIdx, prev: null };
  let prev: number | null = null;
  for (let i = lastIdx - 1; i >= 0; i--) {
    const v = value(series[i]);
    if (v != null) {
      prev = v;
      break;
    }
  }
  return { last: value(series[lastIdx]), lastIdx, prev };
}

export function change(last: number | null, prev: number | null): number | null {
  if (last == null || prev == null || prev === 0) return null;
  return (last - prev) / prev;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

/** "2026-10-05" -> "Oct 5"; "2026-09" -> "September 2026". */
export function periodLabel(p: string): string {
  const [y, m, d] = p.split('-').map(Number);
  if (d == null) return `${MONTHS_LONG[m - 1]} ${y}`;
  return `${MONTHS[m - 1]} ${d}`;
}

export function rangeLabel(start: string, end: string): string {
  const [, sm] = start.split('-').map(Number);
  const [, em, ed] = end.split('-').map(Number);
  return sm === em ? `${periodLabel(start)}–${ed}` : `${periodLabel(start)} – ${periodLabel(end)}`;
}

/** Both ends of a chart's time axis; the years are added when they differ. */
export function axisLabels(start: string, end: string): [string, string] {
  const label = (p: string) => (start.slice(0, 4) === end.slice(0, 4) || p.length < 10 ? periodLabel(p) : `${periodLabel(p)}, ${p.slice(0, 4)}`);
  return [label(start), label(end)];
}

/** The date in the Philippines at a moment given in UTC ("2026-12-24T17:00:00Z" -> "2026-12-25"). */
export function manilaDate(utc: string): string {
  return new Date(Date.parse(utc) + 8 * 3_600_000).toISOString().slice(0, 10);
}

export function daysAgo(iso: string, now = new Date()): number {
  const t = new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00+08:00`).getTime();
  return Math.floor((now.getTime() - t) / 86_400_000);
}
