'use strict';

/* Whole flights worked by keyboard only, one window per controller (STATE-MODEL-PLAN-S3 Task 12). */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { makeFlight } = require('./helpers/flights');
const { seedSot } = require('./helpers/sot');
const { walker } = require('./helpers/walk');

test.describe.configure({ timeout: 120000 });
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

const ON_RUNWAY = { id: 11, name: 'VIPER11', lat: 36.99382, lon: 35.41255, altM: 70, heading: 53, speed: 0 };

/** Cleared, taxied and handed to the tower. */
async function toTheRunway(cd, gc, lc) {
  await cd.type('V11 CAF');
  await cd.type('FC');
  await gc.take('VIPER11');
  await gc.type('TX A B HS 05');
  await expect(gc.field('VIPER11', 'surface')).toContainText('TX A B HS 05');
  await gc.type('FC LC');
  await lc.take('VIPER11');
}

test('a departure: delivery, ground, tower, the takeoff seen by the server, approach', async ({ browser }) => {
  dcs().setUnit(ON_RUNWAY);
  const [cd, gc] = [await sit(browser, ['CD'], 'a-cd'), await sit(browser, ['GC'], 'a-gc')];
  const [lc, ap] = [await sit(browser, ['LC'], 'a-lc'), await sit(browser, ['AP'], 'a-ap')];
  await waitForTheater(ap.page, expect);
  const id = await makeFlight(cd.page, 'CD', 'VIPER11', { type: 'F16' });
  await toTheRunway(cd, gc, lc);
  await lc.type('CTO');
  await expect(lc.field('VIPER11', 'surface')).toContainText('CTO 05');
  await lc.type('FC AP');
  await ap.space();
  await ap.space();
  await expect(ap.strip('VIPER11').locator('.strip-request')).toHaveCount(0);
  await expect(lc.strip('VIPER11').locator('.strip-bar')).toHaveClass(/is-mine/);
  const bound = await lc.page.evaluate(([i]) => crc.flightWs.sendBind('LC', i, '11'), [id]);
  expect(bound.ok).toBe(true);
  dcs().setUnit({ ...ON_RUNWAY, lat: 37.03, lon: 35.47, altM: 900, speed: 150 });
  await expect(ap.strip('VIPER11').locator('.strip-bar')).toHaveClass(/is-mine/, { timeout: 20000 });
  await expect(ap.strip('VIPER11').locator('.strip-checkin')).toBeVisible();
  await ap.space();
  await ap.type('240');
  await ap.type('FH060');
  await expect(ap.field('VIPER11', 'vertical')).toContainText('240');
  await ap.page.screenshot({ path: test.info().outputPath('departure-ap.png') });
});

test('a filed plan: OPS gives it to delivery and has it no more', async ({ browser }) => {
  const [ops, cd] = [await sit(browser, ['OPS'], 'p-ops'), await sit(browser, ['CD'], 'p-cd')];
  await waitForTheater(ops.page, expect);
  const at = new Date(Date.now() + 10 * 60000).toISOString();
  const { id } = await seedSot('flight-plans', 'dd1801', { op: 'file', plan: { aircraftId: 'VIPER11', aircraftType: 'F16', flightRules: 'I', depAerodrome: 'LTAG',
    destAerodrome: 'LTAG', depTime: at.slice(11, 13) + at.slice(14, 16), submittedBy: { sub: 'e2e', name: 'E2E' } } });
  try {
    await expect(ops.strip('VIPER11')).toBeVisible({ timeout: 15000 });
    await ops.type('V11 FC CD');
    await cd.space();
    await cd.space();
    await expect(cd.strip('VIPER11').locator('.strip-bar')).toHaveClass(/is-mine/);
    await expect(ops.page.locator('.strip')).toHaveCount(0);
  } finally {
    await seedSot('flight-plans', 'dd1801', { op: 'delete', id });
  }
});

test('a release required: the tower waits for approach', async ({ browser }) => {
  const [cd, gc] = [await sit(browser, ['CD'], 'b-cd'), await sit(browser, ['GC'], 'b-gc')];
  const [lc, ap] = [await sit(browser, ['LC'], 'b-lc'), await sit(browser, ['AP'], 'b-ap')];
  await ap.type('05 RQD');
  await makeFlight(cd.page, 'CD', 'VIPER11');
  await toTheRunway(cd, gc, lc);
  await lc.refused('CTO', 'not released');
  await lc.type('HS');
  const at = ap.strip('VIPER11');
  await expect(at.locator('.strip-request')).toBeVisible();
  await ap.space();
  await ap.space();
  await expect(at.locator('.strip-request')).toHaveCount(0);
  await lc.type('CTO');
  await expect(lc.field('VIPER11', 'surface')).toContainText('CTO 05');
});

/** North of approach's airspace, flying into it. */
const INBOUND = { id: 11, name: 'VIPER11', lat: 38.1, lon: 35.42, altM: 5000, heading: 180, speed: 150 };

