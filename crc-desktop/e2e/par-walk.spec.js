'use strict';

/* The PAR walk (crc-sync docs/adr/0190, V26-PLAN-PAR §4.1, Task 9): approach announces a PAR approach and hands the
   flight to the final controller, who sees it on the PAR scope, sets the glidepath angle, says BEGIN DESCENT, records the
   tower's landing clearance obtained by landline (the human's ruling Q1: no flow in the system) and, on the roll-out,
   hands it to ground; and a missed approach back to approach. Keyboard only, one window per controller. */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { makeFlight } = require('./helpers/flights');
const { walker } = require('./helpers/walk');
const { writeTerrainGrid, removeTerrainGrid } = require('./helpers/terrain');

test.describe.configure({ timeout: 120000 });
// The DCS terrain over LTAG, flat at its 238 ft (72 m): the file's TDZE of null is the threshold's terrain elevation, as in
// production with the shipped cache (crc-sync src/par/approach.js). Written before the fake DCS loads the mission.
let terrain;
test.beforeAll(() => { terrain = writeTerrainGrid({ latMin: 36.97, latMax: 37.03, lonMin: 35.39, lonMax: 35.46 }, () => 72); });
test.afterAll(() => removeTerrainGrid(terrain));
const dcs = useFakeDcs(test, { units: true });

const _walkers = [];
async function sit(browser, hats, name, opts) {
  const c = await walker(browser, test.info().project.use.baseURL, hats, name, opts);
  _walkers.push(c);
  return c;
}
test.afterEach(async () => {
  const all = _walkers.splice(0);
  const errors = all.flatMap(c => c.errors());
  for (const c of all) await c.context.close().catch(() => {});
  expect(errors).toEqual([]);
});

/** North of approach's airspace, flying into it. */
const INBOUND = { id: 11, name: 'VIPER11', lat: 38.1, lon: 35.42, altM: 5000, heading: 180, speed: 150 };
/** On LTAG 05's final on a 3.00° glidepath through 50 ft: 6 and 5 NM from the threshold (crc-sync src/par/geometry.js). */
const FINAL_6 = { ...INBOUND, lat: 36.93322, lon: 35.31310, altM: 670, heading: 53, speed: 72 };
const FINAL_5 = { ...FINAL_6, lat: 36.94333, lon: 35.32966, altM: 573 };
// On the roll-out: DCS speeds are m/s, and a landing is a track on the runway below 40 kt (crc-sync track-events.js).
const ON_RUNWAY = { ...FINAL_6, lat: 36.99382, lon: 35.41255, altM: 72, speed: 15 };

/** The aircraft is somewhere else at once. No radar track follows that (docs/adr/0213): the controller binds the strip to it again. */
async function jump(c, id, unit) {
  dcs().setUnit(unit);
  await expect.poll(async () => (await c.page.evaluate(([i]) => crc.flightWs.sendBind('PAR', i, '11'), [id])).ok).toBe(true);
}

/** The Center's inbound to approach, a PAR approach announced, and the handoff to the final controller. */
async function toThePar(ctr, ap, par) {
  dcs().setUnit(INBOUND);
  await waitForTheater(ctr.page, expect);
  const id = await makeFlight(ctr.page, 'LTAA15L', 'VIPER11', { airborne: true });
  await expect.poll(async () => (await ctr.page.evaluate(([i]) => crc.flightWs.sendBind('LTAA15L', i, '11'), [id])).ok).toBe(true);
  // The airspace ahead of it is known (the world feed's next pass): the handoff is offered, not a frequency change only.
  await expect.poll(async () => (await ctr.page.evaluate(([i]) => crc.flightWs.askWords('LTAA15L', i), [id])).parts[0].words.map(w => w.text)).toContain('HO AP');
  await ctr.type('V11 AP');
  await ap.take('VIPER11');
  await ap.type('PA 05');
  await ap.type('PAR');
  await par.take('VIPER11');
  await par.page.evaluate(() => crc.dock.toggleDockPanel('par', true));
  dcs().setUnit(FINAL_6);
  await jump(par, id, FINAL_5);
  return id;
}

