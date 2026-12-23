'use strict';

/* The maps follow the Positions held (docs/adr/0201): each brings its own, the PANELS panel offers no other, and the Ground map shows what
 * rolls on the field. */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');

const dcs = useFakeDcs(test, { units: true });
test.setTimeout(60000);

const maps = (page) => page.evaluate(() => crc.dock.openMaps().map(m => m.title).sort());
const take = (page, facility, positions) => page.evaluate(([f, p]) => crc.ws.sendEfspSetPositions(f, p), [facility, positions]);

test('a Position brings its map, losing it takes the map away, and only the maps of the Positions held are offered', async ({ page }) => {
  await openPanel(page, { signedOn: ['LC'], map: null });
  await expect.poll(() => maps(page)).toEqual(['GROUND LTAG']);
  await page.locator('#btn-radars').click();
  const rows = page.locator('.panel-maps-title ~ .panel-ctrl-row');
  await expect(rows).toHaveText(['GROUND LTAG', 'APPROACH']);
  await expect(page.locator('#topbar')).not.toContainText('+ MAP');
  const slider = (name) => page.locator(`[data-panel="${name}"] .toggle-slider`), isOn = (name) => page.locator(`[data-panel="${name}"] input`);
  await expect(isOn('APPROACH')).not.toBeChecked();
  await slider('APPROACH').click();
  await expect.poll(() => maps(page)).toEqual(['APPROACH', 'GROUND LTAG']);
  await slider('GROUND LTAG').click();
  await expect.poll(() => maps(page)).toEqual(['APPROACH']);
  await expect(rows, 'a slider turned off keeps its row').toHaveText(['GROUND LTAG', 'APPROACH']);
  await expect(isOn('GROUND LTAG')).not.toBeChecked();
  await page.locator('#radars-panel').screenshot({ path: test.info().outputPath('panels.png') });
  await slider('GROUND LTAG').click();
  await expect.poll(() => maps(page)).toEqual(['APPROACH', 'GROUND LTAG']);

  await take(page, 'ANKARA', ['S15L']);
  await expect.poll(() => maps(page)).toEqual(['APPROACH', 'CENTER', 'GROUND LTAG']);
  await take(page, 'INCIRLIK', []);
  await expect.poll(() => maps(page)).toEqual(['CENTER']);
  await take(page, 'ANKARA', []);
  await expect.poll(() => page.evaluate(() => crc.ws.getSignedOnPositions('ANKARA'))).toEqual([]);
  expect(await maps(page), 'no Position: what is open stays').toEqual(['CENTER']);
});

test('Ground sees the aircraft on the field, turned the way they roll, and none in the air', async ({ page }) => {
  let lat = 36.9990;
  const move = () => { lat += 0.0001; dcs().setUnit({ id: 1, name: 'TAXI', lat, lon: 35.4210, altM: 48, heading: 0, speed: 8 }); };
  dcs().setUnit({ id: 2, name: 'OVERHEAD', lat: 37.0, lon: 35.42, altM: 3000, heading: 90, speed: 150 });
  move(); const rolling = setInterval(move, 1000);
  try {
    const { consoleErrors } = await openPanel(page, { signedOn: ['GC'], map: null });
    await waitForTheater(page, expect);
    const units = () => page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'GROUND')?.map.getSource('units')._data.features.map(f => [f.properties.symbol, f.properties.rotate]) ?? []);
    await expect.poll(units, { timeout: 30000 }).toEqual([['ground/aircraft/#fff249', 0]]);
    const ends = await page.evaluate(() => crc.maps.readyViews()[0].map.getSource('ground-ends')._data.features.map(f => f.properties.name));
    expect(ends).toEqual(['05', '23']);
    const centre = await page.evaluate(() => { const c = crc.maps.readyViews()[0].map.getCenter(); return [c.lat, c.lng].map(v => Math.round(v * 100) / 100); });
    expect(centre, 'it opens on the airfield').toEqual([37, 35.43]);
    await page.screenshot({ path: test.info().outputPath('ground.png') });
    const far = await page.evaluate(() => { const { map } = crc.maps.readyViews()[0]; map.jumpTo({ center: [30, 40], zoom: 3 }); const c = map.getCenter(); return [map.getZoom(), Math.abs(c.lat - 37), Math.abs(c.lng - 35.43)]; });
    expect(far[0], 'it cannot be zoomed out far').toBeGreaterThanOrEqual(12);
    expect(Math.max(far[1], far[2]), 'nor moved away from the airfield').toBeLessThan(0.15);
    await page.screenshot({ path: test.info().outputPath('ground-far.png') });
    expect(consoleErrors.filter(e => /TypeError|ReferenceError|is not a|undefined|layers?\./.test(e))).toEqual([]);
  } finally { clearInterval(rolling); }
});
