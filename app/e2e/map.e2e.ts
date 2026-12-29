import type { Page } from '@playwright/test';

import { ADAMS, expect, open, test } from './fixtures';

/** The list's rows, top to bottom, by what a screen reader hears. */
const rows = (page: Page) => page.getByRole('button', { name: /^(Petron|Unioil|Shell|EcoOil|Fuel station|Caltex), .*km/ });
const showList = (page: Page) => page.getByRole('button', { name: 'Show the list' }).click();
const map = (page: Page) => page.getByRole('group', { name: /^Map\./ });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('presyo.map.v1') ?? '{}'));
const sheet = (page: Page) => page.getByRole('dialog');

test('lists the stations nearby, cheapest first, and says what is an estimate', async ({ page }) => {
  await open(page, '/?tab=map');
  await expect(page.getByRole('button', { name: /^EcoOil, Quezon City, ₱63.00\/L, estimate, cheaper than nearby/ })).toBeVisible();
  await showList(page);
  // the first match is the summary's own button; average of 63, 64, 67 and 70 is 66
  await expect(rows(page)).toHaveText([/EcoOil/, /EcoOil/, /Unioil/, /Petron/, /Shell/, /Fuel station.*no price yet/]);
  await expect(page.getByText('Average nearby: ₱66.00/L')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Shell, .*pricier than nearby/ })).toBeVisible();
  await expect(page.getByText(/is an estimate/)).toBeVisible();
});

test('filters by brand, fuel and distance', async ({ page }) => {
  await open(page, '/?tab=map');
  await showList(page);
  await page.getByRole('button', { name: /^Brand: / }).click();
  await sheet(page).getByRole('button', { name: /^Shell/ }).click();
  await expect(rows(page)).toHaveText([/Shell/, /Shell/]);
  // still compared with every brand nearby
  await expect(page.getByText('Average nearby: ₱66.00/L')).toBeVisible();

  await page.getByRole('button', { name: /^Fuel: / }).click();
  await sheet(page).getByRole('button', { name: 'Diesel', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Shell, .*₱57.00/ }).first()).toBeVisible();

  await page.getByRole('button', { name: /^Brand: / }).click();
  await sheet(page).getByRole('button', { name: /^All brands/ }).click();
  await page.getByRole('button', { name: /^Distance: / }).click();
  await sheet(page).getByRole('button', { name: 'Within 10 km' }).click();
  await expect(page.getByRole('button', { name: /^Caltex, / })).toBeVisible();
});

test('a price you save replaces the estimate, survives a reload and can be removed', async ({ page }) => {
  await open(page, '/?tab=map');
  await showList(page);
  await page.getByRole('button', { name: /^Petron, Kalayaan/ }).click();
  await sheet(page).getByRole('button', { name: 'It is different' }).click();
  const box = sheet(page).getByRole('textbox', { name: 'Price per liter' });
  for (const wrong of ['abc', '0', '6140', '6']) {
    await box.fill(wrong);
    await sheet(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(sheet(page).getByRole('alert')).toBeVisible();
  }
  expect((await saved(page)).reports ?? {}).toEqual({});
  await box.fill('61,40');
  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet(page).getByText('Saved by you, Dec 25')).toBeVisible();
  expect((await saved(page)).reports).toEqual({ n1: { fuel_ron91: { p: 61.4, at: '2026-12-25' } } });

  await page.reload();
  await expect(page.getByRole('button', { name: /^Petron, Kalayaan.*₱61.40\/L, saved by you/ })).toBeVisible();
  await page.getByRole('button', { name: /^Petron, Kalayaan/ }).first().click();
  await sheet(page).getByRole('button', { name: 'Remove mine: Gasoline RON 91' }).click();
  await expect(sheet(page).getByText('Know the price here?')).toBeVisible();
  expect((await saved(page)).reports).toEqual({});
});

test('a price saved weeks ago gives way to the estimate', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('presyo.map.v1', JSON.stringify({
    reports: { n1: { fuel_ron91: { p: 50, at: '2026-12-01' } }, n5: { fuel_ron91: { p: 51, at: '2026-12-01' } } },
  })));
  await open(page, '/?tab=map');
  await showList(page);
  await expect(page.getByRole('button', { name: /^Petron, Kalayaan.*₱67.00\/L, estimate/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Fuel station, .*₱51.00\/L, saved by you, out of date/ }).first()).toBeVisible();
});

test('a vehicle sets the fuel, and fill-ups count', async ({ page }) => {
  await open(page, '/?tab=map');
  await page.getByRole('button', { name: /^Vehicle: / }).click();
  await sheet(page).getByRole('textbox', { name: 'Name (optional)' }).fill('Click');
  await sheet(page).getByRole('button', { name: 'Diesel', exact: true }).click();
  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Fuel: Diesel. Change' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Vehicle: .*Click/ })).toBeVisible();

  await showList(page);
  await page.getByRole('button', { name: /^Shell, Katipunan/ }).click();
  // 80% of a 5 L tank
  await expect(sheet(page).getByText('Diesel · 4 L fill')).toBeVisible();
  await expect(sheet(page).getByText('▲ ₱4.00 more than the average nearby')).toBeVisible();
  await sheet(page).getByRole('button', { name: 'I filled up here' }).click();
  await sheet(page).getByRole('textbox', { name: 'Liters' }).fill('3.5');
  await sheet(page).getByRole('textbox', { name: 'Price per liter' }).fill('56');
  await sheet(page).getByRole('button', { name: 'Save fill-up' }).click();
  await expect(sheet(page).getByText('Fill-up saved: 3.5 L for ₱196.00.')).toBeVisible();
  await expect(sheet(page).getByText('Diesel · 3.5 L fill')).toBeVisible();

  // Settings changes the vehicle in use too
  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('presyo.prefs.v1')!));
  expect([prefs.fuel, prefs.kmpl, prefs.vehicles.length]).toEqual(['fuel_diesel', 40, 1]);
});

