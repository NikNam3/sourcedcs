'use strict';

/* The flight lists on the map (crc-sync docs/superpowers/specs/2026-12-26-center-lists-design.md): a flight goes out of the Center's and into the
   Approach's, which has no strip of it yet; its values are worked from the row; the handoff takes it from one to the other; what a list keeps. */

const { test, expect } = require('./helpers/test');
const { enter, makeFlight, stripsController } = require('./helpers/flights');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { walker } = require('./helpers/walk');

const dcs = useFakeDcs(test, { units: true, navPoints: [{ name: 'LBONE', lat: 37.9, lon: 35.42 }, { name: 'LBTWO', lat: 37.6, lon: 35.42 }] });
test.setTimeout(150000);

const INBOUND = { id: 11, name: 'VIPER11', lat: 38.1, lon: 35.42, altM: 5000, heading: 180, speed: 150 };
const TIME = /^\d\d:\d\d$/;

const list = (page, key) => page.locator(`.flight-list[data-list="${key}"]`);
const row = (page, key) => list(page, key).locator('.flight-list-row');
const cell = (page, key, column) => row(page, key).first().locator(`.flight-list-${column}`);
const popup = (page) => page.locator('.strips-popup');

async function onMap(page, type) {
  await waitForTheater(page, expect);
  if (!await page.evaluate((t) => crc.maps.readyViews().some(v => v.type === t), type)) await page.evaluate((t) => crc.dock.addMap({ type: t }), type);
  await expect.poll(() => page.evaluate((t) => crc.maps.readyViews().some(v => v.type === t), type), { timeout: 20000 }).toBe(true);
  await page.evaluate((t) => crc.maps.readyViews().find(v => v.type === t).map.jumpTo({ center: [35.42, 38], zoom: 8 }), type);
}

let flying = null;
test.afterEach(() => clearInterval(flying));

