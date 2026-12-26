'use strict';

/* The strips on the scope (STATE-MODEL-PLAN-S3 Task 11): an aircraft of the fake DCS on a real radar picture. A strip is
   bound to its target by the menu and a click, the target and the strip select each other, and a handoff is accepted by
   a click on the target. */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { stripsController, makeFlight, enter, endFlights, strip } = require('./helpers/flights');

const dcs = useFakeDcs(test, { units: true });
const AIRCRAFT = { id: 7, name: 'VIPER11', lat: 37.15, lon: 35.6, altM: 3000, heading: 90, speed: 150 };

// It flies: the client takes an airborne contact that stands still for a despawned one and drops it (app.js).
let _flying = null;
function fly() {
  let { lon } = AIRCRAFT;
  const move = () => { dcs().setUnit({ ...AIRCRAFT, lon }); lon += 0.0017; }; // 150 m/s east
  move();
  _flying = setInterval(move, 1000);
}
test.afterEach(() => clearInterval(_flying));

/** Clicks the target on the map, once the radar shows it. */
async function clickTarget(page) {
  await page.waitForFunction(() => crc.picture.tracks.size === 1 && !!crc.maps.lastUsedView());
  const at = await page.evaluate(async () => {
    const [t] = crc.picture.tracks.values();
    const { map } = crc.maps.lastUsedView();
    map.jumpTo({ center: [t.lon, t.lat], zoom: 9 });
    crc.geojson.updateMap();
    await new Promise(resolve => map.once('idle', resolve));
    const p = map.project([t.lon, t.lat]);
    const box = map.getCanvas().getBoundingClientRect();
    return { x: p.x + box.left, y: p.y + box.top };
  });
  await page.mouse.click(at.x, at.y);
}
const display = (page) => page.evaluate(() => {
  const [[id, t]] = crc.picture.tracks;
  const { view, lines, rel } = crc.atc.atcDisplay(id, t);
  return { kind: view.kind, pos: view.posChar, blink: view.blinkBlock, mine: rel.mine, text: lines.map(l => l.map(s => s.text).join('')) };
});

test('bind by a click, select from either side, accept a handoff on the target', async ({ browser, baseURL }) => {
  fly();
  const ap = await stripsController(browser, baseURL, ['AP'], 'scope-ap');
  const ctr = await stripsController(browser, baseURL, ['LTAA15L'], 'scope-ctr', { facilityId: 'ANKARA' });
  const { page } = ap;
  await waitForTheater(page, expect);
  const id = await makeFlight(ctr.page, 'LTAA15L', 'VIPER11', { airborne: true, type: 'F16' });

  // bound by Center's menu and a click; Esc would have let it go
  await strip(ctr.page, 'VIPER11', 'LTAA15L').locator('.strip-menu').click();
  await ctr.page.getByRole('button', { name: 'Bind' }).click();
  await expect.poll(() => ctr.page.evaluate(() => crc.maps.lastUsedView().map.getCanvas().style.cursor)).toBe('cell');
  await clickTarget(ctr.page);
  await expect.poll(() => ctr.page.evaluate((i) => crc.flights.flightRecord(i).bindings.track ?? null, id)).not.toBeNull();
  await expect.poll(() => ctr.page.evaluate(() => crc.maps.lastUsedView().map.getCanvas().style.cursor)).toBe('crosshair');
  await enter(ctr.page, 'LTAA15L', id, '060');
  await expect.poll(async () => (await display(ctr.page)).text.at(-1)).toMatch(/A060/);
  expect((await display(ctr.page)).mine).toBe(true);

  // the target selects its strip, the keyboard is in the line
  await ctr.page.keyboard.press('Escape');
  await ctr.page.evaluate(() => crc.selection.clearSelection());
  await clickTarget(ctr.page);
  await expect(strip(ctr.page, 'VIPER11', 'LTAA15L')).toHaveAttribute('data-selected', 'true');
  await expect(ctr.page.locator('.strips-input')).toBeFocused();
  await expect.poll(() => ctr.page.evaluate(() => crc.geojson.buildRefDot().features.length)).toBe(1);
  await ctr.page.screenshot({ path: test.info().outputPath('scope-mine.png') });

  // offered to approach: its block flashes there, a click accepts it
  await enter(ctr.page, 'LTAA15L', id, 'HO AP');
  await expect.poll(async () => (await display(page)).blink).toBe(true);
  await page.screenshot({ path: test.info().outputPath('scope-offered.png') });
  await clickTarget(page);
  await expect.poll(async () => (await display(page)).mine).toBe(true);
  await expect(strip(page, 'VIPER11', 'AP')).toHaveAttribute('data-selected', 'true');

  // approach's, but the dot of its frequency comes with the call-in only
  await enter(ctr.page, 'LTAA15L', id, 'AP');
  await expect.poll(() => page.evaluate((i) => crc.flights.flightRecord(i).facts.frequency.values.position, id)).toBe('AP');
  expect((await display(page)).text.join(' ')).not.toContain('•');
  await enter(page, 'AP', id, 'CI');
  await expect.poll(async () => (await display(page)).text.join(' ')).toContain('•VIPER11');
  expect((await display(ctr.page)).text.join(' ')).not.toContain('•');
  await page.screenshot({ path: test.info().outputPath('scope-on-frequency.png') });
  await endFlights(page);
  expect([...ap.errors(), ...ctr.errors()]).toEqual([]);
  await ap.context.close();
  await ctr.context.close();
});
