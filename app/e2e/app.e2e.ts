import type { Page } from '@playwright/test';

import { expect, open, test } from './fixtures';

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Sections' });
const rice = (page: Page) => page.getByRole('button', { name: /^Well Milled Rice/ });

test('first visit: choose a city, then see its prices', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Where do you buy?' })).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Search city or town' });
  await search.fill('zzz');
  await expect(page.getByText('No city or town matches “zzz”.')).toBeVisible();
  await search.fill('quezon');
  await page.getByRole('button', { name: 'Quezon City, Metro Manila' }).click();

  await expect(rice(page)).toHaveAccessibleName('Well Milled Rice, ₱50.00/kg, up 2.0%');
  await expect(page.getByRole('button', { name: 'Location: Quezon City, Metro Manila. Change' })).toBeVisible();
});

test('older prices say when they are from, in Philippine time', async ({ page }) => {
  await open(page, '/');
  await expect(page.getByRole('button', { name: /^Tomato/ })).toHaveAccessibleName(/as of Dec 20/);
  await expect(rice(page)).not.toHaveAccessibleName(/as of/);
  await expect(page.getByText(/updated Dec 25/)).toBeVisible();
});

test('search finds Filipino names, and an item opens with its chart', async ({ page }) => {
  await open(page, '/');
  const search = page.getByRole('textbox', { name: 'Search prices' });
  await search.fill('sibuyas');
  await expect(page.getByText('1 found')).toBeVisible();
  const onion = page.getByRole('button', { name: /^Red Onion, Vegetables/ });
  await onion.click();

  const sheet = page.getByRole('dialog', { name: 'Red Onion' });
  await expect(sheet.getByRole('img', { name: /^Price chart, Dec 1 to Dec 24\. .*Latest ₱130\.00 on Dec 24\.$/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(onion).toBeFocused();

  await search.fill('zzz');
  await expect(page.getByText('No matches for “zzz”.')).toBeVisible();
});

test('an alert watches the area average, checks what is typed and shows on Today', async ({ page }) => {
  await open(page, '/?tab=rice');
  await page.getByRole('button', { name: /^Well Milled Rice, Local/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Well Milled Rice (local)' });
  await sheet.getByRole('button', { name: 'Alert me when it drops' }).click();
  await expect(sheet.getByText('This alert follows the area average of Well Milled Rice (local), now ₱50.00 /kg.')).toBeVisible();

  const target = sheet.getByRole('textbox', { name: 'Target price in pesos' });
  await target.fill('abc');
  await sheet.getByRole('button', { name: 'Set alert' }).click();
  await expect(sheet.getByRole('alert')).toHaveText('Type a price above zero, like 45 or 1,299.50.');
  // below the average, though this market already sells for less
  await target.fill('49');
  await sheet.getByRole('button', { name: 'Set alert' }).click();
  await expect(sheet.getByText(/Alert at/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Change' }).click();
  await target.fill('60');
  await sheet.getByRole('button', { name: 'Set alert' }).click();
  await expect(sheet.getByText(/Target reached:/)).toBeVisible();
  // push isn't set up on this server
  await expect(sheet.getByRole('button', { name: /notify me/ })).toHaveCount(0);

  await sheet.getByRole('button', { name: 'Close' }).click();
  await tabs(page).getByRole('button', { name: 'Today' }).click();
  await expect(page.getByRole('button', { name: /^Well Milled Rice is ₱50\/kg — at or below your ₱60 target/ })).toBeVisible();
});

test('links from notifications open the item, or say it is gone', async ({ page }) => {
  await open(page, '/?tab=rice&alert=rice_well_milled');
  await expect(page.getByRole('dialog', { name: 'Well Milled Rice (local)' })).toBeVisible();
  await page.goto('/?tab=rice&alert=no_such_item');
  await expect(page.getByText('That item has no recent price in this area.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('eggs per tray, in Filipino too', async ({ page }) => {
  await open(page, '/', { eggs: 'tray', lang: 'fil' });
  await expect(page.getByRole('button', { name: /^Itlog/ })).toHaveAccessibleName(/₱240\.00\/tray/);
});

test('amounts can be typed with a comma', async ({ page }) => {
  await open(page, '/?tab=forex');
  await page.getByRole('textbox', { name: 'Amount in USD' }).fill('1,200');
  await expect(page.getByText('₱69,600.00')).toBeVisible();
});

test('gadget price history can be read with the arrow keys', async ({ page }) => {
  await open(page, '/?tab=gadgets');
  await page.getByRole('button', { name: /^iPhone 17/ }).first().click();
  const chart = page.getByRole('dialog', { name: 'iPhone 17' }).getByRole('slider', { name: 'Price history from Dec 1 to Dec 24' });
  await expect(chart).toHaveAttribute('aria-valuetext', 'Dec 24: Beyond the Box ₱54,990, Apple Store ₱57,990');
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-valuetext', 'Dec 1: Apple Store ₱57,990, Beyond the Box ₱57,990');
  await page.keyboard.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuetext', /^Dec 10: Beyond the Box ₱54,990/);
});

test.describe('when data does not load', () => {
  test('prices: says so, and Retry loads them', async ({ page }) => {
    await page.route('**/data/summary/ncr.json', (route) => route.abort());
    await open(page, '/');
    const failed = page.getByRole('alert').filter({ hasText: 'Couldn’t load the latest data' });
    await expect(failed).toBeVisible();
    await expect(page.getByText(/No food price data/)).toHaveCount(0);

    await page.unroute('**/data/summary/ncr.json');
    await failed.getByRole('button', { name: 'Retry' }).click();
    await expect(rice(page)).toBeVisible();
    await expect(failed).toHaveCount(0);
  });

  test('the list of markets: no endless spinner', async ({ page }) => {
    await page.route('**/data/markets.json', (route) => route.abort());
    await open(page, '/');
    await expect(page.getByRole('alert')).toBeVisible();
    await page.unroute('**/data/markets.json');
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(rice(page)).toBeVisible();
  });

  test('a page in place of the file leaves the saved copy in use', async ({ page }) => {
    await open(page, '/');
    await expect(rice(page)).toBeVisible();
    const saved = () => page.evaluate(() => localStorage.getItem('presyo.cache.summary/ncr.json'));
    await expect.poll(saved).toContain('rice_well_milled');

    await page.route('**/data/summary/ncr.json', (route) => route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><html></html>' }));
    await page.reload();
    await expect(rice(page)).toBeVisible();
    expect(await saved()).toContain('rice_well_milled');
  });
});

test.describe('settings', () => {
  test('dark mode and Filipino apply at once and are remembered', async ({ page }) => {
    await open(page, '/settings');
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveCSS('color', 'rgb(236, 238, 233)');
    await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Filipino', exact: true }).click();
    await expect(title).toHaveText('Mga Setting');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fil');

    await page.reload();
    await expect(title).toHaveText('Mga Setting');
    await expect(title).toHaveCSS('color', 'rgb(236, 238, 233)');
  });

  test('a tab can be hidden with the keyboard', async ({ page }) => {
    await open(page, '/');
    await page.getByRole('button', { name: 'Settings' }).click();
    const toggle = page.getByRole('switch', { name: 'Show Rice tab' });
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).not.toBeChecked();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(tabs(page).getByRole('button', { name: 'Fuel', exact: true })).toBeVisible();
    await expect(tabs(page).getByRole('button', { name: 'Rice', exact: true })).toHaveCount(0);
  });

  test('notifications are offered only where the server has them set up', async ({ page }) => {
    const section = page.getByRole('heading', { name: 'Price alert notifications' });
    // This server has no /api/push, so it answers with the app's page.
    const asked = page.waitForResponse('**/api/push');
    await open(page, '/settings');
    await asked;
    await expect(page.getByRole('heading', { name: 'Appearance' })).toBeVisible();
    await expect(section).toHaveCount(0);

    let publicKey: string | null = null;
    await page.route('**/api/push', (route) => route.fulfill({ json: { publicKey } }));
    const askedAgain = page.waitForResponse('**/api/push');
    await page.reload();
    await askedAgain;
    await expect(page.getByRole('heading', { name: 'Appearance' })).toBeVisible();
    await expect(section).toHaveCount(0);

    publicKey = 'test-key';
    await page.reload();
    await expect(section).toBeVisible();
  });
});