/** An inbound on the Center's frequency, bound to its target; `VIPER11 FC AP` is then a handoff. */
async function inbound(ctr) {
  await waitForTheater(ctr.page, expect);
  const id = await makeFlight(ctr.page, 'CTR', 'VIPER11', { airborne: true });
  await expect.poll(async () => (await ctr.page.evaluate(([i]) => crc.flightWs.sendBind('CTR', i, '11'), [id])).ok).toBe(true);
  // The airspace ahead of it is known: the handoff is offered to the keyboard.
  await expect.poll(async () => (await ctr.page.evaluate(([i]) => crc.flightWs.askWords('CTR', i), [id])).words.map(w => w.text)).toContain('HO AP');
}

/** An inbound the Center gives to approach, and approach to the tower with an approach clearance. */
async function toTheTower(ctr, ap, lc) {
  dcs().setUnit(INBOUND);
  await inbound(ctr);
  await ctr.type('V11 FC AP');
  await ap.take('VIPER11');
  await ap.type('ILS 05');
  await ap.type('FC LC');
  await lc.take('VIPER11');
}

test('an arrival: Center, approach, tower, the landing seen by the server, ground, parked and gone', async ({ browser }) => {
  const ctr = await sit(browser, ['CTR'], 'c-ctr', { facilityId: 'CENTER' });
  const [ap, lc, gc] = [await sit(browser, ['AP'], 'c-ap'), await sit(browser, ['LC'], 'c-lc'), await sit(browser, ['GC'], 'c-gc')];
  await toTheTower(ctr, ap, lc);
  await lc.type('L 05');
  dcs().setUnit(ON_RUNWAY);
  await expect(lc.field('VIPER11', 'surface')).toContainText('LND 05', { timeout: 20000 });
  await lc.type('FC GC');
  await gc.take('VIPER11');
  await gc.type('TX A');
  await gc.type('PRK');
  for (const c of [ctr, ap, lc, gc]) await expect(c.page.locator('.strip')).toHaveCount(0);
});

test('a go-around goes back to approach', async ({ browser }) => {
  const ctr = await sit(browser, ['CTR'], 'd-ctr', { facilityId: 'CENTER' });
  const [ap, lc] = [await sit(browser, ['AP'], 'd-ap'), await sit(browser, ['LC'], 'd-lc')];
  await toTheTower(ctr, ap, lc);
  await lc.type('L 05');
  await lc.type('GA');
  await lc.type('FC AP');
  await ap.take('VIPER11');
  await expect(ap.strip('VIPER11').locator('.strip-bar')).toHaveClass(/is-mine/);
});

test('a VFR aircraft in the tower\'s pattern, made by the tower', async ({ browser }) => {
  const lc = await sit(browser, ['LC'], 'e-lc');
  await lc.page.locator('.strips-add').focus();
  await lc.page.keyboard.press('Enter');
  await expect(lc.page.locator('.strips-popup input')).toBeFocused();
  await lc.page.keyboard.type('DUKE1');
  await lc.page.screenshot({ path: test.info().outputPath('new-strip.png') });
  await lc.page.getByRole('button', { name: 'VFR', exact: true }).press('Enter');
  await lc.page.getByRole('button', { name: 'airborne', exact: true }).press('Enter');
  await lc.page.locator('.strips-popup input').press('Enter');
  await expect(lc.strip('DUKE1')).toHaveAttribute('data-selected', 'true');
  await expect(lc.line).toBeFocused();
  await lc.type('PAT DOWNWIND');
  await lc.type('TG 05');
  await expect(lc.field('DUKE1', 'surface')).toContainText('TG 05');
  await lc.type('L 05');
  await lc.type('LND');
  await lc.type('PRK');
  await expect(lc.page.locator('.strip')).toHaveCount(0);
});

test('one controller with approach and tower: a handoff to the own other hat needs no second key', async ({ browser }) => {
  const ctr = await sit(browser, ['CTR'], 'f-ctr', { facilityId: 'CENTER' });
  const both = await sit(browser, ['AP', 'LC'], 'f-both');
  dcs().setUnit(INBOUND);
  await inbound(ctr);
  await ctr.type('V11 FC AP');
  await both.take('VIPER11', 'AP');
  await both.type('ILS 05');
  await both.type('FC LC');
  await expect(both.page.locator('.strip-request')).toHaveCount(0);
  await expect(both.strip('VIPER11', 'LC').locator('.strip-bar')).toHaveClass(/is-mine/);
});

test('undo of a clearance, and the same strips after a reload', async ({ browser }) => {
  const cd = await sit(browser, ['CD'], 'g-cd');
  await makeFlight(cd.page, 'CD', 'VIPER11');
  await makeFlight(cd.page, 'CD', 'COLT21');
  await cd.type('V11 CAF');
  await expect(cd.field('VIPER11', 'clearance')).toContainText('CAF');
  await cd.page.keyboard.press('Control+z');
  await expect(cd.field('VIPER11', 'clearance')).not.toContainText('CAF');
  await cd.type('CAF');
  const before = await cd.page.locator('.strip-tab').allTextContents();
  await cd.page.reload();
  await expect(cd.page.locator('.strip')).toHaveCount(2);
  expect(await cd.page.locator('.strip-tab').allTextContents()).toEqual(before);
  await expect(cd.field('VIPER11', 'clearance')).toContainText('CAF');
});
