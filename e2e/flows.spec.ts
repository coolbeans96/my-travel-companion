import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, today, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';

test('every page of the demo trip opens without errors', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  for (const p of ['', 'today', 'itinerary', 'itinerary/1', 'places', 'shopping', 'packing', 'bookings', 'expenses', 'phrases', 'settings']) {
    await page.goto('./' + T + p);
    await expect(page.locator('main')).toBeVisible();
    await noSideScroll(page);
  }
  await errs.check();
});

test('create a trip, add a stop, tick it off on the day', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('./#/new');
  const start = await today(page);
  await page.getByLabel('Trip name').fill('Test weekend');
  await page.getByLabel('First day').fill(start);
  await page.getByLabel('Last day').fill(start);
  await page.getByLabel('Name', { exact: true }).fill('Sam');
  await page.getByRole('button', { name: 'Create trip' }).click();
  await expect(page.getByText('Test weekend').first()).toBeVisible();

  const tripUrl = page.url().replace(/#\/trip\/([^/]+).*/, '#/trip/$1/');
  await page.goto(tripUrl + 'itinerary/1');
  await page.getByRole('button', { name: 'Add one stop' }).click();
  await page.getByLabel('Place').fill('Corner bakery');
  await page.getByRole('button', { name: 'Add stop' }).click();
  await expect(page.locator('li.stop h3', { hasText: 'Corner bakery' })).toBeVisible();

  await page.getByLabel('Done: Corner bakery').check();
  await expect(page.locator('li.stop.done', { hasText: 'Corner bakery' })).toBeVisible();
  await expect(page.locator('.tl-count')).toContainText('1 of');

  await page.reload();
  await expect(page.getByLabel('Done: Corner bakery')).toBeChecked();
  await errs.check();
});

test('add an expense', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'expenses');
  await page.getByRole('button', { name: 'Add expense' }).first().click();
  await page.getByLabel('Amount', { exact: true }).fill('12.50');
  // The category comes first; "What for" is only there for older expenses.
  await expect(page.getByLabel('What for')).toHaveCount(0);
  await page.getByRole('group', { name: 'Category' }).getByRole('button', { name: /Food/ }).click();
  await page.getByLabel('Note', { exact: true }).fill('Test lunch');
  await page.getByRole('button', { name: 'Add expense' }).last().click();
  await expect(page.getByRole('button', { name: /^Edit Test lunch/ })).toBeVisible();

  // Without a note, the category names it.
  await page.getByRole('button', { name: 'Add expense' }).first().click();
  await page.getByLabel('Amount', { exact: true }).fill('8');
  await page.getByRole('group', { name: 'Category' }).getByRole('button', { name: /Food/ }).click();
  await page.getByRole('button', { name: 'Add expense' }).last().click();
  await expect(page.getByRole('button', { name: /^Edit Food/ })).toBeVisible();
  await noSideScroll(page);
  await errs.check();
});

test('an older expense keeps its What for and business when edited', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'expenses');
  const row = page.getByRole('button', { name: /^Edit Metro cards/ });
  await expect(row).toContainText('Metro Lisboa');
  await row.click();
  await expect(page.getByLabel('What for')).toHaveValue('Metro cards');
  await expect(page.getByLabel('Note', { exact: true })).toHaveValue('Metro Lisboa');
  await page.getByLabel('Note', { exact: true }).fill('Metro Lisboa, two cards');
  await page.getByRole('button', { name: /^Save/ }).last().click();
  await expect(row).toContainText('Metro Lisboa, two cards');
  await errs.check();
});

test('add a shopping item and tick it', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'shopping');
  await page.getByRole('textbox').first().fill('Test souvenir');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('form.editor').getByRole('button', { name: 'Save', exact: true }).click();
  const box = page.getByLabel('Test souvenir: bought');
  await box.check();
  await expect(box).toBeChecked();
  await errs.check();
});

test('export a trip file and import it into an empty phone', async ({ page, browser }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  // Rename it first, so the import below can only pass by bringing this exact file in.
  await page.goto('./' + T + 'settings');
  await page.getByLabel('Trip name').fill('Exported test trip');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Exported test trip').first()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export trip file' }).click();
  const file = await (await download).path();

  // A second phone, which has only its own copy of the demo.
  const other = await (await browser.newContext()).newPage();
  await other.goto('./');
  await expect(other.getByText('Lisbon and Porto (demo)').first()).toBeVisible();
  const chooser = other.waitForEvent('filechooser');
  await other.getByRole('button', { name: 'Import' }).first().click();
  await (await chooser).setFiles(file);
  await other.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(other.getByText('Exported test trip').first()).toBeVisible();
  await errs.check();
});

test('works offline after the first visit', async ({ page, context }) => {
  await addDemo(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now served through the offline copy
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Lisbon and Porto (demo)').first()).toBeVisible();
  await page.goto('./' + T + 'itinerary/1');
  await expect(page.locator('li.stop').first()).toBeVisible();
});

test('bookings fold into a compact list and open one at a time', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  const cards = page.locator('article.bk');
  await expect(cards.first()).toBeVisible();
  const total = await cards.count();
  expect(total).toBeGreaterThan(1);

  await page.getByRole('button', { name: 'Compact' }).click();
  await expect(page.locator('article.bk.folded')).toHaveCount(total);
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0);

  await page.locator('.bk-fold').first().click();
  await expect(page.locator('article.bk.folded')).toHaveCount(total - 1);
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(1);
  await page.getByRole('button', { name: /^Fold / }).click();
  await expect(page.locator('article.bk.folded')).toHaveCount(total);

  // Remembered on this phone.
  await page.reload();
  await expect(page.locator('article.bk.folded')).toHaveCount(total);
  await page.getByRole('button', { name: 'Show details' }).click();
  await expect(page.locator('article.bk.folded')).toHaveCount(0);
  await noSideScroll(page);
  await errs.check();
});

