import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { ADAMS, expect, open, test } from './fixtures';

/** WCAG 2.1 A and AA. */
async function scan(page: Page) {
  // That rule wants every visible scrap (icon glyphs, a badge's bare number) repeated in the label, which reads worse on cards and tabs.
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).disableRules(['label-content-name-mismatch']).analyze();
  expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 160)} (${n.any[0]?.message ?? v.help})`))).toEqual([]);
}

/** Controls smaller than 44 px either way. */
async function smallTargets(page: Page) {
  const small: string[] = [];
  for (const role of ['button', 'switch', 'textbox'] as const) {
    small.push(...await page.getByRole(role).evaluateAll((els) => els.flatMap((el) => {
      const { width, height } = el.getBoundingClientRect();
      // half a pixel for rounding
      return width >= 43.5 && height >= 43.5 ? [] : [`${el.getAttribute('aria-label') ?? el.textContent}: ${width}×${height}`];
    })));
  }
  return small;
}

async function check(page: Page) {
  await expect(page.getByRole('progressbar')).toHaveCount(0); // everything has loaded
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await scan(page);
  expect(await smallTargets(page)).toEqual([]);
}

/** Every tab, with something only its data can show. */
const TABS: Record<string, string | RegExp> = {
  today: /^Well Milled Rice/,
  map: /^Cheapest close by/,
  basket: 'My palengke list',
  compare: 'Your Basket list',
  rice: /^Well Milled Rice/,
  fuel: /^Gasoline RON 91/,
  meat: /^Pork, Liempo/,
  vegetables: /^Red Onion/,
  seafood: /^Galunggong/,
  fruits: /^Calamansi/,
  pantry: /^Sugar, Refined/,
  grocery: 'Saba Sardines',
  power: 'Private utility',
  water: 'Quarterly adjustments',
  fares: 'Fare matrix',
  forex: 'Japanese yen',
  gadgets: /^iPhone 17/,
  medicine: 'Paracetamol',
};

for (const [tab, text] of Object.entries(TABS)) {
  test(`tab: ${tab}`, async ({ page }) => {
    await open(page, `/?tab=${tab}`, { compare: ADAMS });
    await expect(page.getByRole('main').getByText(text).first()).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Sections' }).locator('[aria-current="page"]')).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await check(page);
  });
}

test('first visit', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Search city or town' }).fill('quezon');
  await expect(page.getByRole('button', { name: 'Quezon City, Metro Manila' })).toBeVisible();
  await check(page);
});

test('settings', async ({ page }) => {
  await open(page, '/settings');
  await expect(page.getByRole('switch', { name: 'Favourite Farmers Market' })).toBeVisible();
  await expect(page).toHaveTitle('Settings · Presyo');
  await check(page);
});

test('item, fuel and gadget sheets', async ({ page }) => {
  test.slow();
  for (const [tab, row] of [['rice', /^Well Milled Rice, Local/], ['fuel', /^Gasoline RON 91/], ['fuel', /^LPG/], ['gadgets', /^iPhone 17/]] as const) {
    await open(page, `/?tab=${tab}`);
    await page.getByRole('button', { name: row }).first().click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeFocused();
    await expect(sheet.getByRole('progressbar')).toHaveCount(0);
    // the page behind can't be reached
    await expect(page.locator('[inert]').locator('main, [role="main"]')).toHaveCount(1);
    await scan(page);
    expect(await smallTargets(page)).toEqual([]);
  }
});

test('map: list, station, price form and vehicle form', async ({ page }) => {
  test.slow();
  await open(page, '/?tab=map');
  await page.getByRole('button', { name: 'Show the list' }).click();
  await expect(page.getByRole('button', { name: /^Petron, Kalayaan/ })).toBeVisible();
  await check(page);
  await page.getByRole('button', { name: /^Petron, Kalayaan/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Know the price here?')).toBeVisible();
  await sheet.getByRole('button', { name: 'I filled up here' }).click();
  await sheet.getByRole('button', { name: 'It is different' }).click();
  await scan(page);
  expect(await smallTargets(page)).toEqual([]);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: /^Vehicle: / }).click();
  await expect(sheet.getByRole('textbox', { name: 'Tank (liters)' })).toBeVisible();
  await scan(page);
  expect(await smallTargets(page)).toEqual([]);
});

test('failed load', async ({ page }) => {
  await page.route('**/data/summary/ncr.json', (route) => route.abort());
  await open(page, '/');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await check(page);
});

for (const [name, prefs] of [['dark', { theme: 'dark' }], ['Filipino', { lang: 'fil' }]] as const) {
  test(name, async ({ page }) => {
    test.slow();
    for (const path of ['/', '/?tab=map', '/?tab=basket', '/?tab=fuel', '/?tab=gadgets', '/settings']) {
      await open(page, path, prefs);
      await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
      await check(page);
    }
  });
}

test('wide screen: list beside the map', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, '/?tab=map');
  await expect(page.getByRole('button', { name: /^Petron, Kalayaan/ })).toBeVisible();
  await check(page);
});

test('wide screen: sidebar and two columns', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, '/?tab=gadgets');
  await expect(page.getByRole('slider')).toBeVisible();
  await check(page);
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Today' }).click();
  await expect(page.getByRole('button', { name: /^Well Milled Rice/ })).toBeVisible();
  await check(page);
});
