'use strict';

/* The FREQUENCIES panel (crc-sync docs/adr/0131, 0171, H154) in a real browser, on the harness SOT's frequencies (the
 * supervisor imports sot/tests/fixtures/frequencies/: LTAG/GND 371.350, the SFA pool 232.100 to 236.100). A controller
 * sets GND in place and another sees it at once with a grey note (who, and when: the SOT stamps wall time); GND, a
 * Position's own service, has no REMOVE, and the ATIS rows are read-only (APRT is their editor); a refused value
 * stays in the row with its reason; the SFA pool's new frequency reaches the SFA Bay. Rows added
 * and removed at run time, and another Facility's rows read-only (crc-sync docs/adr/0138). There is no RESET: the SOT
 * outlives crc-sync's resets, so every test sets back or removes what it changed. Run on one E2E_LANE. Screenshots go
 * to test-results/.
 */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');
const { restoreFrequencies } = require('./helpers/sot');

test.describe.configure({ mode: 'serial', timeout: 120000 });
test.use({ resetScope: 'file' });

const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: false });

// What the tests change, as the harness imported it (sot/tests/fixtures/frequencies/), and the keys they add. Put back
// after every test, passed or not: the SOT outlives crc-sync's resets, and l18-incirlik and par-panel on the same lane
// read the SFA pool.
const IMPORTED = { 'LTAG/GND': 371.35, 'LTAG/SFA-5': 236.1 };
const ADDED = ['LTAG/CLR', 'LTAG/SFA-6'];

const _contexts = [];
test.afterEach(async () => {
  while (_contexts.length) await _contexts.pop().close().catch(() => {});
  await restoreFrequencies(IMPORTED, ADDED);
  await new Promise((r) => setTimeout(r, 300));
});

async function controller(browser, signedOn, name, facilityId = 'INCIRLIK') {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1600, height: 1000 } });
  _contexts.push(ctx);
  const page = await ctx.newPage();
  const { consoleErrors } = await openPanel(page, { signedOn, controller: name, facilityId });
  return { page, consoleErrors };
}

/** Opens FREQUENCIES the way a controller does: its row in the PANELS list. */
async function openFrequencies(page) {
  if (!(await page.evaluate(() => crc.dock.isDockPanelOpen('radars')))) await page.locator('#btn-radars').click();
  await page.evaluate(() => crc.dock.dock.api.getPanel('radars').api.setActive());
  await page.locator('#panel-controls .panel-ctrl-label', { hasText: /^FREQUENCIES/ }).click();
  await expect(page.locator('#frequency-panel')).toBeVisible();
}

const rowOf = (page, key) => page.locator(`#frequency-panel .freq-row[data-key="${key}"]`);
const appErrors = (errors) => errors.filter(t => !/^Failed to load resource/.test(t));