test('a booking with a ticket file shows a paperclip, also in compact view', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await expect(page.locator('.clip')).toHaveCount(0);

  const first = page.locator('article.bk').first();
  await first.getByRole('button', { name: /^Edit / }).click();
  await page.locator('form.editor input[type=file]').setInputFiles({
    name: 'ticket.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  await expect(page.locator('form.editor .filelist li')).toHaveCount(1);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await expect(page.getByRole('img', { name: '1 file attached' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Compact' }).click();
  await expect(page.locator('article.bk.folded .clip')).toHaveCount(1);
  await errs.check();
});

/** A one-page PDF with a line of text, small enough to write by hand. */
function tinyPdf(): Buffer {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '', // content stream, filled below
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const text = 'BT /F1 24 Tf 40 100 Td (Boarding pass) Tj ET';
  objs[3] = `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

test('a PDF ticket opens full-screen in the app, without downloading', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  let downloads = 0;
  page.on('download', () => { downloads++; });

  const first = page.locator('article.bk').first();
  await first.getByRole('button', { name: /^Edit / }).click();
  await page.locator('form.editor input[type=file]').setInputFiles({ name: 'pass.pdf', mimeType: 'application/pdf', buffer: tinyPdf() });
  await expect(page.locator('form.editor .filelist li')).toHaveCount(1);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Show pass.pdf full-screen' }).click();
  const viewer = page.locator('dialog.viewer');
  await expect(viewer.getByRole('img', { name: 'pass.pdf, page 1' })).toBeVisible();
  const w = await viewer.getByRole('img', { name: 'pass.pdf, page 1' }).evaluate((img: HTMLImageElement) => img.naturalWidth);
  expect(w).toBeGreaterThan(300);
  await expect(viewer.getByRole('button', { name: 'Save a copy' })).toBeVisible();
  await viewer.getByRole('button', { name: 'Close' }).click();
  await expect(viewer).not.toBeVisible();
  expect(downloads).toBe(0);
  await expect(page).toHaveURL(/bookings/);
  await errs.check();
});

test('edit and remove your own items on the to-book-or-buy list', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'itinerary');
  const list = page.locator('.box.hot');

  await list.getByRole('button', { name: 'Edit “eSIM or roaming for both phones”' }).click();
  await list.getByLabel('Item', { exact: true }).fill('eSIM for both phones');
  await list.getByLabel('Note').fill('Buy before you fly');
  await noSideScroll(page);
  await list.getByRole('button', { name: 'Save' }).click();
  await expect(list.getByText('eSIM for both phones')).toBeVisible();
  await expect(list.getByText('Buy before you fly')).toBeVisible();

  // An empty name isn't saved.
  await list.getByRole('button', { name: 'Edit “eSIM for both phones”' }).click();
  await list.getByLabel('Item', { exact: true }).fill('  ');
  await list.getByRole('button', { name: 'Save' }).click();
  await expect(list.getByRole('alert')).toContainText('Say what to book or buy');
  await list.getByRole('button', { name: 'Remove' }).click();
  await expect(list.getByText('eSIM for both phones')).toHaveCount(0);

  // Bookings on the list are changed on the Bookings page, so they have no edit button.
  await expect(list.locator('a.t')).not.toHaveCount(0);
  await expect(list.locator('li:has(a.t) button')).toHaveCount(0);
  await errs.check();
});

test('a booking to buy on the day shows as To buy, and ticking it off can be undone', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await page.getByRole('button', { name: 'Add booking' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Train to Nara');
  await page.getByLabel('Type', { exact: true }).fill('Train');
  await page.getByLabel('Status', { exact: true }).selectOption('To buy on the day');
  await expect(page.getByText('Give it the date you’ll buy it')).toBeVisible();
  await page.getByRole('button', { name: 'Change the days it shows on' }).click();
  await page.locator('.editing .chip', { hasText: 'Day 2' }).click();
  await page.locator('.editing').getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: '1 to buy on the day' }).click();
  await expect(page.locator('.bk')).toHaveCount(1);
  await expect(page.locator('.bk .badge')).toHaveText('TO BUY');
  await noSideScroll(page);

  await page.goto('./' + T + 'itinerary/2');
  await expect(page.locator('.tixcard', { hasText: 'Train to Nara' }).locator('.tag')).toHaveText('To buy');

  await page.goto('./' + T + 'itinerary');
  const tick = page.getByRole('checkbox', { name: 'Buy on the day: Train to Nara: done' });
  await tick.click();
  await expect(tick).toBeChecked();
  await expect(page.locator('.tixline', { hasText: 'Train to Nara' }).locator('.tag')).toHaveText('✓ Booked');
  await tick.click();
  await expect(page.locator('.tixline', { hasText: 'Train to Nara' }).locator('.tag')).toHaveText('To buy');
  await errs.check();
});

test('forms and their messages show on screen, and nothing is lost by a stray tap', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);

  // The new booking form scrolls into view.
  await page.goto('./' + T + 'bookings');
  await page.getByRole('button', { name: 'Add booking' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toBeInViewport();

  // Deleting a ticket file asks first.
  await page.locator('.editing input[type=file]').setInputFiles({
    name: 'ticket.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  const x = page.getByRole('button', { name: 'Remove ticket.pdf' });
  await x.click();
  // In the message itself: the form behind it has a Cancel too, and is there first.
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(x).toBeVisible();
  await x.click();
  await page.getByRole('button', { name: 'Delete file' }).click();
  await expect(x).toHaveCount(0);

  // A missing amount says so next to the button.
  await page.goto('./' + T + 'expenses');
  await page.getByRole('button', { name: 'Add expense' }).first().click();
  await page.getByRole('button', { name: 'Add expense' }).last().click();
  await expect(page.getByText('Enter the amount paid')).toBeInViewport();

  // The emergency number stays on one line.
  await page.goto('./' + T + 'phrases');
  await page.getByRole('button', { name: 'Emergency card' }).click();
  const box = await page.locator('.sos-nums b').first().boundingBox();
  expect(box!.height).toBeLessThan(60);
  await errs.check();
});

test('closing the share sheet doesn’t count as a backup', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Android' });
    navigator.canShare = () => true;
    navigator.share = async () => { throw new DOMException('closed', 'AbortError'); };
  });
  await addDemo(page);
  await page.goto('./#/');
  await page.getByRole('button', { name: 'Export Lisbon' }).click();
  await expect(page.locator('.toast', { hasText: 'Export cancelled' })).toBeVisible();
});

test('a tall emergency card scrolls to its top, and its phrases can be played', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 420 });
  await page.addInitScript(() => {
    speechSynthesis.speak = (u) => { document.title = `said ${u.text}`; };
  });
  await addDemo(page);
  await page.goto('./' + T + 'phrases');
  await page.getByRole('button', { name: 'Emergency card' }).click();
  const card = page.locator('.sc-body');
  await expect(card).toBeVisible();
  const gap = await card.evaluate((el) => {
    el.scrollTop = 0;
    return { tall: el.scrollHeight > el.clientHeight, above: el.getBoundingClientRect().top - el.firstElementChild!.getBoundingClientRect().top };
  });
  expect(gap.tall).toBe(true);
  expect(gap.above).toBeLessThanOrEqual(0);
  await card.getByRole('button', { name: 'Say “Help!”' }).click();
  await expect(page).toHaveTitle('said Socorro!');
});

test('the offline notice goes away by itself', async ({ page, context }) => {
  await addDemo(page);
  await context.setOffline(true);
  await expect(page.locator('.pwa-offline')).toBeVisible();
  await expect(page.locator('.pwa-offline')).toHaveCount(0, { timeout: 9000 });
  await context.setOffline(false);
});

test('works out a cash rate from an exchange', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'expenses');
  await page.getByRole('button', { name: /EUR rate from an exchange/ }).click();
  await page.getByLabel('I gave').fill('500');
  await page.getByLabel('I got').fill('325');
  const rate = page.getByLabel('Cash rate: EUR per 1 BND');
  await expect(rate).toHaveValue('0.65');
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Save rates' }).click();
  await expect(page.getByLabel('I gave')).toHaveCount(0);
  await page.reload();
  await expect(rate).toHaveValue('0.65');
});

test('stops and travel details open and fold, in the detailed and compact views', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'today');
  // Nothing touches the bar at the top.
  await expect(page.locator('.nextup')).toBeVisible();
  const gap = await page.evaluate(() => {
    const main = document.getElementById('main')!;
    return main.querySelector('.nextup')!.getBoundingClientRect().top - document.querySelector('.tripbar')!.getBoundingClientRect().bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(12);

  await page.goto('./' + T + 'itinerary/2');
  const stops = page.locator('.tl .stop');
  const first = stops.first();
  const count = await stops.count();
  // Detailed: all open.
  await expect(page.getByRole('button', { name: /^Hide travel details/ })).toHaveCount(count - 1);
  await expect(first.locator('.links')).toBeVisible();
  await first.getByRole('button', { name: /^Hide details of/ }).click();
  await expect(first.locator('.links')).toHaveCount(0);
  await expect(page.locator('.tl .links')).toHaveCount(count - 1);
  await page.getByRole('button', { name: /^Hide travel details/ }).first().click();
  await expect(page.getByRole('button', { name: /^Hide travel details/ })).toHaveCount(count - 2);

  // Compact: all folded, and each opens on its own.
  await page.getByRole('button', { name: 'Compact' }).click();
  await expect(page.locator('.tl .links')).toHaveCount(0);
  await first.getByRole('button', { name: /^Show details of/ }).click();
  await expect(page.locator('.tl .links')).toHaveCount(1);
  await page.getByRole('button', { name: /^Show travel details/ }).first().click();
  await expect(page.locator('.tl .leave')).toHaveCount(1);
  await noSideScroll(page);
});

test('a day whose forecast has no temperatures shows a dash', async ({ page }) => {
  const errs = watchErrors(page);
  await page.route('https://api.open-meteo.com/**', (route) => {
    const time = Array.from({ length: 16 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() + i);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    // The demo starts tomorrow: its Day 3 comes back empty.
    const temps = (n: number) => time.map((_, i) => (i === 3 ? null : n));
    return route.fulfill({ json: { daily: { time, weather_code: temps(2), temperature_2m_max: temps(17), temperature_2m_min: temps(10) } } });
  });
  await addDemo(page);
  await page.goto('./' + T + 'itinerary');
  const cells = page.locator('.wxdays .tt');
  await expect(cells.nth(1)).toHaveText('17° / 10°');
  await expect(cells.nth(2)).toHaveText('—');
  // The same from the forecast saved on the phone.
  await page.reload();
  await expect(cells.nth(1)).toHaveText('17° / 10°');
  await expect(cells.nth(2)).toHaveText('—');
  await expect(page.getByText('NaN')).toHaveCount(0);
  await errs.check();
});

test('areas in Places fold, are remembered, and open when searching', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'places');
  const areas = page.locator('.pl-fold');
  await expect(areas.first()).toBeVisible();
  expect(await areas.count()).toBeGreaterThan(1);
  const rows = page.locator('.pl-row:visible');
  const places = await rows.count();

  // One area folds by itself, and stays folded after coming back.
  const market = page.locator('.pl-row', { hasText: 'Time Out Market Lisboa' });
  const its = page.locator('.pl-area', { has: market }).locator('.pl-fold');
  await its.click();
  await expect(market).toBeHidden();
  expect(await rows.count()).toBeGreaterThan(0);
  await page.reload();
  await expect(its).toHaveAttribute('aria-expanded', 'false');
  await expect(market).toBeHidden();

  // Searching shows matches in folded areas and categories; clearing it folds them again.
  await page.locator('.pl-cat').first().click();
  await expect(its).toBeHidden();
  await page.getByLabel('Search places').fill('time out');
  await expect(market).toBeVisible();
  await its.click();
  await expect(market).toBeHidden();
  await page.getByLabel('Search places').fill('time');
  await expect(market).toBeVisible();
  await page.getByLabel('Search places').fill('');
  await expect(market).toBeHidden();

  // All at once.
  await page.getByRole('button', { name: 'Fold all' }).click();
  await expect(rows).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Open all' }).click();
  await expect(rows).toHaveCount(places);
  await noSideScroll(page);

  // The day links beside a heading still open the day.
  await page.locator('.pl-area h4 .pl-days a').first().click();
  await expect(page).toHaveURL(/itinerary\/\d+$/);
  await errs.check();
});

test('a long note in Places is one line until tapped', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'places');
  const row = page.locator('.pl-row', { hasText: 'Time Out Market Lisboa' });
  await row.getByRole('button', { name: /^Edit / }).click();
  const text = 'Food hall with stalls from local chefs. Busy at lunch, so go early or late. Card only at most stalls, and open every day.';
  await page.getByLabel('Note', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const note = row.getByRole('button', { name: text });
  await expect(note).toHaveAttribute('aria-expanded', 'false');
  const short = (await note.boundingBox())!.height;
  expect(short).toBeLessThan(40);
  await noSideScroll(page);
  await note.click();
  await expect(note).toHaveAttribute('aria-expanded', 'true');
  expect((await note.boundingBox())!.height).toBeGreaterThan(short + 15);

  // The pencil is big enough to tap.
  const pencil = (await row.getByRole('button', { name: /^Edit / }).boundingBox())!;
  expect(Math.min(pencil.width, pencil.height)).toBeGreaterThanOrEqual(40);
  await errs.check();
});

test('web links in a booking can be tapped', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await page.getByRole('button', { name: 'Edit XY101 to Lisbon (fictional)' }).click();
  await page.getByLabel('Details').fill('Check in at https://example.com/check-in.');
  await page.getByLabel('Notes').fill('Bags: www.example.com/bags');
  await page.getByRole('button', { name: 'Save', exact: false }).first().click();
  const card = page.locator('article.bk', { hasText: 'XY101' });
  await expect(card.getByRole('link', { name: 'https://example.com/check-in' })).toHaveAttribute('href', 'https://example.com/check-in');
  await expect(card.getByRole('link', { name: 'www.example.com/bags' })).toHaveAttribute('href', 'https://www.example.com/bags');
  await noSideScroll(page);

  // Also under "On the day" in the plan.
  await page.goto('./' + T + 'itinerary/1');
  await expect(page.getByRole('link', { name: 'https://example.com/check-in' })).toBeVisible();
  await errs.check();
});

test('the day map shows only the kinds of pin chosen, and remembers them', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/2');
  const map = page.locator('.pinmap');
  const stops = map.locator('.mk-stop');
  const places = map.locator('.mk-place');
  const line = map.locator('.leaflet-overlay-pane path');
  await expect(stops.first()).toBeVisible();
  await expect(places.first()).toBeVisible();
  await expect(line).toHaveCount(1);
  const total = await stops.count();

  // Arrows show the order, and are drawn again after zooming (closer in, at least as many fit).
  const arrows = map.locator('.mk-arrow');
  await expect(arrows.first()).toBeVisible();
  const some = await arrows.count();
  const src = await map.locator('.leaflet-tile-pane img').first().getAttribute('src');
  const zoom = Number(src!.split('/')[3]);
  // On a phone there are no zoom buttons over the map: a double tap (or pinch) zooms.
  await expect(map.locator('.leaflet-control-zoom')).toHaveCount(0);
  await map.locator('.leaflet-container').dblclick({ position: { x: 20, y: 20 } });
  await expect(map.locator(`.leaflet-tile-pane img[src*="org/${zoom + 1}/"]`).first()).toBeAttached();
  await expect.poll(() => arrows.count()).toBeGreaterThanOrEqual(some);

  // Hiding the stops hides their line and arrows too; the places stay.
  const button = map.getByRole('button', { name: /^Filter/ });
  await expect(button).toHaveAccessibleName('Filter');
  await button.click();
  const list = page.getByRole('group', { name: 'Show on map' });
  await expect(list).not.toContainText(/\b0\b/);
  await list.getByLabel('Stops').uncheck();
  await expect(stops).toHaveCount(0);
  await expect(line).toHaveCount(0);
  await expect(arrows).toHaveCount(0);
  await expect(button).toHaveAccessibleName('Filter: 1 hidden');
  await expect(button).toHaveText('1');
  await expect(places.first()).toBeVisible();
  await noSideScroll(page);

  // Tapping elsewhere closes the list, and the choice is remembered.
  await page.locator('.dayhead h2').click();
  await expect(list).toHaveCount(0);
  await page.reload();
  await expect(places.first()).toBeVisible();
  await expect(stops).toHaveCount(0);

  // With everything hidden the map itself stays, also when the day is opened again.
  await button.click();
  for (const box of await list.getByRole('checkbox').all()) await box.uncheck();
  const pins = map.locator('.leaflet-marker-icon');
  // The map only asks for its pictures once it knows which place to show.
  const tiles = map.locator('.leaflet-tile-pane img');
  await expect(pins).toHaveCount(0);
  await expect(tiles.first()).toBeAttached();
  await page.reload();
  await expect(tiles.first()).toBeAttached();
  await expect(pins).toHaveCount(0);
  expect((await map.locator('.leaflet-container').boundingBox())!.height).toBeGreaterThan(200);
  await button.click();
  await list.getByLabel('Stops').check();
  await expect(stops).toHaveCount(total);
  await expect(line).toHaveCount(1);
  await errs.check();
});

/** The demo's Day 1 made today, at 10:00: 09:00 airport, ~10:20 hotel, 11:50 square, 13:20 Chiado, 15:50 dinner. */
/** The browser reports a fold just after the tap, so wait until this many boxes are saved before reloading. */
const foldsSaved = (page: Page, n: number) =>
  expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('tc.folded') ?? '[]').length)).toBe(n);

async function demoDayOne(page: Page) {
  await page.clock.install({ time: new Date(2027, 2, 3, 10, 0) });
  await addDemo(page);
  await page.goto('./' + T + 'today');
  await page.getByRole('button', { name: 'Start the demo now' }).click();
  await expect(page.getByRole('heading', { name: /^Today · Day 1/ })).toBeVisible();
}
const at = (page: Page, h: number, m: number) => page.clock.setSystemTime(new Date(2027, 2, 3, h, m)).then(() => page.reload());

test('Today: late for a stop, moving it, and undoing', async ({ page }) => {
  const errs = watchErrors(page);
  await demoDayOne(page);
  const now = page.locator('.td-now');
  const next = page.locator('.td-next');
  await expect(now.getByRole('heading')).toHaveText('Lisbon Airport, Terminal 1');
  await expect(next.getByRole('heading')).toHaveText('Example Hotel Baixa');
  // Ticked off: one line, and the box to tick moves to the next stop.
  await expect(next.getByRole('checkbox', { name: /^Done/ })).toHaveCount(0);
  await now.getByRole('checkbox', { name: /^Done/ }).click();
  await expect(now).toHaveCount(0);
  await expect(page.locator('.td-past')).toContainText('Lisbon Airport, Terminal 1');
  await expect(next.getByRole('checkbox', { name: 'Done: Example Hotel Baixa' })).toBeVisible();
  // Nothing to be late for but what's next.
  await page.getByRole('button', { name: 'Running late?' }).click();
  await expect(page.getByLabel(/I’m not at/)).toHaveCount(0);

  // Past its time but not there yet: still on screen, with the way to get there.
  await at(page, 10, 25);
  await expect(now.getByRole('heading')).toHaveText('Example Hotel Baixa');
  await expect(now.getByRole('link', { name: /^Directions/ })).toHaveAttribute('href', /google\.com\/maps\/dir/);
  await expect(next.getByRole('heading')).toHaveText('Praça do Comércio');
  await expect(page.getByText('+15m')).toHaveCount(0);
  await page.getByRole('button', { name: 'Running late?' }).click();
  const notYet = page.getByLabel('I’m not at Example Hotel Baixa yet, move it too');
  await expect(notYet).not.toBeChecked();
  await expect(page.getByText('Move the next 3 stops:')).toBeVisible();
  await notYet.check();
  await expect(page.getByText('Move the next 4 stops:')).toBeVisible();
  await expect(page.locator('.late-by .btn')).toHaveText(['+15m', '+30m', '+1hr', '−15m', '−30m']);
  await page.getByRole('button', { name: '15 minutes later' }).click();
  // It becomes Next again.
  await expect(next.getByRole('heading')).toHaveText('Example Hotel Baixa');
  await expect(next.locator('.td-when')).toContainText('10:35');
  await page.getByRole('button', { name: 'Undo time change' }).click();
  await expect(now.getByRole('heading')).toHaveText('Example Hotel Baixa');
  await expect(now.locator('.td-when')).toContainText('10:20');
  await expect(next.locator('.td-when')).toContainText('11:50');
  await expect(page.getByRole('button', { name: 'Undo time change' })).toHaveCount(0);
  await expect(notYet).not.toBeChecked();

  // Without the tick, only the later stops move.
  await page.getByRole('button', { name: '30 minutes later' }).click();
  await expect(next.locator('.td-when')).toContainText('12:20');
  await expect(now.locator('.td-when')).toContainText('10:20');
  // Never past midnight: +1 h from 16:20 is fine 7 times, then stops.
  for (let i = 0; i < 9; i++) await page.getByRole('button', { name: '1 hour later' }).click();
  await expect(page.locator('.toast')).toContainText('past midnight');
  await noSideScroll(page);
  await errs.check();
});

test('Today: the last stop stays until ticked off, then tonight’s stay', async ({ page }) => {
  await demoDayOne(page);
  await at(page, 16, 0);
  const now = page.locator('.td-now');
  await expect(now.getByRole('heading')).toHaveText('Dinner in Bairro Alto');
  await expect(now).toContainText('last stop today');
  await expect(page.getByText('Today’s plan is done')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Running late?' })).toHaveCount(0);
  const stay = page.locator('.td-tonight');
  await expect(stay).toContainText('Example Hotel Baixa');
  await expect(stay.getByRole('link')).toHaveAttribute('href', /maps\/dir\/\?api=1&destination=38\.\d+%2C-9\.\d+/);
  await now.getByRole('checkbox', { name: /^Done/ }).click();
  await expect(page.getByText('Today’s plan is done')).toBeVisible();
  await expect(now).toHaveCount(0);
  await expect(stay).toBeVisible();
});

test('Today: the order of the page, and boxes that fold and are remembered', async ({ page }) => {
  await demoDayOne(page);
  const top = async (sel: string) => (await page.locator(sel).first().boundingBox())!.y;
  const box = (title: string) => page.locator('.today details.fold', { has: page.locator('summary h3', { hasText: title }) });
  const order = [await top('.dayhead'), await top('.nextup'), await top('.daymap')];
  for (const t of ['Today’s tickets and bookings', 'Near today', 'Tomorrow']) order.push((await box(t).boundingBox())!.y);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await expect(page.locator('.today details.fold')).toHaveCount(3);

  await expect(box('Today’s tickets and bookings')).toHaveAttribute('open', '');
  for (const t of ['Near today', 'Tomorrow']) await expect(box(t)).not.toHaveAttribute('open', '');
  await expect(box('Near today').locator('summary')).toContainText('place');
  await expect(box('Tomorrow').locator('summary')).toContainText('09:00 Castelo de São Jorge');

  await box('Tomorrow').locator('summary').click();
  await expect(box('Tomorrow').getByRole('link', { name: 'See tomorrow' })).toBeVisible();
  await box('Near today').locator('summary').click();
  await box('Today’s tickets and bookings').locator('summary').click();
  await foldsSaved(page, 3);
  await page.reload();
  await expect(box('Tomorrow')).toHaveAttribute('open', '');
  await expect(box('Today’s tickets and bookings')).not.toHaveAttribute('open', '');
  await noSideScroll(page);

  // Tips and links to check are on the Full day page, whose own boxes still start open.
  await expect(page.getByText('Good to know')).toHaveCount(0);
  await expect(page.getByText('Check on the day')).toHaveCount(0);
  await page.getByRole('link', { name: 'Full day' }).click();
  await expect(page.getByRole('heading', { name: 'Good to know' })).toBeVisible();
  const check = page.locator('details.fold', { hasText: 'Check on the day' });
  await expect(check.getByRole('link')).toHaveCount(2);
  await expect(page.locator('details.fold.gm')).toHaveAttribute('open', '');
  await noSideScroll(page);
});

test('Today before the trip: countdown, to-do list, packing, then the hint and demo box', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'today');
  await expect(page.locator('.nextup')).toContainText('Your trip starts');
  const kids = await page.locator('.today > *').evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/^\W+/, '').slice(0, 10)));
  expect(kids).toEqual(['Your trip ', 'To-do list', 'Packing: 5', 'During the', 'Try the To']);
  await page.locator('summary', { hasText: 'To-do list' }).click();
  await page.locator('summary', { hasText: 'Packing' }).click();
  await foldsSaved(page, 2);
  await page.reload();
  await expect(page.locator('.today details.fold')).toHaveCount(2);
  await expect(page.locator('.today details.fold[open]')).toHaveCount(0);
});

test('Today for someone who can only view: no buttons that change the plan', async ({ page }) => {
  await page.route(/googleapis\.com|firebase/, (r) => r.abort());
  await demoDayOne(page);
  await expect(page.getByRole('button', { name: 'Running late?' })).toBeVisible();
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const open = indexedDB.open('travel-companion');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key: 'share:demo-lisbon-porto', value: { shareId: 'test', role: 'viewer', ownerName: 'Ana' } });
      tx.oncomplete = () => { open.result.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
  }));
  await page.reload();
  await expect(page.locator('.td-now').getByRole('link', { name: /^Directions/ })).toBeVisible();
  await expect(page.locator('.nextup').getByRole('button', { name: 'Running late?' })).toHaveCount(0);
  await expect(page.locator('.nextup').getByRole('checkbox')).toHaveCount(0);
  await expect(page.locator('.nextup .twrap, .nextup .tbtn, .nextup .lp-open')).toHaveCount(0);
  await expect(page.locator('.td-way')).toBeVisible();
  await expect(page.locator('.td-now .td-when')).toHaveText('09:00');
});

test('Today after ticking a stop off: untick it, add a stop, or go back to the hotel', async ({ page }) => {
  const errs = watchErrors(page);
  await demoDayOne(page);
  const now = page.locator('.td-now');
  const next = page.locator('.td-next');
  const past = page.locator('.td-past');
  const hotel = page.locator('.td-between').getByRole('link', { name: /^Back to hotel/ });

  // Ticking shows no message: the box itself unticks it.
  await now.getByRole('checkbox', { name: /^Done/ }).click();
  await expect(past).toContainText('Lisbon Airport');
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  // The tick doesn't carry over to the next stop.
  await expect(next.getByRole('checkbox')).not.toBeChecked();
  // The hotel is next anyway, so no second way there.
  await expect(hotel).toHaveCount(0);

  // Ticked by accident: untick.
  await expect(past.getByRole('checkbox')).toBeChecked();
  await past.getByRole('checkbox').click();
  await expect(now.getByRole('heading')).toHaveText('Lisbon Airport, Terminal 1');
  await expect(past).toHaveCount(0);

  await at(page, 11, 55);
  await now.getByRole('checkbox', { name: 'Done: Praça do Comércio' }).click();
  await expect(hotel).toHaveAttribute('href', /maps\/dir\/\?api=1&destination=38\.\d+%2C-9\.\d+/);

  // Added right after the ticked stop, so it's Next, also without a time.
  await page.getByRole('button', { name: '+ Add a stop' }).click();
  await noSideScroll(page);
  await page.getByLabel('Place', { exact: true }).fill('Corner bakery');
  await page.getByRole('button', { name: 'Add stop', exact: true }).click();
  await expect(next.getByRole('heading')).toHaveText('Corner bakery');
  await expect(page.locator('form.qstop')).toHaveCount(0);

  // After the last stop too, where the hotel is under Tonight.
  await at(page, 16, 0);
  await now.getByRole('checkbox', { name: /^Done/ }).click();
  await expect(page.getByText('Today’s plan is done')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Back to hotel/ })).toHaveCount(1);
  await page.getByRole('button', { name: '+ Add a stop' }).click();
  await page.getByLabel('Place', { exact: true }).fill('Late dessert');
  await page.getByRole('button', { name: 'Add stop', exact: true }).click();
  await expect(next.getByRole('heading')).toHaveText('Late dessert');
  await expect(page.getByText('Today’s plan is done')).toHaveCount(0);
  await errs.check();
});

test('Today: names open Google Maps, and the way to the next stop shows and can be changed', async ({ page }) => {
  const errs = watchErrors(page);
  await demoDayOne(page);
  await at(page, 11, 55);
  const next = page.locator('.td-next');
  for (const [where, name] of [['.td-now', 'Praça do Comércio'], ['.td-next', 'Chiado']]) {
    await expect(page.locator(where).getByRole('heading').getByRole('link', { name })).toHaveAttribute('href', /google\.com\/maps\/search/);
  }
  await expect(page.locator('.nextup').getByRole('link', { name: 'Google Maps' })).toHaveCount(0);

  // Between the two stops, not under the second.
  const between = page.locator('.td-between');
  const y = async (sel: string) => (await page.locator(sel).boundingBox())!.y;
  expect(await y('.td-now')).toBeLessThan(await y('.td-between'));
  expect(await y('.td-between')).toBeLessThan(await y('.td-next'));
  await expect(between.locator('.lp-open')).toContainText('Walk');
  await expect(next.getByRole('link', { name: 'Directions to Chiado' })).toHaveAttribute('href', /travelmode=walking/);
  await between.locator('.lp-open').click();
  await between.getByRole('button', { name: 'Close transport choices' }).click();
  await expect(between.locator('.legpick')).toHaveCount(0);
  await between.locator('.lp-open').click();
  await noSideScroll(page);
  await between.locator('.legpick li', { hasText: 'Taxi' }).getByRole('button', { name: 'Choose' }).click();
  // Choosing closes the list.
  await expect(between.locator('.legpick')).toHaveCount(0);
  await expect(between.locator('.lp-open')).toContainText('Taxi');
  await expect(next.getByRole('link', { name: 'Directions to Chiado' })).toHaveAttribute('href', /travelmode=driving/);
  // The same choice on the Full day page.
  await page.getByRole('link', { name: 'Full day' }).click();
  await expect(page.locator('.leg', { has: page.locator('b', { hasText: 'Taxi' }) })).toHaveCount(1);
  await errs.check();
});

test('adding a stop: type to find a saved place; messages with Undo can be closed', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/1');
  await page.getByRole('button', { name: '+ Add a stop' }).click();
  const form = page.locator('form.qstop');
  const matches = form.locator('.qs-matches');
  await expect(form.getByRole('button', { name: 'Choose from your list' })).toBeVisible();
  await expect(matches).toHaveCount(0);
  await form.getByLabel('Place', { exact: true }).fill('majestic cafe');
  await matches.getByRole('button', { name: /Majestic Café/ }).click();
  await expect(form.getByLabel('Place', { exact: true })).toHaveValue('Majestic Café');
  await expect(matches).toHaveCount(0);
  await noSideScroll(page);
  await form.getByRole('button', { name: 'Add stop', exact: true }).click();
  const added = page.locator('li.stop', { hasText: 'Majestic Café' });
  // It brought its pin along.
  await expect(added.getByRole('link', { name: 'Directions' })).toBeVisible();

  await added.getByRole('button', { name: 'Edit Majestic Café' }).click();
  await form.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('button', { name: 'Remove stop' }).click();
  await expect(page.locator('.toast')).toContainText('Stop removed');
  await page.getByRole('button', { name: 'Close this message' }).click();
  await expect(page.locator('.toast')).toHaveCount(0);
  await expect(added).toHaveCount(0);
  await errs.check();
});

test('adding a stop in between, on Today without ticking and on the day’s page', async ({ page }) => {
  const errs = watchErrors(page);
  await demoDayOne(page);
  await at(page, 11, 55);
  const add = async (name: string, time = '') => {
    if (time) await page.locator('form.qstop input[type="time"]').fill(time);
    await page.getByLabel('Place', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Add stop', exact: true }).click();
    await expect(page.locator('form.qstop')).toHaveCount(0);
  };
  await page.locator('.td-between').getByRole('button', { name: '+ Add a stop' }).click();
  await add('Corner bakery');
  await expect(page.locator('.td-now').getByRole('heading')).toHaveText('Praça do Comércio');
  await expect(page.locator('.td-next').getByRole('heading')).toHaveText('Corner bakery');

  // Before the first stop of the day.
  await at(page, 8, 0);
  await expect(page.locator('.td-now')).toHaveCount(0);
  await page.getByRole('button', { name: '+ Add a stop before this' }).click();
  await add('Early coffee');
  await expect(page.locator('.td-next').getByRole('heading')).toHaveText('Early coffee');

  // On the day's page, between any two stops.
  await page.goto('./' + T + 'itinerary/2');
  const names = page.locator('.tl .stop h3');
  // The name opens Google Maps, so there's no button for it.
  await expect(names.first().getByRole('link')).toHaveAttribute('href', /google\.com\/maps\/search/);
  await expect(page.locator('.tl').getByRole('link', { name: 'Google Maps' })).toHaveCount(0);
  await expect(names).toHaveText(['Castelo de São Jorge', 'Miradouro de Santa Luzia', 'Lunch in Alfama', 'Tram 28 to Estrela', 'Fado dinner in Alfama']);
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Add a stop between Lunch in Alfama and Tram 28 to Estrela' }).click();
  await add('Tile shop', '14:00');
  await page.getByRole('button', { name: 'Add a stop between Castelo de São Jorge and Miradouro de Santa Luzia' }).click();
  await add('Ice cream');
  // A later time than the stop that follows goes where its time belongs.
  await page.getByRole('button', { name: 'Add a stop between Miradouro de Santa Luzia and Lunch in Alfama' }).click();
  await add('Sunset', '19:00');
  await expect(names).toHaveText(['Castelo de São Jorge', 'Ice cream', 'Miradouro de Santa Luzia', 'Lunch in Alfama', 'Tile shop', 'Tram 28 to Estrela', 'Sunset', 'Fado dinner in Alfama']);
  await errs.check();
});

test('a stop’s time is picked, and a typed range stays until another is picked', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/1');
  const form = page.locator('form.qstop');
  const edit = page.getByRole('button', { name: 'Edit Example Hotel Baixa' });
  // The demo's hotel stop is at "~14:30".
  await edit.click();
  await expect(form.getByText('Type it instead')).toHaveCount(0);
  await expect(form.locator('.tpick')).toContainText('~14:30');
  await form.getByLabel('Notes').fill('Left the bags');
  await form.getByRole('button', { name: 'Save' }).click();
  await edit.click();
  await expect(form.locator('.tpick')).toContainText('~14:30');
  await form.getByLabel('Time', { exact: true }).fill('15:10');
  await expect(form.locator('.tp-shown')).toHaveText('15:10');
  await form.getByRole('button', { name: 'Save' }).click();
  await edit.click();
  await expect(form.locator('.tp-shown')).toHaveText('15:10');
  await errs.check();
});

test('Edit day shows which stop you are editing, also further down the stop', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/1');
  await page.getByRole('button', { name: 'Edit day' }).first().click();
  const card = page.locator('.ed-stop').nth(2);
  const title = card.locator('.ed-title');
  await expect(title).toHaveText('3. Praça do Comércio');
  // Scroll until the stop's notes are near the top: its title is still in view above them.
  const notes = card.getByLabel('Notes');
  await notes.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 150));
  await expect(title).toBeInViewport({ ratio: 0.95 });
  const [t, n] = [(await title.boundingBox())!, (await notes.boundingBox())!];
  expect(t.y + t.height).toBeLessThanOrEqual(n.y);
  // It follows what you type.
  await card.getByLabel('Place').fill('A new name');
  await expect(title).toHaveText('3. A new name');
  await card.getByLabel('Place').fill('');
  await expect(title).toHaveText('3. New stop');
  await noSideScroll(page);
  await errs.check();
});

const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

test('a section opens at its top, however far down the last one was', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'phrases');
  await expect(page.getByRole('heading', { name: 'Phrases' })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.locator('.bottombar').getByRole('link', { name: 'Bookings' }).click();
  await expect(page.getByRole('heading', { name: 'Bookings', exact: true })).toBeInViewport();
  expect(await scrollY(page)).toBe(0);
});

test('Back returns to where you were in the last section', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'phrases');
  await expect(page.getByRole('heading', { name: 'Phrases' })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 1500));
  await page.locator('.bottombar').getByRole('link', { name: 'Bookings' }).click();
  await expect(page.getByRole('heading', { name: 'Bookings', exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 300));
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Phrases' })).toBeAttached();
  await expect.poll(() => scrollY(page)).toBeGreaterThan(1400);
});

test('a link to one booking opens that booking, not the top of the list', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/overview');
  await page.getByRole('link', { name: /Lisbon → Porto train.*: open booking/ }).click();
  await expect(page.locator('.bk.editing')).toBeInViewport();
  await expect(page.locator('.bk.editing').getByLabel('Name', { exact: true })).toHaveValue(/Lisbon → Porto train/);
});

test('Back from a booking returns to the link you tapped on the picked day', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/overview');
  await page.getByRole('button', { name: /^Day 4,/ }).click();
  await expect(page.getByRole('heading', { name: /^Day 4:/ })).toBeVisible();
  const link = page.locator('main a[href*="/bookings/"]').last();
  await link.click();
  await expect(page.locator('.bk.editing')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: /^Day 4:/ })).toBeAttached();
  await expect(link).toBeInViewport();
  await expect.poll(() => scrollY(page)).toBeGreaterThan(0);
});

test('Back to a day returns to where you were on it', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/2');
  await expect(page.getByRole('heading', { name: /^Day 2:/ })).toBeVisible();
  // By where a stop is on the screen: the weather loading above it changes the page's length.
  const stop = page.locator('li.stop h3', { hasText: 'Tram 28 to Estrela' });
  await stop.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 200));
  const top = () => stop.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await expect.poll(top).toBe(200);
  await page.locator('.bottombar').getByRole('link', { name: 'Bookings' }).click();
  await expect(page.getByRole('heading', { name: 'Bookings', exact: true })).toBeInViewport();
  await page.goBack();
  await expect(page.getByRole('heading', { name: /^Day 2:/ })).toBeAttached();
  await page.waitForTimeout(400);
  expect(Math.abs((await top()) - 200)).toBeLessThanOrEqual(3);
});

test('a day opened from further down the overview shows its day buttons, with that day in view', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/overview');
  await expect(page.locator('.days')).toBeVisible();
  await page.evaluate(() => {
    window.scrollTo(0, 1200);
    location.hash = location.hash.replace('overview', '5');
  });
  await expect(page.getByRole('heading', { name: /^Day 5:/ })).toBeAttached();
  await expect(page.locator('.days').getByRole('button', { name: /^Day 5,/ })).toBeInViewport({ ratio: 1 });
});
