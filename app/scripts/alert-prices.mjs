// Writes data/alert-prices.json into a build: the prices push alerts are checked against,
// computed with the app's own code (src/lib/alerts.ts) from the JSON the app reads.
//
//   node --experimental-strip-types scripts/alert-prices.mjs dist

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { alertTable } from '../src/lib/alerts.ts';

const data = join(process.argv[2] ?? 'dist', 'data');
const read = (...path) => JSON.parse(readFileSync(join(data, ...path), 'utf8'));
const list = (dir) => (existsSync(join(data, dir)) ? readdirSync(join(data, dir)).filter((f) => f.endsWith('.json')) : []);

const summaries = Object.fromEntries(list('summary').map((f) => [f.replace(/\.json$/, ''), read('summary', f).items]));
const gadgets = list('gadgets').filter((f) => f !== 'index.json').map((f) => read('gadgets', f));
const body = JSON.stringify(alertTable(read('meta.json').generated_at, summaries, gadgets));
writeFileSync(join(data, 'alert-prices.json'), body);
console.log(`alert-prices.json: ${Object.keys(summaries).length} areas, ${gadgets.length} gadgets, ${Math.round(body.length / 1024)} KB`);