test('set GND in place; the other controller sees it, with a grey note; a bad value is refused in the row; set back', async ({ browser }) => {
  const gc = await controller(browser, ['GC'], 'freq-gc');
  const lc = await controller(browser, ['LC'], 'freq-lc');
  await openFrequencies(gc.page);
  await openFrequencies(lc.page);

  const gnd = rowOf(gc.page, 'LTAG/GND');
  await expect(gnd.locator('.freq-name')).toHaveText('GND');
  await expect(gnd.locator('.freq-value')).toHaveText('371.350');
  await expect(gnd.locator('.freq-who')).toHaveText('GC');
  await expect(rowOf(gc.page, 'LTAG/SFA-2').locator('.freq-who')).toHaveText('freq-2 ROTATION');
  await expect(gc.page.locator('#frequency-panel .freq-reset, #frequency-panel .freq-set-mark')).toHaveCount(0);
  // A Position's own service is changed, never removed; the ATIS rows only read (APRT sets them).
  await expect(gnd.locator('.freq-remove')).toHaveCount(0);
  for (const key of ['LTAG/ATIS', 'LTAG/ATIS-VHF']) {
    await expect(rowOf(gc.page, key).locator('span.freq-value')).toHaveCount(1);
    await expect(rowOf(gc.page, key).locator('button.freq-value, .freq-remove')).toHaveCount(0);
  }

  // An off-grid value: refused in the row before any round trip, the typed text kept.
  await gnd.locator('.freq-value').click();
  const input = gnd.locator('.freq-input');
  await expect(input).toBeFocused();
  await input.fill('371.36');
  await input.press('Enter');
  await expect(gnd.locator('.freq-error')).toContainText('25 kHz');
  await expect(input).toHaveValue('371.36');
  await shot(gc.page, 'freq-refused');

  await input.fill('371.375');
  await input.press('Enter');
  await expect(gnd.locator('.freq-value')).toHaveText('371.375');
  await expect(gnd.locator('.freq-note')).toContainText('freq-gc');

  // The other controller, at once; and its Position data carries the new value.
  const lcGnd = rowOf(lc.page, 'LTAG/GND');
  await expect(lcGnd.locator('.freq-value')).toHaveText('371.375');
  await expect(lcGnd.locator('.freq-note')).toContainText('freq-gc');
  await expect.poll(() => lc.page.evaluate(() => crc.state.getEfspPosition('GC').frequencies[0].mhz)).toBe(371.375);
  // Grey, not a colour: the note is the muted text token.
  const color = await lcGnd.locator('.freq-note').evaluate(el => getComputedStyle(el).color);
  expect(color).toBe('rgb(140, 154, 166)');
  await shot(lc.page, 'freq-set-seen');

  // Back to the imported value (no RESET: the SOT keeps one value), from the other Position of the Facility.
  await lcGnd.locator('.freq-value').click();
  await lcGnd.locator('.freq-input').fill('371.350');
  await lcGnd.locator('.freq-input').press('Enter');
  await expect(gnd.locator('.freq-value')).toHaveText('371.350');
  await expect(gnd.locator('.freq-note')).toContainText('freq-lc');

  expect(appErrors(gc.consoleErrors)).toEqual([]);
  expect(appErrors(lc.consoleErrors)).toEqual([]);
});

test('an SFA pool frequency set in the panel reaches the SFA Bay', async ({ browser }) => {
  const ap = await controller(browser, ['AP'], 'freq-ap');
  await openFrequencies(ap.page);
  const row = rowOf(ap.page, 'LTAG/SFA-5');
  await expect(row.locator('.freq-value')).toHaveText('236.100');
  await row.locator('.freq-value').click();
  // A frequency another pool Rack has is refused here.
  await row.locator('.freq-input').fill('233.100');
  await row.locator('.freq-input').press('Enter');
  await expect(row.locator('.freq-error')).toContainText('already freq-2');
  await row.locator('.freq-input').fill('241.000');
  await row.locator('.freq-input').press('Enter');
  await expect(row.locator('.freq-value')).toHaveText('241.000');
  const rack5 = () => ap.page.evaluate(() => crc.state.getEfspBays().find(b => b.view === 'sfa-freqs').sfaPool.find(p => p.rackId === 'freq-5').mhz);
  await expect.poll(rack5).toBe(241);
  await shot(ap.page, 'freq-sfa-set');
  await row.locator('.freq-value').click();
  await row.locator('.freq-input').fill('236.100');
  await row.locator('.freq-input').press('Enter');
  await expect(row.locator('.freq-value')).toHaveText('236.100');
  await expect.poll(rack5).toBe(236.1);
  // A pool frequency with a use other than SPARE is changed, never removed.
  await expect(rowOf(ap.page, 'LTAG/SFA-2').locator('.freq-remove')).toHaveCount(0);
  await expect(row.locator('.freq-remove')).toHaveText('REMOVE');
  expect(appErrors(ap.consoleErrors)).toEqual([]);
});

