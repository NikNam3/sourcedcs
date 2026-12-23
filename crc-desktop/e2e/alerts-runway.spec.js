'use strict';

/* The runway safety logic at the tower (STATE-MODEL-PLAN-S4-ALERTS Tasks 12 and 13; ASDE-X): an aircraft stopped on LTAG's
   runway and one on short final to 05. The tower sees the RUNWAY alert in its box with a red octagon round each target,
   ACK silences it, and an inhibited target takes no part (the alert ends, a square marks it). */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { stripsController } = require('./helpers/flights');

const dcs = useFakeDcs(test, { units: true });
const T05 = { lat: 36.99382, lon: 35.41255 }; const T23 = { lat: 37.01027, lon: 35.43963 };
const H = 52.7 * Math.PI / 180;
const ON_RWY = { id: 21, name: 'TUG3', type: 'F-16C_50', lat: (T05.lat + T23.lat) / 2, lon: (T05.lon + T23.lon) / 2, altM: 70, heading: 140, speed: 0 };
const FINAL = { id: 22, name: 'VIPER11', lat: T05.lat - 0.8 * 0.0167 * Math.cos(H), lon: T05.lon - 0.8 * 0.0167 * Math.sin(H) / Math.cos(37 * Math.PI / 180),
  altM: 70 + 76, heading: 52.7, speed: 72 };

let _t = null;
function hold() {
  const put = () => { dcs().setUnit(ON_RWY); dcs().setUnit(FINAL); };
  put();
  _t = setInterval(put, 1000);
}
test.afterEach(() => clearInterval(_t));

const runwayAlerts = (page) => page.evaluate(() => crc.alerts.alertsOfKind('RUNWAY').map(a => a.text));

test('the tower sees 05 OCC with an octagon per target; ACK silences it; an inhibited target ends it', async ({ browser, baseURL }) => {
  hold();
  const { page } = await stripsController(browser, baseURL, ['LC'], 'rwy-lc');
  await waitForTheater(page, expect);
  await expect.poll(() => runwayAlerts(page), { timeout: 20000 }).toEqual(['05 OCC']);
  const box = page.locator('.scope-list[data-list="runway"]');
  // Neither has a strip, so each is named by its track number (identity, docs/adr/0059): never the DCS unit name.
  await expect(box.locator('.scope-list-row')).toHaveText([/^05\/23 TN\d+ TN\d+ 05 OCC$/]);
  await expect(box.locator('.scope-list-row-new')).toHaveCount(1);
  await box.locator('.scope-list-key', { hasText: 'ACK' }).click();
  await expect(box.locator('.scope-list-row-new')).toHaveCount(0);
  const octagons = () => page.evaluate(() => crc.maps.lastUsedView().map.getSource('runway-alerts')._data.features.filter(f => f.properties.shape === 'OCTAGON').length);
  await expect.poll(octagons).toBe(2);

  await page.waitForFunction((id) => crc.picture.tracks.has(String(id)), ON_RWY.id);
  await page.evaluate((id) => crc.trackPanel.showTrackPanel(String(id)), ON_RWY.id);
  await page.locator('#tp-alerts .tp-runway-inhibit', { hasText: 'RWY INHIBIT' }).click();
  await expect.poll(() => runwayAlerts(page)).toEqual([]);
  await expect.poll(() => page.evaluate(() => crc.maps.lastUsedView().map.getSource('runway-alerts')._data.features.map(f => f.properties.shape))).toEqual(['SQUARE']);
});

test('a controller who is not the tower has no runway box', async ({ browser, baseURL }) => {
  hold();
  const { page } = await stripsController(browser, baseURL, ['AP'], 'rwy-ap');
  await waitForTheater(page, expect);
  // Both aircraft are in the AP's picture, so the alert stands; it is the tower's, and this controller is sent none.
  await page.waitForFunction(() => crc.picture.tracks.size === 2);
  await expect(page.locator('.scope-list[data-list="runway"]')).toBeHidden();
  expect(await runwayAlerts(page)).toEqual([]);
});
