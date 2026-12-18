'use strict';

/* Airspace worked by two controllers against the real SOT, keyboard first (crc-sync docs/adr/0183): OPS uses MOAE and MOAN, makes them hot
   and cold and lets flights in; AP sees it. */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { makeFlight } = require('./helpers/flights');
const { bookAirspace, clearBookings, withSotAway } = require('./helpers/sot');
const { walker } = require('./helpers/walk');

test.describe.configure({ timeout: 150000 });
const dcs = useFakeDcs(test, { units: true });
const msl = (value) => ({ value, unit: 'MSL' });
const LOW = { floor: msl(10000), ceiling: msl(15000) };

const IN_MOAE = { lat: 37.4, lon: 36.8 };
const WEST_OF_MOAE = { lat: 37.4, lon: 36.0 };
const IN_LTAN_B = { lat: 37.98, lon: 32.75 };
const EAST_OF_LTAN_B = { lat: 37.98, lon: 33.6 };
const unit = (id, name, at, altFt) => dcs().setUnit({ id, name, ...at, altM: altFt / 3.28084, heading: 90, speed: 150 });

const row = (c, code) => c.page.locator('.air-row', { has: c.page.locator('.air-code', { hasText: new RegExp(`^${code}$`) }) });
const callsign = (c, code, name) => row(c, code).locator('.air-callsigns > *', { hasText: new RegExp(`^${name}$`) });
const outline = (c, code) => c.page.evaluate((id) => crc.airspaceLayer.lastAirspaceFeatures()?.outlines.features.find(f => f.properties.id === id)?.properties.dashed ?? null, code);

const sitting = [];
async function sit(browser, hats, name) {
  const c = await walker(browser, test.info().project.use.baseURL, hats, name);
  sitting.push(c);
  await waitForTheater(c.page, expect);
  await c.page.evaluate(() => crc.dock.toggleDockPanel('airspace', true));
  await c.line.focus();
  return c;
}
test.beforeEach(clearBookings);
test.afterEach(async () => {
  const all = sitting.splice(0);
  const errors = all.flatMap(c => c.errors());
  for (const c of all) await c.context.close().catch(() => {});
  expect(errors).toEqual([]);
});

/** OPS puts a callsign on a row. */
async function letIn(ops, code, name) {
  await row(ops, code).getByRole('button', { name: '+' }).click();
  await ops.page.keyboard.type(name);
  await ops.page.keyboard.press('Enter');
}

/** A flight of approach's, bound to its target. */
async function flying(ap, name, id, at, altFt, opts = {}) {
  unit(id, name, at, altFt);
  const flight = await makeFlight(ap.page, 'AP', name, { airborne: true, ...opts });
  await expect.poll(async () => (await ap.page.evaluate(([f, u]) => crc.flightWs.sendBind('AP', f, u), [flight, String(id)])).ok).toBe(true);
  return flight;
}

test('OPS makes a block hot, lets a flight in and makes it cold; approach sees it and is not offered the word', async ({ browser }) => {
  const [ops, ap] = [await sit(browser, ['OPS'], 'a-ops'), await sit(browser, ['AP'], 'a-ap')];
  const id = await flying(ap, 'VIPER11', 11, WEST_OF_MOAE, 12000);
  const offered = () => ap.page.evaluate(async (i) => (await crc.flightWs.askWords('AP', i)).parts[0].words.map(w => w.text), id);
  await ops.type('MOAE HOT 090B180');
  await expect(row(ap, 'MOAE')).toHaveClass(/is-hot/);
  await expect(row(ap, 'MOAE').locator('.air-block')).toHaveText('9000–FL180');
  await expect.poll(() => outline(ap, 'MOAE')).toBe(false);
  await expect(row(ops, 'MOAE').getByRole('button', { name: 'HOT' })).toBeVisible();
  await expect(row(ap, 'MOAE').getByRole('button')).toHaveCount(0);

  await ap.refused('V11 ENT MOAE', 'OPS');
  expect(await offered()).not.toContain('ENT MOAE');
  await letIn(ops, 'MOAE', 'VIPER11');
  await expect(callsign(ap, 'MOAE', 'VIPER11')).toBeVisible();
  await expect(callsign(ap, 'MOAE', 'VIPER11')).not.toHaveClass(/is-inside/);
  unit(11, 'VIPER11', IN_MOAE, 12000);
  for (const c of [ap, ops]) await expect(callsign(c, 'MOAE', 'VIPER11')).toHaveClass(/is-inside/, { timeout: 15000 });
  await ap.page.screenshot({ path: test.info().outputPath('hot-ap.png') });
  await ops.page.screenshot({ path: test.info().outputPath('hot-ops.png') });

  await ops.type('MOAE COLD');
  await expect(row(ap, 'MOAE')).toHaveCount(0);
  await expect(row(ops, 'MOAE')).toHaveCount(0);
});

