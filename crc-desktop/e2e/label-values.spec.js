'use strict';

/* What an opened label of a radar map can do (docs/adr/0203): the levels, the way ahead, a heading drawn on the map, the handoff menu, and
   that the label's state survives what happens meanwhile. The Center gives the flight to Approach, whose map does the same. */

const { test, expect } = require('./helpers/test');
const { enter, makeFlight, stripsController } = require('./helpers/flights');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');

const dcs = useFakeDcs(test, { units: true, navPoints: [{ name: 'LBONE', lat: 37.9, lon: 35.42 }, { name: 'LBTWO', lat: 37.6, lon: 35.42 }] });
test.setTimeout(150000);

const INBOUND = { id: 11, name: 'VIPER11', lat: 38.1, lon: 35.42, altM: 5000, heading: 180, speed: 150 };

const at = (page) => page.evaluate(() => crc.maps.readyViews().find(v => v.type !== 'TACTICAL').label.at);
const fact = (page, id, name) => page.evaluate(([i, f]) => crc.flights.flightRecord(i).facts[f].values, [id, name]);
const popup = (page) => page.locator('.strips-popup');

/** Where the contact, its label or a value of its opened label stands on the page; null while it is not there. */
const spot = (page, what) => page.evaluate(async (w) => {
  const { fieldAt, glyphWidths } = await import('/js/maps/label-fields.js');
  const { map, openLabel, labelOffsets } = crc.maps.readyViews().find(v => v.type !== 'TACTICAL'), box = map.getCanvas().getBoundingClientRect();
  if (w === 'target' || w === 'label') {
    const t = crc.picture.tracks.values().next().value, [dLat, dLon] = w === 'label' ? labelOffsets.get(String(t.id)) ?? [0, 0] : [0, 0];
    const p = map.project([t.lon + dLon, t.lat + dLat]);
    return [p.x + box.left, p.y + box.top];
  }
  if (!openLabel) return null;
  for (let y = openLabel.y - 40; y < openLabel.y + 40; y += 4) for (let x = openLabel.x - 120; x < openLabel.x + 120; x += 4) {
    const hit = fieldAt(openLabel, { x, y }, glyphWidths(map, 'Roboto Mono Regular,Noto Sans Regular'));
    if (hit?.field === w) return [(hit.left + hit.right) / 2 + box.left, (hit.top + hit.bottom) / 2 + box.top];
  }
  return null;
}, what);

/** Puts the pointer on a value of the label, opened from its text. */
async function onValue(page, value) {
  await expect.poll(async () => {
    await page.mouse.move(...await spot(page, 'label'));
    const p = await spot(page, value);
    if (p) await page.mouse.move(...p);
    return page.evaluate(() => crc.maps.readyViews().find(v => v.type !== 'TACTICAL').label.field);
  }, { message: `the pointer on ${value}`, timeout: 15000 }).toBe(value);
}
async function open(page, value) {
  await onValue(page, value);
  await page.mouse.down(); await page.mouse.up();
  await expect(popup(page)).toBeVisible();
  expect(await at(page)).toBe('MENU');
}

async function onMap(page, type) {
  await waitForTheater(page, expect);
  if (!await page.evaluate((t) => crc.maps.readyViews().some(v => v.type === t), type)) await page.evaluate((t) => crc.dock.addMap({ type: t }), type);
  await expect.poll(() => page.evaluate((t) => crc.maps.readyViews().some(v => v.type === t), type), { timeout: 20000 }).toBe(true);
  await page.evaluate((t) => crc.maps.readyViews().find(v => v.type === t).map.jumpTo({ center: [35.42, 38], zoom: 8 }), type);
}

let flying = null;
test.afterEach(() => clearInterval(flying));

