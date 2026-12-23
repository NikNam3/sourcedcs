'use strict';

/* The FREQUENCIES panel (crc-sync docs/adr/0131, 0171, H154) in a real browser, on the harness SOT's frequencies (the
 * supervisor imports sot/tests/fixtures/frequencies/: LTAG/GND 371.350, the SFA pool 232.100 to 236.100). A controller
 * sets GND in place and another sees it at once with a grey note (who, and when: the SOT stamps wall time); GND, a
 * Position's own service, has no REMOVE, and the ATIS rows are read-only (APRT is their editor); a refused value
 * stays in the row with its reason. Rows added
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
  await expect(page.locator('#frequency-panel .freq-facility').first()).toBeVisible();
  await expect(page.locator('#frequency-panel .freq-row'), 'all start folded').toHaveCount(0);
  const own = page.locator('#frequency-panel .freq-facility', { has: page.locator('.freq-add') });
  await own.locator('.radio-fold-toggle').click();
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
  // Grey, not a colour: the note is the muted text token, a mix (`color(srgb r g b)`).
  const [r, g, b] = await lcGnd.locator('.freq-note').evaluate(el => getComputedStyle(el).color.match(/[\d.]+/g).map(Number));
  expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.1);
  expect(r).toBeLessThan(0.7);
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

test('at every width nothing runs out of the grey box, and the service and its value are whole', async ({ browser }) => {
  const { page } = await controller(browser, ['GC', 'LC'], 'freq-narrow');
  await openFrequencies(page);
  await page.locator('#frequency-panel .freq-facility[data-facility-id="INCIRLIK"] .freq-add').click();
  await rowOf(page, 'LTAG/ATIS').waitFor();
  for (const width of [600, 420, 360, 300, 240, 180, 140]) {
    const out = await page.evaluate((w) => {
      const list = document.getElementById('frequency-list');
      list.style.width = `${w}px`;
      const wrong = [];
      for (const box of list.querySelectorAll('.freq-group, .freq-facility')) {
        const right = box.getBoundingClientRect().right;
        for (const n of box.querySelectorAll('*')) if (n.getBoundingClientRect().right > right + 0.5) wrong.push(`${n.className} "${n.textContent}"`);
      }
      for (const n of list.querySelectorAll('.freq-name, .freq-value')) if (n.scrollWidth > n.clientWidth + 1 && n.clientWidth) wrong.push(`cut: ${n.textContent}`);
      return wrong;
    }, width);
    expect(out, `${width}px`).toEqual([]);
    await shot(page, `freq-width-${width}`);
  }
});

test('a service is added and removed; another Facility\'s controller sees it read-only', async ({ browser }) => {
  const gc = await controller(browser, ['GC'], 'freq-add-gc');
  const ctr = await controller(browser, ['S15L'], 'freq-add-ctr', 'ANKARA');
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

  // ANKARA's controller sees INCIRLIK's new row, with no way to edit, add or remove it, and no text saying why.
  await ctr.page.locator('#frequency-find').fill('ltag clr'); // INCIRLIK is not its own: folded, FIND opens it
  const seen = rowOf(ctr.page, 'LTAG/CLR');
  await expect(seen.locator('.freq-value')).toHaveText('251.650');
  await expect(ctr.page.locator('#frequency-panel .freq-facility[data-facility-id="INCIRLIK"] button:not(.radio-fold-toggle)')).toHaveCount(0);
  await expect(ctr.page.locator('#frequency-panel .freq-readonly')).toHaveCount(0);
  // Its own Facility can be added to.
  await ctr.page.locator('#frequency-find').press('Escape');
  await expect(ctr.page.locator('#frequency-panel .freq-facility[data-facility-id="ANKARA"] .freq-add')).toBeVisible();
  await expect(rowOf(ctr.page, 'LTAA/CTR').locator('.freq-value')).toHaveText('380.250');
  await shot(ctr.page, 'freq-other-facility');

  await ctr.page.locator('#frequency-find').fill('ltag clr');
  await expect(seen).toHaveCount(1);
  await clr.locator('.freq-remove').click();
  await expect(clr).toHaveCount(0);
  await expect(seen).toHaveCount(0);
  expect(appErrors(gc.consoleErrors)).toEqual([]);
  expect(appErrors(ctr.consoleErrors)).toEqual([]);
});

