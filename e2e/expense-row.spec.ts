import { expect, test } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';

test('a card expense still waiting for its charge keeps its name readable', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'expenses');
  await page.getByRole('button', { name: 'Add expense' }).first().click();
  await page.getByLabel('Amount', { exact: true }).fill('33000');
  await page.getByRole('button', { name: 'EUR', exact: true }).click();
  await page.getByRole('radio', { name: /Card/ }).click();
  await page.getByLabel('Note', { exact: true }).fill('Harbour Sailing Lessons');
  await page.getByRole('button', { name: 'Add expense' }).last().click();
  const row = page.getByRole('button', { name: /^Edit Harbour Sailing Lessons/ });
  await expect(row).toContainText('+ Add BND charged');

  for (const width of [412, 384, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const seen = await row.evaluate((el) => {
      const text = el.querySelector('.what')!.firstChild as Text;
      // A word broken over two lines has more than one box.
      const broken = [...text.data.matchAll(/\S+/g)].filter((m) => {
        const r = document.createRange();
        r.setStart(text, m.index);
        r.setEnd(text, m.index + m[0].length);
        return r.getClientRects().length > 1;
      }).map((m) => m[0]);
      return { broken };
    });
    expect.soft(seen.broken, `words broken up at ${width} px`).toEqual([]);
    await noSideScroll(page);
  }
  await errs.check();
});