test('from the Center\'s exit list into the approach\'s arrival list', async ({ browser, baseURL }) => {
  let { lat } = INBOUND;
  const move = () => { lat -= 0.00135; dcs().setUnit({ ...INBOUND, lat }); };
  move(); flying = setInterval(move, 1000);
  const { page, errors } = await stripsController(browser, baseURL, ['LTAA15L'], 'lists-ctr', { facilityId: 'ANKARA' });
  await onMap(page, 'CENTER');
  await expect(list(page, 'sectorIn')).toBeVisible();
  await expect(row(page, 'sectorOut')).toHaveCount(0);
  const id = await makeFlight(page, 'LTAA15L', 'VIPER11', { airborne: true, type: 'F16' });
  await expect.poll(async () => (await page.evaluate(([i]) => crc.flightWs.sendBind('LTAA15L', i, '11'), [id])).ok).toBe(true);
  await enter(page, 'LTAA15L', id, 'C LTAG');
  await enter(page, 'LTAA15L', id, 'VIA LBONE LBTWO');
  await enter(page, 'LTAA15L', id, '160');

  const ap = await stripsController(browser, baseURL, ['AP'], 'lists-ap');
  await onMap(ap.page, 'APPROACH');
  await expect(row(ap.page, 'arrivals')).toHaveCount(1, { timeout: 20000 });
  expect(await ap.page.evaluate(() => crc.flights.flightRecords().length), 'approach has no strip of it').toBe(0);
  await expect(cell(ap.page, 'arrivals', 'cs')).toHaveText('VIPER11');
  await expect(cell(ap.page, 'arrivals', 'eta')).toHaveText(TIME);
  await expect(cell(ap.page, 'arrivals', 'si')).toHaveText('LTAA15L');
  await expect(cell(ap.page, 'arrivals', 'cfl')).toBeDisabled();

  await expect(row(page, 'sectorOut')).toHaveCount(1);
  await expect(cell(page, 'sectorOut', 'etx')).toHaveText(TIME);
  await expect(cell(page, 'sectorOut', 'afl')).toHaveText(/^\d{3}[↑↓]?$/);
  await page.screenshot({ path: test.info().outputPath('exit.png') });

  // a value from the row
  await cell(page, 'sectorOut', 'cfl').click();
  await popup(page).locator('.strips-values button', { hasText: /^150$/ }).click();
  await expect(cell(page, 'sectorOut', 'cfl')).toHaveText('150');
  await expect(popup(page)).toHaveCount(0);
  await expect(row(page, 'sectorOut').first()).toHaveClass(/is-selected/);

  // the row lights its contact's label
  await cell(page, 'sectorOut', 'atyp').hover();
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'CENTER').label.at)).toBe('HOVER');
  await page.mouse.move(800, 900);

  // columns, order, length and place are the map's own
  await list(page, 'sectorOut').getByRole('button', { name: 'F', exact: true }).click();
  await page.screenshot({ path: test.info().outputPath('columns.png') });
  await popup(page).getByRole('button', { name: /^ADES/ }).click();
  await expect(popup(page), 'it stays for the next one').toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(list(page, 'sectorOut').locator('.flight-list-head button', { hasText: 'ADES' })).toHaveCount(0);
  await list(page, 'sectorOut').locator('.flight-list-head button', { hasText: 'C/S' }).click();
  const title = await list(page, 'sectorOut').locator('.flight-list-title').boundingBox();
  await page.mouse.move(title.x + 20, title.y + 6);
  await page.mouse.down(); await page.mouse.move(title.x + 120, title.y + 206, { steps: 4 }); await page.mouse.up();
  const kept = await page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'CENTER').show.lists.sectorOut);
  expect(kept.sort).toBe('cs');
  expect(kept.off).toContain('ades');
  expect(kept.place.y).toBeGreaterThan(150);

  // offered from the row, taken from the other one's
  await cell(page, 'sectorOut', 'si').click();
  await popup(page).getByRole('button', { name: 'HO AP', exact: true }).click();
  await expect(cell(page, 'sectorOut', 'si')).toHaveText(/^→/);
  await expect(row(ap.page, 'arrivals').first()).toHaveClass(/is-offered/);
  await ap.page.screenshot({ path: test.info().outputPath('arrival.png') });
  await cell(ap.page, 'arrivals', 'cs').click();
  await expect(row(ap.page, 'arrivals').first()).not.toHaveClass(/is-offered/);

  // closed: the setting is off
  await list(ap.page, 'arrivals').getByRole('button', { name: '✕' }).click();
  await expect(list(ap.page, 'arrivals')).toBeHidden();
  await expect(list(ap.page, 'departures')).toBeVisible();
  expect(errors()).toEqual([]);
  expect(ap.errors()).toEqual([]);
});

test('a departure in the approach\'s list: from the taxi on, released from its row', async ({ browser, baseURL }) => {
  const [cd, gc, lc, ap] = await Promise.all([['CD'], ['GC'], ['LC'], ['AP']].map(hats => walker(browser, baseURL, hats, `lists-${hats[0]}`)));
  await onMap(ap.page, 'APPROACH');
  await ap.line.focus();
  await ap.type('05 HFR');
  await makeFlight(cd.page, 'CD', 'VIPER11', { type: 'F16' });
  await cd.type('V11 C');
  await expect(row(ap.page, 'departures'), 'parked').toHaveCount(0);
  await cd.type('GC');
  await gc.take('VIPER11');
  await gc.type('T A B 05');
  await expect(cell(ap.page, 'departures', 'sts')).toHaveText('TAXI', { timeout: 15000 });
  await expect(cell(ap.page, 'departures', 'rwy')).toHaveText('05');
  await expect(cell(ap.page, 'departures', 'rel')).toBeDisabled();
  await gc.type('LC');
  await lc.take('VIPER11');
  await lc.type('HS');
  await expect(cell(ap.page, 'departures', 'sts')).toHaveText('HS');
  await expect(cell(ap.page, 'departures', 'rel')).toHaveText('REQ');
  await cell(ap.page, 'departures', 'rel').click();
  await ap.page.screenshot({ path: test.info().outputPath('release.png') });
  await popup(ap.page).locator('button').first().click();
  await expect(cell(ap.page, 'departures', 'rel')).toHaveText('REL');
  await lc.type('TO');
  await expect(cell(ap.page, 'departures', 'sts')).toHaveText('T/O');
  for (const c of [cd, gc, lc, ap]) expect(c.errors()).toEqual([]);
});