test('a PAR approach to a full stop: the scope, a set glidepath angle, BD, the tower\'s clearance, ground', async ({ browser }) => {
  const ctr = await sit(browser, ['LTAA15L'], 'p-ctr', { facilityId: 'ANKARA' });
  const [ap, par, gc] = [await sit(browser, ['AP'], 'p-ap'), await sit(browser, ['PAR'], 'p-par'), await sit(browser, ['GC'], 'p-gc')];
  const id = await toThePar(ctr, ap, par);
  const panel = par.page.locator('.par-panel');
  await expect(panel.locator('[data-par="callsign"]')).toHaveText('VIPER11', { timeout: 20000 });
  await expect(panel.locator('[data-par-plot="el"]')).toHaveCount(1);
  // The window never moves by itself (ADR 0215), only by the wheel, and a double-click brings 10 NM back.
  const milesShown = () => panel.locator('[data-par-scope="az"] text[text-anchor="middle"]').evaluateAll(all => Math.max(...all.map(t => Number(t.textContent)).filter(Number.isFinite).filter(n => n < 45)));
  expect(await milesShown()).toBe(10);
  await panel.locator('[data-par-scope="el"]').hover();
  for (let i = 0; i < 5; i++) await par.page.mouse.wheel(0, 100);
  await expect.poll(milesShown).toBe(20);
  await panel.locator('[data-par-scope="el"]').dblclick();
  await expect.poll(milesShown).toBe(10);
  await par.page.screenshot({ path: test.info().outputPath('par-scope.png') });
  await expect(panel.locator('[data-par-value="gpaDeg"]')).toHaveText('3.00');

  // A slow press: the panel redraws twice a second and on every frame meanwhile, and the click still counts.
  await panel.locator('[data-par-value="gpaDeg"]').click({ delay: 1500 });
  const input = panel.locator('[data-par-input="gpaDeg"]');
  await input.fill('3.1');
  await input.press('Enter');
  await expect(panel.locator('[data-par-value="gpaDeg"]')).toHaveText('3.10');
  await expect(panel.locator('[data-par-value="gpaDeg"]')).toHaveClass(/par-set/);

  await par.line.focus();
  await par.type('BD');
  await expect(par.field('VIPER11', 'vertical')).toContainText('GP');
  await par.type('LD 05');
  await expect(par.field('VIPER11', 'surface')).toContainText('05');
  await jump(par, id, ON_RUNWAY);
  await expect(par.field('VIPER11', 'surface')).toContainText('LND 05', { timeout: 20000 });
  await par.type('GC');
  await gc.take('VIPER11');
  await expect(gc.strip('VIPER11').locator('.strip-bar')).toHaveClass(/is-mine/);
  await par.page.screenshot({ path: test.info().outputPath('par-full-stop.png') });
});

test('a PAR missed approach goes back to approach', async ({ browser }) => {
  const ctr = await sit(browser, ['LTAA15L'], 'm-ctr', { facilityId: 'ANKARA' });
  const [ap, par] = [await sit(browser, ['AP'], 'm-ap'), await sit(browser, ['PAR'], 'm-par')];
  await toThePar(ctr, ap, par);
  await par.line.focus();
  await par.type('BD');
  await par.type('MA');
  await par.type('040');
  dcs().setUnit({ ...FINAL_5, altM: 1300 });
  await par.type('AP');
  await ap.take('VIPER11');
  await expect(ap.strip('VIPER11').locator('.strip-bar')).toHaveClass(/is-mine/);
});

test('two PAR panels, each on an approach of its own', async ({ browser }) => {
  const par = await sit(browser, ['PAR'], 't-par');
  const { page } = par;
  await page.evaluate(() => crc.dock.toggleDockPanel('par', true));
  await page.evaluate(() => crc.dock.addPanelCopy('par'));
  const panels = page.locator('.par-panel');
  await expect(panels).toHaveCount(2);
  const select = (i) => panels.nth(i).locator('select.station-select');
  const shown = (i) => select(i).evaluate(s => s.selectedOptions[0].textContent.replace(' · IN USE', ''));
  await expect(select(0)).toBeVisible();
  await expect(select(1)).toBeVisible();
  expect(await shown(0)).not.toBe(await shown(1));
  const tabs = page.locator('.dv-default-tab', { hasText: /^PAR/ });
  const names = async () => (await tabs.allTextContents()).map(t => t.trim()).sort();
  const wanted = async () => [await shown(0), await shown(1)].map(t => `PAR ${t}`).sort();
  await expect.poll(async () => JSON.stringify(await names()) === JSON.stringify(await wanted())).toBe(true);
  const before = await select(0).inputValue();
  await select(0).selectOption({ index: await select(0).evaluate(s => (s.selectedIndex + 1) % s.options.length) }); // the tab follows a pick
  expect(await select(0).inputValue()).not.toBe(before);
  await expect.poll(async () => JSON.stringify(await names()) === JSON.stringify(await wanted())).toBe(true);
  await page.screenshot({ path: test.info().outputPath('two-par.png') });
});
