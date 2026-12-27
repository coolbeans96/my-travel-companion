import { expect, test } from '@playwright/test';
import { addDemo } from './helpers';

const TABS = [
  ['today', 'Today', ''],
  ['itinerary/overview', 'Plan', ''], ['bookings', 'Bookings', 'Add booking'], ['expenses', 'Expenses', 'Add expense'],
  ['places', 'Places', 'Add place'], ['shopping', 'Shopping', ''], ['packing', 'Packing', ''], ['phrases', 'Phrases', 'Edit'], ['settings', 'Trip settings', ''],
] as const;

for (const width of [320, 412])
  test(`every section has the same header at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await addDemo(page);
    const seen: unknown[] = [];
    for (const [tab, title, button] of TABS) {
      await page.goto('./#/trip/demo-lisbon-porto/' + tab);
      if (tab.startsWith('itinerary')) await page.locator('.days .ov').click();
      const head = page.locator('main .dayhero', { has: page.locator('.hd-row') });
      await expect(head.getByRole('heading', { level: 2 })).toHaveText(title);
      // Plan has its days on this line instead.
      if (title !== 'Plan') await expect(head.locator('.hd-name .meta')).toHaveText(/\w/);
      if (button) await expect(head.locator('.hd-row').getByRole('button', { name: button, exact: true })).toBeVisible();
      const m = await head.evaluate((el) => {
        const p = el.getBoundingClientRect();
        const icon = el.querySelector('.hd-row > .ic svg')!.getBoundingClientRect();
        const h = el.querySelector('h2')!;
        const b = el.querySelector('.hd-row > button')?.getBoundingClientRect();
        return {
          same: [p.left, p.right, icon.left - p.left, icon.width, h.getBoundingClientRect().left - p.left].map(Math.round).join() + getComputedStyle(h).fontSize,
          gap: b ? Math.round(p.right - b.right) : null,
          cut: [...el.querySelectorAll<HTMLElement>('button, h2')].some((x) => x.scrollWidth > x.clientWidth + 1),
          page: document.documentElement.scrollWidth,
        };
      });
      seen.push(m.same);
      if (m.gap !== null) expect(m.gap, `${title}: its button's distance from the edge`).toBe(13);
      expect(m.cut, `${title}: cut off`).toBe(false);
      expect(m.page).toBe(width);
    }
    expect(new Set(seen).size, seen.join(' | ')).toBe(1);
  });

test('the packing header follows whoever’s list is showing', async ({ page }) => {
  await addDemo(page);
  await page.goto('./#/trip/demo-lisbon-porto/packing');
  const head = page.locator('main .dayhero');
  await expect(head).toContainText('1 of 6 packed');
  await head.getByRole('button', { name: 'Ana' }).click();
  await expect(head).toContainText('1 of 3 packed');
  await expect(head.getByRole('button', { name: 'Ana' })).toHaveAttribute('aria-pressed', 'true');
});

for (const colorScheme of ['dark', 'light'] as const)
  for (const width of [320, 412])
    test.describe(`${colorScheme}, ${width} px`, () => {
      test.use({ colorScheme, viewport: { width, height: 800 } });
      test('Today during the trip: the shared header, then a day card that folds as on Plan', async ({ page }) => {
        // A long date: it still fits on one line.
        await page.clock.install({ time: new Date(2027, 8, 29, 10, 0) });
        await addDemo(page);
        await page.goto('./#/trip/demo-lisbon-porto/today');
        // Before the trip: the fold arrow is at the right edge of its box.
        const todo = page.locator('.today details.fold', { hasText: 'To-do list' });
        const short = await todo.evaluate((el) => {
          const [h, sum] = [el.querySelector('h3')!, el.querySelector('summary')!].map((x) => x.getBoundingClientRect());
          return sum.right - h.right;
        });
        expect(short).toBeLessThan(40);

        await page.getByRole('button', { name: 'Start the demo now' }).click();
        const head = page.locator('main .dayhero', { has: page.locator('.hd-row') });
        await expect(head.getByRole('heading', { level: 2 })).toHaveText('Today');
        await expect(head.locator('.meta')).toHaveText('Wed 29 Sept');
        const m = await head.evaluate((el) => {
          const [p, b, d] = [el, el.querySelector('.hd-row > .btn')!, el.querySelector('.meta')!].map((x) => x.getBoundingClientRect());
          return { gap: Math.round(p.right - b.right), lines: Math.round(d.height / 21), tall: b.height };
        });
        expect(m).toEqual({ gap: 13, lines: 1, tall: 44 });

        const card = page.locator('.today .dh-card');
        await expect(card.getByRole('heading', { name: /^Day 1: Arrive/ })).toBeVisible();
        const fold = card.getByRole('button', { name: /^Summary of Day 1/ });
        await expect(card.getByText(/^Stay: /)).toBeVisible();
        await fold.click();
        await expect(fold).toHaveAttribute('aria-expanded', 'false');
        await expect(card.getByText(/^Stay: /)).toHaveCount(0);

        // The next stop's card lines up with the ones above, and its buttons match each other.
        const look = await page.locator('.nextup').evaluate((el) => {
          const [a, b] = [el, document.querySelector('.dh-card')!].map((x) => [x.getBoundingClientRect().left, x.getBoundingClientRect().right, getComputedStyle(x).borderTopLeftRadius].join());
          return { aligned: a === b, corners: [...new Set([...el.querySelectorAll('.primary, .btn')].map((x) => getComputedStyle(x).borderTopLeftRadius))] };
        });
        expect(look).toEqual({ aligned: true, corners: ['10px'] });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

        // Open again on coming back, as on Plan.
        await head.getByRole('link', { name: 'Full day' }).click();
        await expect(page.locator('.tl')).toBeVisible();
        await page.goBack();
        await expect(card.getByText(/^Stay: /)).toBeVisible();
      });
    });