test('a booked callsign is let in when the area goes hot, and taken back it stays out, also after a reload', async ({ browser }) => {
  const [ops, ap] = [await sit(browser, ['OPS'], 'b-ops'), await sit(browser, ['AP'], 'b-ap')];
  await flying(ap, 'COLT21', 21, WEST_OF_MOAE, 12000);
  await bookAirspace('MOAN', { fromS: 12, toS: 3600, ...LOW, callsigns: ['COLT21', 'HAWG51'] });
  await expect(row(ops, 'MOAN')).not.toHaveClass(/is-hot/);
  await expect(row(ops, 'MOAN')).toHaveClass(/is-hot/, { timeout: 20000 });
  await expect(callsign(ap, 'MOAN', 'COLT21')).toBeVisible();
  await expect(callsign(ap, 'MOAN', 'HAWG51')).toHaveClass(/is-waiting/);
  await callsign(ops, 'MOAN', 'COLT21').click();
  await ops.page.keyboard.press('Control+a');
  await ops.page.keyboard.press('Delete');
  await ops.page.keyboard.press('Enter');
  for (const c of [ap, ops]) await expect(callsign(c, 'MOAN', 'COLT21')).toHaveCount(0);
  await ops.page.reload();
  await expect(callsign(ops, 'MOAN', 'HAWG51')).toBeVisible({ timeout: 15000 });
  await expect(callsign(ops, 'MOAN', 'COLT21')).toHaveCount(0);
});

test('OPS works a row with the mouse: a block that meets another booking is refused by its name, a good one is taken', async ({ browser }) => {
  const ops = await sit(browser, ['OPS'], 'c-ops');
  await bookAirspace('MOAN', { fromS: -60, toS: 3600, ...LOW });
  await bookAirspace('MOAN', { fromS: -60, toS: 3600, floor: msl(20000), ceiling: msl(25000), callsigns: ['UZI31'] });
  const low = row(ops, 'MOAN').filter({ hasText: '10000–15000' });
  await low.getByRole('button', { name: '10000–15000' }).click();
  await ops.page.keyboard.type('100B220');
  await ops.page.keyboard.press('Enter');
  await expect(ops.page.locator('.air-said')).toContainText(/20000–25000 booked \d{4}–\d{4} UZI31/);
  await ops.page.keyboard.press('Control+a');
  await ops.page.keyboard.type('100B170');
  await ops.page.keyboard.press('Enter');
  const now = row(ops, 'MOAN').filter({ hasText: 'FL100–FL170' });
  await expect(now).toBeVisible();
  await now.getByRole('button', { name: 'HOT' }).click();
  await expect(row(ops, 'MOAN')).toHaveCount(1);
  await ops.page.locator('.air-plus').click();
  await ops.page.getByRole('button', { name: /^W-12/ }).click();
  await ops.page.keyboard.press('Enter');
  await expect(row(ops, 'W-12')).toHaveClass(/is-hot/);
});

test('Class B: a VFR flight is let in, and the permission goes when it has left', async ({ browser }) => {
  const ap = await sit(browser, ['AP'], 'd-ap');
  await flying(ap, 'DUKE1', 31, EAST_OF_LTAN_B, 5000, { rules: 'VFR' });
  await ap.type('D1 ENT B');
  await expect(callsign(ap, 'LTAN-B', 'DUKE1')).toBeVisible();
  unit(31, 'DUKE1', IN_LTAN_B, 5000);
  await expect(callsign(ap, 'LTAN-B', 'DUKE1')).toHaveClass(/is-inside/, { timeout: 15000 });
  unit(31, 'DUKE1', EAST_OF_LTAN_B, 5000);
  await expect(row(ap, 'LTAN-B')).toHaveCount(0, { timeout: 15000 });
});

test('the SOT away: a change is refused, the panel says OLD, and a booked time still makes the area hot', async ({ browser }) => {
  const ops = await sit(browser, ['OPS'], 'e-ops');
  await bookAirspace('MOAE', { fromS: 50, toS: 3600 });
  await expect(row(ops, 'MOAE')).toBeVisible();
  await withSotAway(async () => {
    await ops.refused('MOAN HOT', 'no airspace data now, not changed');
    await expect(ops.page.locator('.air-old')).toBeVisible({ timeout: 60000 });
    await expect(row(ops, 'MOAE')).toHaveClass(/is-hot/, { timeout: 60000 });
  });
  await expect(ops.page.locator('.air-old')).toHaveCount(0, { timeout: 45000 });
});
