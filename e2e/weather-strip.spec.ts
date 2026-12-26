import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { addDemo, noSideScroll, watchErrors } from './helpers';

/** The Trip overview's weather cards: each whole and readable, however long the trip. */
test.use({ serviceWorkers: 'block' });

const iso = (i: number) => {
  const d = new Date();
  d.setDate(d.getDate() + i);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Made-up weather for the next 16 days, with the widest temperatures. */
async function madeUpWeather(page: Page) {
  await page.context().route((u) => u.hostname !== 'localhost', (r) => r.abort());
  await page.context().route('https://api.open-meteo.com/**', (route) => {
    const time = Array.from({ length: 16 }, (_, i) => iso(i));
    const hours = time.flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`));
    return route.fulfill({
      json: {
        daily: { time, weather_code: time.map(() => 95), temperature_2m_max: time.map(() => -10), temperature_2m_min: time.map(() => -21) },
        hourly: { time: hours, temperature_2m: hours.map(() => -15), weather_code: hours.map(() => 3) },
      },
    });
  });
}

/** Import a made-up trip of `n` days starting today, and open its overview. */
async function openTrip(page: Page, n: number) {
  const trip = JSON.parse(readFileSync('src/model/demo-trip.json', 'utf8'));
  const day = trip.days[1];
  Object.assign(trip, {
    id: 'made-up-long', name: 'Made-up trip', startDate: iso(0), endDate: iso(n - 1), bookings: [], expenses: [], checklist: [], shopping: [],
    days: Array.from({ length: n }, (_, i) => ({ ...day, id: `m${i}`, date: iso(i), stops: day.stops.map((s: { id: string }) => ({ ...s, id: `${s.id}-${i}` })) })),
    planOrder: Array.from({ length: n }, (_, i) => `m${i}`),
  });
  await addDemo(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /^Import/ }).first().click();
  await (await chooser).setFiles({ name: 'made-up.trip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(trip)) });
  await page.waitForURL(/made-up-long/);
  await page.goto('./#/trip/made-up-long/itinerary');
  await page.getByRole('button', { name: /^Trip overview/ }).click();
  await expect(page.locator('.wxdays li')).toHaveCount(n);
  await expect(page.locator('.wxdays .tt').last()).toHaveText('-10° / -21°');
}

for (const width of [320, 384]) {
  test(`a 12-day trip at ${width} px: no card overlaps, and the strip scrolls to the last`, async ({ page }) => {
    const errs = watchErrors(page);
    await page.setViewportSize({ width, height: 800 });
    await madeUpWeather(page);
    await openTrip(page, 12);
    const cards = await page.locator('.wxdays button').evaluateAll((els) => els.map((b) => {
      const r = b.getBoundingClientRect();
      const inside = [...b.children].every((c) => {
        const q = c.getBoundingClientRect();
        return q.left >= r.left && q.right <= r.right && c.scrollWidth <= c.clientWidth + 1;
      });
      return { left: r.left, right: r.right, inside };
    }));
    cards.forEach((c, i) => {
      expect(c.inside, `card ${i + 1} holds its text`).toBe(true);
      if (i) expect(c.left, `card ${i + 1} starts after card ${i}`).toBeGreaterThanOrEqual(cards[i - 1].right);
    });
    const strip = page.locator('.wxdays');
    await strip.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    const last = page.getByRole('button', { name: /^Day 12: Thunderstorms/ });
    await expect(last).toBeInViewport({ ratio: 1 });
    await noSideScroll(page);
    await last.click();
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.wxdetail .wxhours li')).toHaveCount(24);
    await noSideScroll(page);
    await errs.check();
  });
}

test('a 3-day trip shows every card at once, and a tap opens its hours', async ({ page }) => {
  await page.setViewportSize({ width: 384, height: 800 });
  await madeUpWeather(page);
  await openTrip(page, 3);
  for (const n of [1, 2, 3]) await expect(page.getByRole('button', { name: `Day ${n}: Thunderstorms` })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: /^Day 2: Thunderstorms/ }).click();
  await expect(page.locator('.wxdetail .wxhours li')).toHaveCount(24);
});
