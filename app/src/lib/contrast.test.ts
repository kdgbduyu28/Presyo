import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// theme.ts needs the app's bundler, so the two palettes are read from its text.
const theme = readFileSync(join(import.meta.dirname, '../theme.ts'), 'utf8');
const palette = (name: string): Record<string, string> => {
  const from = theme.indexOf(`const ${name}`);
  const body = theme.slice(from, theme.indexOf('};', from));
  return Object.fromEntries([...body.matchAll(/(\w+): '(#[0-9a-fA-F]{6})'/g)].map((m) => [m[1], m[2]]));
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

for (const name of ['light', 'dark']) {
  test(`${name}: text is readable where it is used (WCAG AA, 4.5:1)`, () => {
    const p = palette(name);
    const low: string[] = [];
    const check = (fg: string, bg: string) => {
      const ratio = contrast(p[fg], p[bg]);
      if (!(ratio >= 4.5)) low.push(`${fg} on ${bg}: ${ratio.toFixed(2)}`);
    };
    for (const bg of ['bg', 'card']) for (const fg of ['text', 'muted', 'faint', 'primary', 'up', 'down', 'warn', 'star']) check(fg, bg);
    for (const bg of ['primary', 'star', 'up', 'down', 'text']) check('onPrimary', bg);
    for (const fg of ['text', 'muted', 'primary', 'primaryDark', 'down']) for (const bg of ['primarySoft', 'downBg']) check(fg, bg);
    check('warn', 'warnBg');
    assert.deepEqual(low, []);
  });
}