test('a service is added and removed; another Facility\'s controller sees it read-only', async ({ browser }) => {
  const gc = await controller(browser, ['GC'], 'freq-add-gc');
  const ctr = await controller(browser, ['CTR'], 'freq-add-ctr', 'CENTER');
  await openFrequencies(gc.page);
  await openFrequencies(ctr.page);

  const box = gc.page.locator('#frequency-panel .freq-facility[data-facility-id="INCIRLIK"]');
  await box.locator('.freq-add').click();
  await expect(box.locator('.freq-add-where')).toHaveValue('LTAG');
  await expect(box.locator('.freq-add-service')).toBeFocused();
  await box.locator('.freq-add-service').fill('clr');
  await box.locator('.freq-add-mhz').fill('251.66');
  await box.locator('.freq-add-mhz').press('Enter');
  await expect(box.locator('.freq-add-line .freq-error')).toContainText('25 kHz');
  await box.locator('.freq-add-mhz').fill('251.650');
  await box.locator('.freq-add-mhz').press('Enter');
  await expect(box.locator('.freq-add-line')).toHaveCount(0);

  const clr = rowOf(gc.page, 'LTAG/CLR');
  await expect(clr.locator('.freq-name')).toHaveText('CLR');
  await expect(clr.locator('.freq-value')).toHaveText('251.650');
  await expect(clr.locator('.freq-who')).toHaveText(''); // no Position's positionServices names it
  await expect(clr.locator('.freq-note')).toContainText('freq-add-gc');
  await expect(clr.locator('.freq-remove')).toHaveText('REMOVE');
  // A Position's frequencies are its positionServices: CD keeps its own.
  await expect.poll(() => gc.page.evaluate(() => crc.state.getEfspPosition('CD').frequencies)).toEqual([{ label: 'CD', mhz: 372.45 }]);
  await shot(gc.page, 'freq-added');

  // CENTER's controller sees INCIRLIK's new row, with no way to edit, add or remove it, and no text saying why.
  const seen = rowOf(ctr.page, 'LTAG/CLR');
  await expect(seen.locator('.freq-value')).toHaveText('251.650');
  await expect(ctr.page.locator('#frequency-panel .freq-facility[data-facility-id="INCIRLIK"] button')).toHaveCount(0);
  await expect(ctr.page.locator('#frequency-panel .freq-readonly')).toHaveCount(0);
  // Its own Facility can be added to.
  await expect(ctr.page.locator('#frequency-panel .freq-facility[data-facility-id="CENTER"] .freq-add')).toBeVisible();
  await expect(rowOf(ctr.page, 'LTAA/CTR').locator('.freq-value')).toHaveText('380.250');
  await shot(ctr.page, 'freq-other-facility');

  await clr.locator('.freq-remove').click();
  await expect(clr).toHaveCount(0);
  await expect(seen).toHaveCount(0);
  expect(appErrors(gc.consoleErrors)).toEqual([]);
  expect(appErrors(ctr.consoleErrors)).toEqual([]);
});

test('an SFA frequency added in the panel is a new Rack of the SFA Bay, and goes with REMOVE', async ({ browser }) => {
  const ap = await controller(browser, ['AP'], 'freq-add-ap');
  await openFrequencies(ap.page);
  const box = ap.page.locator('#frequency-panel .freq-facility[data-facility-id="INCIRLIK"]');
  await box.locator('.freq-add').click();
  await box.locator('.freq-add-where').selectOption('');
  await expect(box.locator('.freq-add-service')).toBeHidden();
  await box.locator('.freq-add-mhz').fill('233.100');
  await box.locator('.freq-add-mhz').press('Enter');
  await expect(box.locator('.freq-add-line .freq-error')).toContainText('already freq-2');
  await box.locator('.freq-add-mhz').fill('237.100');
  await box.locator('.freq-add-mhz').press('Enter');
  // crc-sync names the key: the pool's next free number.
  const row = rowOf(ap.page, 'LTAG/SFA-6');
  await expect(row.locator('.freq-name')).toHaveText('SFA-6');
  await expect(row.locator('.freq-who')).toHaveText('freq-6 SPARE');
  await expect(row.locator('.freq-value')).toHaveText('237.100');
  await expect.poll(() => ap.page.evaluate(() => crc.state.getEfspBays().find(b => b.view === 'sfa-freqs').rackIds)).toContain('freq-6');
  await shot(ap.page, 'freq-sfa-added');
  await row.locator('.freq-remove').click();
  await expect(row).toHaveCount(0);
  await expect.poll(() => ap.page.evaluate(() => crc.state.getEfspBays().find(b => b.view === 'sfa-freqs').rackIds)).not.toContain('freq-6');
  expect(appErrors(ap.consoleErrors)).toEqual([]);
});
