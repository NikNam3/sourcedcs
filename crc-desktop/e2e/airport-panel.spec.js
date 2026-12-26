'use strict';

/* The airport panel (V26-PLAN-4A step 9, crc-sync docs/adr/0189): the mission's weather (a fake DCS load with weather,
   through the SOT's sim.weather), the runway picked into the wind at the mission load, and crc-sync's own ATIS on
   LTAG's ATIS record. The tower takes the runway out of use: the ATIS goes off the air and says why; it puts the other
   end in use: the ATIS comes back with the next letter (JO 7110.65 ¶2-9-2 b). */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { stripsController } = require('./helpers/flights');

// 8 m/s at the ground, 6 km visibility, a 2,000 ft scattered layer: VFR, a wind well over 5 kt, so an end is picked.
const WEATHER = {
  wind: { atGround: { speed: 8, dir: 230 }, at2000: { speed: 10, dir: 240 }, at8000: { speed: 20, dir: 250 } },
  groundTurbulence: 0, season: { temperature: 22 }, qnh: 760, visibility: { distance: 80000 },
  enable_fog: false, fog: { thickness: 0, visibility: 0 }, enable_dust: false, dust_density: 0,
  clouds: { base: 700, thickness: 300, density: 4, iprecptns: 0 }, name: 'E2E',
};
useFakeDcs(test, { weather: WEATHER });

const section = (page, id) => page.locator(`.airport-panel .ap-sec[data-section="${id}"]`);
const value = (page, id) => section(page, id).locator('.ap-v');

test('the tower reads the weather, the runway in use and the ATIS; a runway change takes the next letter', async ({ browser, baseURL }) => {
  const { page, errors } = await stripsController(browser, baseURL, ['LC'], 'ap-lc');
  await waitForTheater(page, expect);
  await page.evaluate(() => crc.dock.toggleDockPanel('airport', true));
  await expect(page.locator('.airport-panel .ap-id')).toHaveText('LTAG');

  await expect(value(page, 'wx')).toHaveText(/^\d{3}\/\d+ VIS 10 (FEW|SCT|BKN)0\d\d$/, { timeout: 20000 });
  await expect(section(page, 'wx')).not.toHaveClass(/attn|bad/);
  await expect(value(page, 'rwy')).toHaveText(/^▶(05|23)$/, { timeout: 20000 });
  const first = (await value(page, 'rwy').textContent()).slice(1);
  const other = first === '05' ? '23' : '05';

  await expect(value(page, 'atis')).toHaveText(/^A \d{4}Z · on air$/, { timeout: 20000 });
  await expect(section(page, 'atis').locator('.ap-x')).toHaveText('377.475 / 129.750');
  await expect(section(page, 'atis').locator('.ap-pre')).toContainText('INCIRLIK INFORMATION ALFA');
  await expect(section(page, 'atis').locator('.ap-pre')).toContainText('LANDING AND DEPARTING RUNWAY');

  // RUNWAY open: each end a chip; the in-use one out of use, then the other in use.
  await section(page, 'rwy').locator('.ap-sh').click();
  await section(page, 'rwy').locator(`.ap-chip[data-runway-end="LTAG/${first}"]`).click();
  await page.locator('.strips-popup button', { hasText: `${first} X USE` }).click();
  await expect(value(page, 'rwy')).toHaveText('NO RUNWAY IN USE');
  await expect(section(page, 'rwy')).toHaveClass(/attn/);
  await expect(value(page, 'atis')).toHaveText('OFF AIR · no runway in use');
  await expect(section(page, 'atis')).toHaveClass(/attn/);

  await section(page, 'rwy').locator(`.ap-chip[data-runway-end="LTAG/${other}"]`).click();
  await page.locator('.strips-popup button', { hasText: `${other} USE` }).first().click();
  await expect(value(page, 'rwy')).toHaveText(`▶${other}`);
  await expect(value(page, 'atis')).toHaveText(/^B \d{4}Z · on air$/);
  await expect(section(page, 'atis').locator('.ap-pre')).toContainText('INFORMATION BRAVO');
  expect(errors()).toEqual([]);
});

test('the ATIS frequency is only shown here; the FREQUENCIES panel sets it', async ({ browser, baseURL }) => {
  const { page, errors } = await stripsController(browser, baseURL, ['LC'], 'ap-freq');
  await waitForTheater(page, expect);
  await page.evaluate(() => crc.dock.toggleDockPanel('airport', true));
  await expect(section(page, 'atis').locator('.ap-x')).toHaveText('377.475 / 129.750', { timeout: 20000 });
  await expect(page.locator('.airport-panel input')).toHaveCount(0);
  await page.evaluate(() => crc.dock.toggleDockPanel('frequencies', true));
  await page.locator('#frequency-find').fill('ltag atis-vhf');
  const row = page.locator('#frequency-panel .freq-row[data-key="LTAG/ATIS-VHF"]');
  await row.locator('.freq-value').click();
  await row.locator('.freq-input').fill('251');
  await row.locator('.freq-input').press('Enter');
  await expect(row.locator('.freq-error')).toContainText('VHF band');
  await row.locator('.freq-input').fill('129.775');
  await row.locator('.freq-input').press('Enter');
  await expect(row.locator('.freq-value')).toHaveText('129.775');
  await page.evaluate(() => crc.dock.toggleDockPanel('frequencies', false)); // the airport's tab is in front again
  await expect(section(page, 'atis').locator('.ap-x')).toHaveText('377.475 / 129.775');
  expect(errors()).toEqual([]);
});

test('it opens as the tower is taken, stays for Ground, and goes when nothing is held', async ({ browser, baseURL }) => {
  const { page, errors } = await stripsController(browser, baseURL, ['LC'], 'ap-auto');
  await waitForTheater(page, expect);
  const panel = page.locator('.airport-panel');
  const hold = async (...ids) => {
    await page.evaluate((p) => crc.ws.sendEfspSetPositions('INCIRLIK', p), ids);
    await expect.poll(() => page.evaluate(() => crc.picture.coverageSignedOnPositions.map(p => p.positionId))).toEqual(ids);
  };
  await expect(panel).toHaveCount(1, { timeout: 20000 });
  await hold('GC');
  await expect(panel).toHaveCount(1);
  await page.locator('#btn-radars').click();
  await expect(page.locator('[data-panel="AIRPORT"]').getByRole('button')).toHaveText(['+']);
  await page.locator('#radars-panel').screenshot({ path: test.info().outputPath('panels.png') });
  await hold();
  await expect(panel).toHaveCount(0);
  expect(errors()).toEqual([]);
});
