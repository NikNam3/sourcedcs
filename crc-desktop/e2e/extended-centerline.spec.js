'use strict';

/* The extended centreline out from the runway in use: on Approach's map for the field its airport panel shows, although crc-sync
   could not say the runway's heading the first time it was asked. */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { openPanel } = require('./helpers/app');

const wind = { speed: 8, dir: 230 };
useFakeDcs(test, { weather: { wind: { atGround: wind, at2000: wind, at8000: wind }, groundTurbulence: 0, season: { temperature: 22 }, qnh: 760,
  visibility: { distance: 80000 }, enable_fog: false, fog: { thickness: 0, visibility: 0 }, enable_dust: false, dust_density: 0,
  clouds: { base: 700, thickness: 300, density: 4, iprecptns: 0 }, name: 'E2E' } });

const drawn = (page) => page.evaluate(() => crc.geojson.buildExtendedCenterline(9, 25).features.filter(f => f.properties.kind === 'centerline').length);

test('drawn for Approach, also after a first answer that failed', async ({ page }) => {
  let asked = 0;
  await page.route('**/api/magnetic/to-true*', (route) => { asked += 1; return asked === 1 ? route.fulfill({ status: 503, json: { error: 'magnetic variation unknown here' } }) : route.continue(); });
  await openPanel(page, { signedOn: ['AP'], controller: 'ecl', map: 'APPROACH' });
  await waitForTheater(page, expect);
  await expect.poll(() => drawn(page), { timeout: 30000 }).toBe(1);
  expect(asked).toBeGreaterThan(1);
});