test('sorts by what the trip costs in all', async ({ page }) => {
  await open(page, '/?tab=map');
  await showList(page);
  await page.getByRole('button', { name: 'With the drive' }).click();
  await expect(page.getByText('32 L plus the drive there and back, at 12 km/L.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^EcoOil, .*with the drive$/ })).toBeVisible();
});

test('moves with a drag, the keyboard and the wheel, then searches there', async ({ page }) => {
  let zoom = 0; // of the last tile asked for; tiles never load in these tests
  page.on('request', (r) => {
    if (r.url().includes('tile.openstreetmap.org')) zoom = Number(r.url().split('/')[3]);
  });
  await open(page, '/?tab=map');
  const box = (await map(page).boundingBox())!;
  const pin = page.getByText('~64.00');
  await expect(pin).toBeVisible();
  const before = (await pin.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 40, { steps: 4 });
  await page.mouse.move(x + 60, y + 80, { steps: 4 });
  await page.mouse.up();
  const after = (await pin.boundingBox())!;
  expect(Math.abs(after.x - before.x - 60)).toBeLessThan(12);
  expect(Math.abs(after.y - before.y - 80)).toBeLessThan(12);
  await expect(sheet(page)).toHaveCount(0); // a drag opens nothing

  // to the station 9 km north; one press is 80 pixels
  const z = zoom;
  const metersPerPixel = (156543 * Math.cos((14.7 * Math.PI) / 180)) / 2 ** z;
  await map(page).focus();
  for (let i = 0; i < Math.round((9000 / metersPerPixel + 80) / 80); i++) await page.keyboard.press('ArrowUp');
  await page.getByRole('button', { name: 'Search this area' }).click();
  await expect(page.getByText(/^Cheapest in this area/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Caltex, / }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Search this area' })).toHaveCount(0);

  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -300); // a phone's pixel ratio divides it
  await expect.poll(() => zoom).toBe(z + 1);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(() => zoom).toBe(z);
});

test('pressing a pin opens the station', async ({ page }) => {
  await open(page, '/?tab=map');
  await page.getByText('~64.00').click();
  await expect(sheet(page)).toHaveAccessibleName('Unioil');
});

test('markets, the basket and LPG', async ({ page }) => {
  await open(page, '/?tab=map');
  const layer = (name: string) => page.getByRole('group', { name: 'Show on the map' }).getByRole('button', { name }).click();
  await layer('Market food');
  await showList(page);
  await expect(page.getByRole('button', { name: /^Commonwealth Market, .*₱48.00\/kg/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'With the drive' })).toHaveCount(0);
  await layer('Basket');
  await page.getByRole('button', { name: /^Farmers Market, / }).first().click();
  await expect(sheet(page).getByText('Your Basket list here')).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Close' }).click();
  await layer('LPG');
  await expect(page.getByRole('button', { name: /^Aling Nena LPG, .*₱1,100, estimate/ }).first()).toBeVisible();
});

test('Today shows the cheapest station nearby, which opens the map', async ({ page }) => {
  await open(page, '/');
  await page.getByRole('button', { name: /^Cheapest close by: EcoOil, RON 91 · 2\.\d km · estimate/ }).click();
  await expect(map(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Fuel: RON 91/ })).toBeVisible();
});

test('"See on map" opens the right layer', async ({ page }) => {
  await open(page, '/?tab=rice');
  await page.getByRole('button', { name: /^Well Milled Rice, Local/ }).click();
  await sheet(page).getByRole('button', { name: 'See on map' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Item: Rice, well-milled. Change' })).toBeVisible();
});

test('outside the mapped area it says so', async ({ page }) => {
  await open(page, '/?tab=map');
  await page.evaluate((a) => localStorage.setItem('presyo.spot.v1', JSON.stringify({ lat: a.lat, lng: a.lng, via: 'pick' })), ADAMS);
  await page.reload();
  await expect(page.getByText('Nothing here within 5 km. Try a longer distance or move the map.')).toBeVisible();
  await page.getByRole('group', { name: 'Show on the map' }).getByRole('button', { name: 'Market food' }).click();
  await expect(page.getByText(/Markets are only monitored in Metro Manila/)).toBeVisible();
});

test('a failed load says so, and Retry works', async ({ page }) => {
  await page.route('**/data/map/fuel/*', (route) => route.abort());
  await open(page, '/?tab=map');
  await showList(page);
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/data/map/fuel/*');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(rows(page).first()).toBeVisible();
});

test('nothing you save leaves the device, and clearing erases it', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET' || /61\.4/.test(r.url())) sent.push(`${r.method()} ${r.url()}`);
  });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) localStorage.setItem('presyo.map.v1', JSON.stringify({ fav: ['n1'], reports: { n1: { fuel_ron91: { p: 61.4, at: '2026-12-25' } } }, fills: [] }));
    sessionStorage.setItem('seeded', '1');
  });
  await open(page, '/?tab=map');
  await expect(page.getByRole('button', { name: /^Petron, Kalayaan.*saved by you/ })).toBeVisible();
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Clear saved data' }).click();
  await page.getByRole('button', { name: 'Tap again to erase everything' }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('presyo.map.v1'))).toBeNull();
  expect(sent).toEqual([]);
});