test('levels, the way ahead, a drawn heading and the handoff from the label', async ({ browser, baseURL }) => {
  let { lat } = INBOUND;
  const move = () => { lat -= 0.00135; dcs().setUnit({ ...INBOUND, lat }); };
  move(); flying = setInterval(move, 1000);
  const { page, errors } = await stripsController(browser, baseURL, ['LTAA15L'], 'label-ctr', { facilityId: 'ANKARA' });
  await onMap(page, 'CENTER');
  const id = await makeFlight(page, 'LTAA15L', 'VIPER11', { airborne: true, type: 'F16' });
  await expect.poll(async () => (await page.evaluate(([i]) => crc.flightWs.sendBind('LTAA15L', i, '11'), [id])).ok).toBe(true);
  await enter(page, 'LTAA15L', id, 'VIA LBONE LBTWO');

  await open(page, 'vertical');
  await page.mouse.move(...await spot(page, 'target'));
  expect(await at(page), 'the label stays open under its list').toBe('MENU');
  await expect(popup(page).locator('.is-near')).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('levels.png') });
  await popup(page).locator('.strips-values button', { hasText: /^210$/ }).click();
  await expect.poll(async () => (await fact(page, id, 'vertical')).alt).toBe(210);
  await expect(popup(page)).toHaveCount(0);

  await open(page, 'direct');
  const fixes = popup(page).locator('.strips-values button');
  await expect(fixes).toHaveText([/^LBONE\d{4}$/, /^LBTWO\d{4}$/], { timeout: 15000 }); // a speed takes two sweeps
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'CENTER').map.getSource('filed-route')._data.features.filter(f => f.properties.label).length)).toBe(2);
  await page.screenshot({ path: test.info().outputPath('fixes.png') });
  await fixes.nth(1).click();
  await expect.poll(async () => JSON.stringify(await fact(page, id, 'lateral'))).toContain('LBTWO');

  // Esc closes the list and frees the label
  await open(page, 'speed');
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  expect(await at(page)).not.toBe('MENU');

  // the heading: given up with Esc, then drawn to the east
  const [x, y] = await spot(page, 'target');
  await onValue(page, 'heading');
  await page.mouse.down(); await page.mouse.move(x + 200, y + 5, { steps: 4 });
  expect(await at(page)).toBe('TURNING');
  await page.keyboard.press('Escape'); await page.mouse.up();
  expect((await fact(page, id, 'lateral')).heading ?? null).toBeNull();
  await onValue(page, 'heading');
  await page.mouse.down(); await page.mouse.move(x + 200, y, { steps: 4 });
  await page.screenshot({ path: test.info().outputPath('turn.png') });
  await page.mouse.up();
  await expect.poll(async () => (await fact(page, id, 'lateral')).heading).toBeGreaterThan(70);
  const { heading } = await fact(page, id, 'lateral');
  expect([heading % 5, heading < 110]).toEqual([0, true]);

  // another value dragged moves the label and opens nothing
  await onValue(page, 'speed');
  const from = await spot(page, 'label');
  await page.mouse.down(); await page.mouse.move(from[0] + 80, from[1] + 60, { steps: 4 });
  expect(await at(page)).toBe('MOVING');
  await page.mouse.up();
  await expect(popup(page)).toHaveCount(0);

  await open(page, 'callsign');
  const give = popup(page).getByRole('button', { name: 'HO AP', exact: true });
  await expect(give).toBeVisible();
  await expect(popup(page).locator('button').first(), 'the handoffs before the frequencies').toHaveText(/^HO /);
  await page.screenshot({ path: test.info().outputPath('handoff.png') });
  await give.click();
  await expect(popup(page)).toHaveCount(0);

  // Approach is offered it: accepted from the same menu, on its own map
  const ap = await stripsController(browser, baseURL, ['AP'], 'label-ap');
  await onMap(ap.page, 'APPROACH');
  const state = (p, type) => p.evaluate((t) => { const [i, c] = crc.picture.tracks.entries().next().value; void t; return crc.atc.atcDisplay(i, c).view.state; }, type);
  await expect.poll(() => state(ap.page), { timeout: 15000 }).toBe('OFFERED');
  await open(ap.page, 'callsign');
  await ap.page.screenshot({ path: test.info().outputPath('offered.png') });
  await popup(ap.page).getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => state(ap.page), { timeout: 15000 }).toBe('MINE');
  await expect.poll(() => state(page), { timeout: 15000 }).toBe('SENT');
  await expect(popup(ap.page)).toHaveCount(0);

  // the contact goes while its label is open: the label's state goes with it
  await expect.poll(async () => { await ap.page.mouse.move(...await spot(ap.page, 'label')); return at(ap.page); }).toBe('HOVER');
  expect(await ap.page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'APPROACH').openLabel.lines.length)).toBeGreaterThan(2);
  clearInterval(flying);
  dcs().removeUnit(INBOUND.id);
  await expect.poll(() => ap.page.evaluate(() => crc.picture.tracks.size), { message: 'faded out: a lost contact stays for its grace', timeout: 40000 }).toBe(0);
  await expect.poll(() => at(ap.page)).toBe('IDLE');
  expect(errors()).toEqual([]); expect(ap.errors()).toEqual([]);
});
