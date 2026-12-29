// Small made-up prices in the same shape as the ingest's files (src/lib/data.ts), served as /data/*.
// "Today" in the tests is 2026-12-25 (e2e/fixtures.ts).

const QC = '137404000';
const NCR = '130000000';
const ILOCOS = '010000000';
const NORTE = '012800000';

const days = Array.from({ length: 24 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
const months = Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
/** Ends at `last`, one step of `by` up from the report before. */
const upTo = (last, by, n) => Array.from({ length: n }, (_, i) => (i === n - 1 ? last : last - by));

const ITEMS = [
  { cat: 'rice', item: 'Well Milled Rice', unit: 'kg', key: 'rice_well_milled', origin: 'local', last: 50, by: 1 },
  { cat: 'rice', item: 'Well Milled Rice', unit: 'kg', key: 'rice_well_milled', origin: 'imported', last: 45, by: 0 },
  { cat: 'meat', item: 'Egg, Chicken, Medium', unit: 'pc', key: 'egg_medium', last: 8, by: 0 },
  { cat: 'meat', item: 'Pork, Liempo', unit: 'kg', key: 'pork_liempo', last: 380, by: -5 },
  { cat: 'meat', item: 'Whole Chicken', unit: 'kg', key: 'chicken_whole', last: 190, by: 2 },
  { cat: 'seafood', item: 'Galunggong', unit: 'kg', key: 'galunggong', last: 240, by: 0 },
  { cat: 'vegetables', item: 'Tomato', unit: 'kg', key: 'tomato', last: 90, by: 4, until: 20 },
  { cat: 'vegetables', item: 'Red Onion', spec: 'Medium', unit: 'kg', key: 'onion_red', last: 130, by: 0 },
  { cat: 'fruits', item: 'Calamansi', unit: 'kg', key: 'calamansi', last: 100, by: 0 },
  { cat: 'pantry', item: 'Sugar, Refined', unit: 'kg', key: 'sugar_refined', last: 84, by: 0 },
];

const row = ({ last, by, until, ...item }, periods, off = 0) => {
  const n = until ?? periods.length;
  return { ...item, s: [...upTo(last + off, by, Math.min(n, periods.length)), ...Array(Math.max(0, periods.length - n)).fill(null)] };
};
const series = (periods, items, off) => ({ periods, items: items.map((it) => row(it, periods, off)) });

const summary = (source, periods, items) => {
  const rows = items.map(({ last, by, until, ...it }) => ({
    ...it, last, period: periods[(until ?? periods.length) - 1], prev: last - by, prev_period: periods[(until ?? periods.length) - 2],
    spark: upTo(last, by, 8),
  }));
  const top = rows.filter((r) => r.origin !== 'imported');
  return { source, items: top.map((r) => ({ ...r, variants: rows.filter((v) => v !== r && v.key === r.key) })) };
};

// PSA has no origins, and its months are the same length for every item.
const PSA_ITEMS = ITEMS.filter((it) => it.origin !== 'imported').map(({ origin, until, ...it }) => ({ ...it, last: it.last + 3 }));

const MARKETS = [
  { id: 'commonwealth-market', name: 'Commonwealth Market/Quezon City', lat: 14.6985, lng: 121.0879, area: QC, last: '2026-12-24' },
  { id: 'farmers-market', name: 'Farmers Market', lat: 14.6219, lng: 121.0517, area: QC, last: '2026-12-24' },
];

const pump = (start, end, ron91, diesel) => ({
  start, end,
  rows: [
    { key: 'fuel_ron91', p: ron91 }, { key: 'fuel_ron91', brand: 'Petron', p: [ron91 - 1, ron91 + 2] }, { key: 'fuel_ron91', brand: 'Unioil', p: ron91 - 2 },
    { key: 'fuel_diesel', p: diesel }, { key: 'fuel_diesel', brand: 'Petron', p: [diesel, diesel + 3] },
  ],
});

const power = (id, last) => ({ periods: months, utilities: [{ id, type: id === 'MERALCO' ? 'PIOU' : 'EC', s: upTo(last, 0.2, months.length) }] });

const concessionaire = (id, name, zone, rate) => ({
  id, name, zone, url: 'https://example.com/',
  all_in: { effective: '2026-01-01', unsewered: rate, sewered: rate + 10, prev_unsewered: rate - 2, prev_sewered: rate + 8, source: 'https://example.com/' },
  areas: { all: [], part: [QC] },
  adjustments: [{ quarter: '2026-Q4', start: '2026-10-01', per_cum: 0.35, what: 'FCDA', bill: { 10: 1.2, 20: 3.5 }, source: 'https://example.com/' }],
});

const BEYOND = [['2026-12-01', 57990], ['2026-12-10', 54990]];
const deal = { pct: 0.05, drop: 3000, store: 'beyondthebox', spec: '256GB', since: '2026-12-10', price: 54990 };

const files = {
  'places.json': {
    cols: ['code', 'name', 'province'],
    rows: [
      [QC, 'Quezon City', null, NCR, 14.67656, 121.05968, 5],
      ['137405000', 'City of San Juan', null, NCR, 14.6042, 121.03, 0],
      ['012801000', 'Adams', NORTE, ILOCOS, 18.45066, 120.92114, 0],
    ],
    names: { [NCR]: 'Metro Manila', [ILOCOS]: 'Ilocos Region', [NORTE]: 'Ilocos Norte' },
    psa: [ILOCOS, NORTE],
  },
  'markets.json': MARKETS,
  // 1 a.m. on the 25th in Manila, still the 24th in UTC
  'meta.json': { generated_at: '2026-12-24T17:00:00Z', tabs: [], sources: { da_index: { latest: '2026-12-24' }, psa: { latest: '2026-11' } } },
  'summary/ncr.json': summary('da_index', days, ITEMS),
  [`summary/${NORTE}.json`]: summary('psa', months, PSA_ITEMS),
  [`psa/${NORTE}.json`]: series(months, PSA_ITEMS),
  ...Object.fromEntries([...new Set(ITEMS.map((it) => it.cat))].map((cat) => [
    `da/index-${cat}.json`, series(days, ITEMS.filter((it) => it.cat === cat)),
  ])),
  ...Object.fromEntries(MARKETS.map((m, i) => [`da/m/${m.id}.json`, series(days, ITEMS, i - 2)])),
  'da/latest.json': {
    date: '2026-12-24',
    items: ITEMS.map(({ last, by, until, ...it }) => ({ ...it, m: Object.fromEntries(MARKETS.map((m, i) => [m.id, last + i - 2])) })),
  },
  [`fuel/${QC}.json`]: { weeks: [pump('2026-12-08', '2026-12-14', 58, 55), pump('2026-12-15', '2026-12-21', 59.5, 54)] },
  'fuel/adjust.json': {
    weeks: [{
      start: '2026-12-22', end: '2026-12-28', status: 'ok', companies: [],
      products: { gasoline: { median: 0.5, min: 0.4, max: 0.6, n: 12 }, diesel: { median: -0.8, min: -0.9, max: -0.7, n: 12 } },
    }],
  },
  [`lpg/${QC}.json`]: { months: [{ start: '2026-12-01', end: '2026-12-31', rows: [{ brand: 'Gasul', p: 1130 }, { brand: 'Solane', p: [1050, 1090] }] }] },
  // Around the picked Quezon City spot; the last one is about 9 km north.
  'map/index.json': { checked: '2026-12-20', cell: 0.25, fuel: ['58_484', '59_484'] },
  'map/fuel/58_484.json': {
    areas: { [QC]: { start: '2026-12-15', end: '2026-12-21', p: {
      fuel_ron91: { Petron: [66, 68], Unioil: 64, Shell: 70, Independent: [60, 66] }, fuel_diesel: { Petron: 55, Shell: 57 },
    } } },
    shops: [
      ['n1', 'Petron', 'Petron', 14.679, 121.062, QC, QC, 'Kalayaan Avenue'],
      ['n2', 'Unioil', 'Unioil', 14.690, 121.045, QC, QC],
      ['n3', 'Shell', 'Shell', 14.665, 121.075, QC, QC, 'Katipunan Avenue'],
      ['n4', 'EcoOil', 'Independent', 14.660, 121.040, QC, QC],
      ['n5', '', '', 14.672, 121.045, QC, null],
    ],
  },
  'map/fuel/59_484.json': {
    areas: { [QC]: { start: '2026-12-15', end: '2026-12-21', p: { fuel_ron91: { Caltex: 69 } } } },
    shops: [['n6', 'Caltex', 'Caltex', 14.757, 121.0597, QC, QC]],
  },
  'map/lpg.json': {
    areas: { [QC]: { start: '2026-12-01', end: '2026-12-31', p: { lpg_11kg: { Gasul: 1130, Solane: [1050, 1090], '*': 1100 } } } },
    shops: [['n7', 'Gasul', 'Gasul', 14.680, 121.058, QC, QC], ['n8', 'Aling Nena LPG', '*', 14.670, 121.065, QC, QC]],
  },
  'lpg/ncr-monthly.json': { periods: months, s: months.map((_, i) => [900 + i * 10, 1200 + i * 10]) },
  [`power/${NCR}.json`]: power('MERALCO', 14.5),
  [`power/${ILOCOS}.json`]: power('INEC', 11.8),
  'power/meralco.json': { months: [{ month: '2026-12', url: 'https://example.com/', regular: [[100, 1300], [200, 2600], [300, 4000]], lifeline: [] }] },
  'water.json': { checked: '2026-12-12', concessionaires: [concessionaire('maynilad', 'Maynilad', 'West Zone', 67), concessionaire('manilawater', 'Manila Water', 'East Zone', 60)] },
  'fares.json': {
    checked: '2026-12-12', effective: '2026-03-19', status: 'Fares below are in effect.', rounding: 0.25, sources: [],
    discount: { pct: 20, who: 'Students, senior citizens and persons with disabilities' },
    modes: [
      { id: 'jeep', name: 'Jeepney (traditional)', base: 14, base_km: 4, per_km: 2, prev_base: 13, prev_per_km: 1.8 },
      { id: 'jeep_modern', name: 'Modern jeepney', base: 17, base_km: 4, per_km: 2.3 },
    ],
  },
  'rail.json': {
    checked: '2026-12-12', discount: { pct: 50, who: 'Students, senior citizens and persons with disabilities' },
    lines: [
      { id: 'lrt1', name: 'LRT-1', operator: 'LRMC', effective: '2025-04-02', source: 'https://example.com/', stations: ['Baclaran', 'EDSA', 'Libertad'],
        tickets: [{ id: 'stored', fares: [[17, 19], [18]] }, { id: 'single', fares: [[20, 20], [20]] }] },
      { id: 'lrt2', name: 'LRT-2', operator: 'LRTA', source: 'https://example.com/', everyone: { pct: 50, since: '2026-03-23', source: 'https://example.com/' },
        stations: ['Recto', 'Legarda'], tickets: [{ id: 'single', round: 'up', fares: [[15]] }] },
    ],
  },
  'power/utilities.json': {
    checked: '2026-12-12',
    utilities: [{ id: 'INEC', name: 'Ilocos Norte Electric', tax_city: 'Laoag City', source: 'https://example.com/', months: [{ month: '2026-12', rate: 12, fixed: 5, fixed_vat: 12 }] }],
  },
  'forex.json': {
    periods: days,
    bsp: { date: '2026-12-24', bsp_ref: 58, bsp_buy: 57.75, bsp_sell: 58.25, gold_usd: 4100 },
    currencies: [
      { code: 'USD', name: 'US dollar', s: upTo(58, 0.2, days.length) },
      { code: 'JPY', name: 'Japanese yen', s: upTo(0.39, 0.01, days.length) },
      // the bulletin dropped it: nothing to show, and nothing to break
      { code: 'EUR', name: 'Euro', s: days.map(() => null) },
    ],
  },
  'medicine.json': {
    dpri: { date: '2026-07-29', url: 'https://example.com/' }, mrp: { date: '2026-06-22', url: 'https://example.com/' },
    items: [
      { name: 'Paracetamol', desc: '500 mg tablet', lo: 0.4, med: 0.6, hi: 1.2, prev: 0.5, use: 'Fever and pain' },
      { name: 'Losartan', desc: '50 mg tablet', lo: 0.9, med: 1.5, hi: 4, mrp: 12.5 },
    ],
  },
  'grocery/srp.json': {
    effective: '2026-05-11', url: 'https://example.com/',
    sections: [
      { name: 'Canned Sardines', items: [{ item: 'Saba Sardines', size: '155g', srp: 21.5 }] },
      { name: 'Coffee', items: [{ item: 'Kape Refill', size: '25g', srp: 24 }] },
    ],
  },
  'gadgets/index.json': {
    end: '2026-12-24',
    stores: [
      { id: 'apple', name: 'Apple Store', url: 'https://example.com/', official: true, checked: '2026-12-24', slot: 1 },
      { id: 'beyondthebox', name: 'Beyond the Box', url: 'https://example.com/', checked: '2026-12-24', slot: 3 },
    ],
    countries: [{ cc: 'US', name: 'United States', cur: 'USD', note: 'before sales tax', rate: 58, rate_date: '2026-12-24', checked: '2026-12-24' }],
    categories: [{ id: 'phones', label: 'Phones', count: 1 }],
    models: [{
      key: 'iphone-17', name: 'iPhone 17', cat: 'phones', make: 'Apple', specs: ['256GB', '512GB'], stores: 2,
      from: 54990, from_store: 'beyondthebox', from_spec: '256GB', srp: 57990, deal,
    }],
    deals: ['iphone-17'],
  },
  'gadgets/iphone-17.json': {
    key: 'iphone-17', name: 'iPhone 17', cat: 'phones', end: '2026-12-24',
    variants: [
      {
        spec: '256GB',
        offers: [
          { store: 'apple', price: 57990, url: 'https://example.com/a', h: [['2026-12-01', 57990]] },
          { store: 'beyondthebox', price: 54990, was: 57990, stock: true, colors: ['Black'], url: 'https://example.com/b', drop: 3000, since: '2026-12-10', low30: true, h: BEYOND },
        ],
        abroad: [{ cc: 'US', price: 799, php: 46342, url: 'https://example.com/us' }],
      },
      { spec: '512GB', offers: [{ store: 'apple', price: 71990, url: 'https://example.com/a', h: [['2026-12-01', 71990]] }] },
    ],
  },
};

/** Path under /data/ -> JSON text. */
export const DATA = new Map(Object.entries(files).map(([path, body]) => [path, JSON.stringify(body)]));
