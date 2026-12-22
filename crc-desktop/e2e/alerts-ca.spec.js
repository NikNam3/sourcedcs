'use strict';

/* The conflict alert the STARS way (STATE-MODEL-PLAN-S4-ALERTS Tasks 5 and 6): two aircraft of the fake DCS head-on at
   one altitude, both bound to flights this controller holds. Line 0 shows a flashing red CA, a click on the target
   acknowledges it (steady), SUPPRESS in the track panel takes it off the display (5-14-6 c.1), RESTORE brings it back.
   A controller holding a second hat where it shows has it suppressed there too (one person, one acknowledgement, H176). */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { stripsController, makeFlight, endFlights } = require('./helpers/flights');

const dcs = useFakeDcs(test, { units: true });
// 10 NM apart on one meridian, nose to nose at 3,000 m, 150 m/s each: a CA within the two-minute look-ahead.
const A = { id: 7, name: 'VIPER11', lat: 37.10, lon: 35.6, altM: 3000, heading: 0, speed: 150 };
const B = { id: 8, name: 'COLT21', lat: 37.10 + 10 / 60, lon: 35.6, altM: 3000, heading: 180, speed: 150 };

let _flying = null;
function fly() {
  let a = A.lat; let b = B.lat;
  const move = () => {
    dcs().setUnit({ ...A, lat: a });
    dcs().setUnit({ ...B, lat: b });
    a += 150 / 111000; b -= 150 / 111000;
  };
  move();
  _flying = setInterval(move, 1000);
}
test.afterEach(() => clearInterval(_flying));

const line0 = (page, trackId) => page.evaluate((id) => {
  const t = crc.picture.tracks.get(String(id));
  return t ? crc.atc.atcDisplay(String(id), t).view.line0.map(s => `${s.text}${s.blink ? '*' : ''}`) : null;
}, trackId);

async function boundPair(page, hat) {
  await page.waitForFunction(() => crc.picture.tracks.size === 2);
  for (const [unit, callsign] of [[A, 'VIPER11'], [B, 'COLT21']]) {
    const id = await makeFlight(page, hat, callsign, { airborne: true, type: 'F16' });
    const ack = await page.evaluate(([h, i, t]) => crc.flightWs.sendBind(h, i, t), [hat, id, String(unit.id)]);
    if (!ack.ok) throw new Error(`bind ${callsign}: ${JSON.stringify(ack.refusal)}`);
  }
}

test('CA flashes, a click makes it steady, SUPPRESS takes it off and RESTORE brings it back', async ({ browser, baseURL }) => {
  fly();
  const ap = await stripsController(browser, baseURL, ['AP'], 'ca-ap');
  const { page } = ap;
  await waitForTheater(page, expect);
  await boundPair(page, 'AP');

  await expect.poll(() => line0(page, A.id), { timeout: 20000 }).toEqual(['CA*']);
  await page.evaluate((id) => crc.atc.atcTargetClick(String(id)), A.id);
  await expect.poll(() => line0(page, A.id)).toEqual(['CA']);
  await expect.poll(() => line0(page, B.id)).toEqual(['CA'], 'one acknowledgement for the pair at this scope');

  await page.evaluate((id) => crc.trackPanel.showTrackPanel(String(id)), A.id);
  await page.locator('#tp-alerts .tp-alert-suppress', { hasText: 'SUPPRESS' }).click();
  await expect.poll(() => line0(page, A.id)).toEqual([]);
  await page.locator('#tp-alerts .tp-alert-suppress', { hasText: 'RESTORE' }).click();
  await expect.poll(() => line0(page, A.id)).toEqual(['CA']);
  await endFlights(page);
});

test('a second hat: one SUPPRESS takes it off at both Positions where it shows (H176)', async ({ browser, baseURL }) => {
  fly();
  const both = await stripsController(browser, baseURL, ['AP', 'LC'], 'ca-two-hats');
  const { page } = both;
  await waitForTheater(page, expect);
  await page.waitForFunction(() => crc.picture.tracks.size === 2);
  const v = await makeFlight(page, 'AP', 'VIPER11', { airborne: true, type: 'F16' });
  const c = await makeFlight(page, 'LC', 'COLT21', { airborne: true, type: 'F16' });
  for (const [hat, id, unit] of [['AP', v, A], ['LC', c, B]]) {
    const ack = await page.evaluate(([h, i, t]) => crc.flightWs.sendBind(h, i, t), [hat, id, String(unit.id)]);
    if (!ack.ok) throw new Error(JSON.stringify(ack.refusal));
  }
  const shownAt = () => page.evaluate(() => crc.alerts.getAllEfspConflicts().map(x => [x.shownAt.slice().sort(), (x.suppressedAt || []).slice().sort()]));
  await expect.poll(shownAt, { timeout: 20000 }).toEqual([[['AP', 'LC'], []]]);
  await page.evaluate((id) => crc.trackPanel.showTrackPanel(String(id)), A.id);
  await page.locator('#tp-alerts .tp-alert-suppress', { hasText: 'SUPPRESS' }).click();
  await expect.poll(shownAt).toEqual([[['AP', 'LC'], ['AP', 'LC']]]);
  await expect.poll(() => line0(page, B.id)).toEqual([]);
  await endFlights(page);
});
