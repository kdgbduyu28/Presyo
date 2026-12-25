import { expect, type Page, test as base } from '@playwright/test';

/** The app draws map tiles from here; they are blocked too, but asking for them is fine. */
const TILES = 'https://tile.openstreetmap.org';

export const test = base.extend<{ guard: void }>({
  // Runs for every test: nothing leaves this machine, no screen may throw, and it is always the same day.
  guard: [
    async ({ page, context, baseURL }, run) => {
      const outside: string[] = [];
      const crashes: string[] = [];
      const local = new URL(baseURL!).origin;
      await context.route(
        (url) => /^https?:$/.test(url.protocol) && url.origin !== local,
        (route) => {
          const url = route.request().url();
          if (new URL(url).origin !== TILES) outside.push(url);
          return route.abort();
        },
      );
      page.on('pageerror', (e) => crashes.push(e.message));
      await page.clock.setFixedTime('2026-12-25T10:00:00+08:00');

      await run();

      expect(crashes, 'errors thrown in the page').toEqual([]);
      expect(outside, 'requests to other hosts').toEqual([]);
    },
    { auto: true },
  ],
});

/** Opens the app as someone who already picked Quezon City. Settings changed later survive a reload. */
export async function open(page: Page, path: string, prefs: Record<string, unknown> = {}) {
  await page.addInitScript((saved) => {
    for (const [key, value] of Object.entries(saved)) {
      if (localStorage.getItem(key) == null) localStorage.setItem(key, JSON.stringify(value));
    }
  }, { 'presyo.spot.v1': { lat: 14.67656, lng: 121.05968, via: 'pick' }, 'presyo.prefs.v1': prefs });
  await page.goto(path);
}

export const ADAMS = { code: '012801000', name: 'Adams', lat: 18.45066, lng: 120.92114 };

export { expect };
