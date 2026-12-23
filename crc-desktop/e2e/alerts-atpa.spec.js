'use strict';

/* ATPA (STATE-MODEL-PLAN-S4-ALERTS Tasks 19 and 20): a KC-135 at 3 NM on LTAG 05's final at 140 kt and an F-16 at 7 NM
   behind it at 220 kt, both bound to flights this approach controller holds. The 3.5 NM CWT minimum (C ahead of G) is
   lost in under 24 s: the F-16's block ends line 3 with the red distance, and a red cone runs from it toward the tanker. */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { stripsController, makeFlight } = require('./helpers/flights');

const dcs = useFakeDcs(test, { units: true });
const T05 = { lat: 36.99382, lon: 35.41255 };
const H = 52.7 * Math.PI / 180;
const before05 = (nm) => ({ lat: T05.lat - nm * (1 / 60) * Math.cos(H), lon: T05.lon - nm * (1 / 60) * Math.sin(H) / Math.cos(37 * Math.PI / 180) });
const KT = 1852 / 3600;
const TANKER = { id: 31, name: 'SHELL1', type: 'KC-135', ...before05(3), altM: 360, heading: 52.7, speed: 140 * KT };
const VIPER = { id: 32, name: 'VIPER11', type: 'F-16C_50', ...before05(7), altM: 750, heading: 52.7, speed: 220 * KT };

let _t = null;
function hold() {
  const put = () => { dcs().setUnit(TANKER); dcs().setUnit(VIPER); };
  put();
  _t = setInterval(put, 1000);
}
test.afterEach(() => clearInterval(_t));

test('the follower\'s block shows the red distance and a red cone points at the leader', async ({ browser, baseURL }) => {
  hold();
  const { page } = await stripsController(browser, baseURL, ['AP'], 'atpa-ap');
  await waitForTheater(page, expect);
  await page.waitForFunction(() => crc.picture.tracks.size === 2);
  for (const [unit, callsign, type] of [[TANKER, 'SHELL1', 'K35R'], [VIPER, 'VIPER11', 'F16']]) {
    const id = await makeFlight(page, 'AP', callsign, { airborne: true, type });
    const ack = await page.evaluate(([i, t]) => crc.flightWs.sendBind('AP', i, t), [id, String(unit.id)]);
    if (!ack.ok) throw new Error(`bind ${callsign}: ${JSON.stringify(ack.refusal)}`);
  }
  const atpa = () => page.evaluate(() => crc.alerts.alertsOfKind('ATPA').map(a => `${a.leader}>${a.follower} ${a.level} ${a.distanceNm}`));
  await expect.poll(atpa, { timeout: 20000 }).toEqual(['31>32 WARNING 4']);

  const line3End = () => page.evaluate((id) => {
    const d = crc.atc.atcDisplay(String(id), crc.picture.tracks.get(String(id)));
    const last = d.lines[d.lines.length - 1];
    return { text: last[last.length - 1].text, red: last[last.length - 1].color === d.palette.alert };
  }, VIPER.id);
  await expect.poll(line3End).toEqual({ text: '4.0', red: true });
  const cones = () => page.evaluate(() => crc.maps.lastUsedView().map.getSource('atpa-cones')._data.features.map(f => `${f.properties.follower} ${f.properties.level}`));
  await expect.poll(cones).toEqual(['32 WARNING']);
});
