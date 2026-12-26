'use strict';

/* The drawn charts on a Center map (crc-sync docs/adr/0202), from the real SOT through crc-sync: TMAs, navaids, and the airways the settings
 * switch on, inside the controller's own airspace. */

const { test, expect } = require('./helpers/test');
const { stripsController } = require('./helpers/flights');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { seedSotAsAdmin } = require('./helpers/sot');
const { putCharts, deleteCharts } = require('./helpers/charts');

useFakeDcs(test, {});
test.setTimeout(100000);
test.beforeAll(() => putCharts(seedSotAsAdmin));
test.afterAll(() => deleteCharts(seedSotAsAdmin));

const tips = (page, source) => page.evaluate((s) => crc.maps.lastUsedView().map.getSource(s)._data.features.map(f => f.properties.tip), source);
const drawn = (page, layer) => page.evaluate((l) => crc.maps.lastUsedView().map.queryRenderedFeatures({ layers: [l] }).map(f => f.properties.name).sort(), layer);

test('a Center map draws the charts its settings show', async ({ browser, baseURL }) => {
  const { page } = await stripsController(browser, baseURL, ['LTAA15L'], 'charts', { facilityId: 'ANKARA' });
  await waitForTheater(page, expect);
  await page.evaluate(() => crc.dock.addMap({ type: 'CENTER' }));
  await page.waitForFunction(() => crc.maps.lastUsedView()?.type === 'CENTER', null, { timeout: 20000 });
  await page.evaluate(() => crc.maps.lastUsedView().map.jumpTo({ center: [36.4, 37.7], zoom: 7 }));
  await expect.poll(() => tips(page, 'radar-lines'), { timeout: 20000 }).toContain('QQ TMA\n3500FT–FL240');
  expect(await tips(page, 'radar-lines')).not.toContain('QQXX CTR\nSFC–4000FT');
  await expect.poll(() => drawn(page, 'navaid-icons')).toEqual(['QQA', 'QQB', 'QQC']);
  expect(await tips(page, 'radar-airways')).toEqual([]);

  await page.evaluate(() => crc.settingsRegistry.setSetting('mapCENTERroutes', 'Low'));
  await expect.poll(async () => [...new Set(await tips(page, 'radar-airways'))].sort()).toContain('QA1 QA2');
  const pointAt = (lon, lat) => page.evaluate(([x, y]) => {
    const { map } = crc.maps.lastUsedView(), p = map.project([x, y]), b = map.getCanvas().getBoundingClientRect();
    return [p.x + b.left, p.y + b.top];
  }, [lon, lat]);
  const tip = page.locator('.map-tip');
  for (const [at, text] of [[[35.4, 37.5], 'QQA VOR/DME'], [[36.75, 37.875], 'QA1 QA2'], [[36.4, 38.3], 'QQ TMA3500FT–FL240']]) {
    await expect.poll(async () => { await page.mouse.move(5, 400); await page.mouse.move(...await pointAt(...at)); return (await tip.textContent()).replaceAll('\n', ''); }).toBe(text);
  }
  await page.screenshot({ path: test.info().outputPath('charts.png') });
});

test('an Approach map shows the minimum altitudes round its radar, until the setting is off', async ({ browser, baseURL }) => {
  const { page } = await stripsController(browser, baseURL, ['AP'], 'mva');
  await waitForTheater(page, expect);
  await page.evaluate(() => crc.dock.addMap({ type: 'APPROACH' }));
  await page.waitForFunction(() => crc.maps.lastUsedView()?.type === 'APPROACH', null, { timeout: 20000 });
  const seen = () => page.evaluate(() => crc.maps.lastUsedView().map.queryRenderedFeatures({ layers: ['radar-minimum-numbers'] }).map(f => f.properties.text).sort());
  await page.evaluate(() => crc.maps.lastUsedView().map.jumpTo({ center: [35.4, 37.2], zoom: 8 }));
  await expect.poll(seen, { timeout: 20000 }).toEqual(['144', '22']);
  await page.screenshot({ path: test.info().outputPath('minimums.png') });
  await page.evaluate(() => crc.settingsRegistry.setSetting('mapAPPROACHminimums', false));
  await expect.poll(seen).toEqual([]);
});

test('a Center map shows them, and the control zones, once the Approach map is closed and it is zoomed in', async ({ browser, baseURL }) => {
  const { page, errors } = await stripsController(browser, baseURL, ['LTAA15L'], 'taken-mva', { facilityId: 'ANKARA' });
  await waitForTheater(page, expect);
  await page.evaluate(() => crc.ws.sendEfspSetPositions('INCIRLIK', ['AP']));
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews().map(v => v.type).sort()), { timeout: 30000 }).toEqual(['APPROACH', 'CENTER']);
  const zoom = (z) => page.evaluate((to) => { crc.maps.readyViews().find(v => v.type === 'CENTER').map.jumpTo({ center: [35.4, 37.2], zoom: to }); }, z);
  const seen = () => page.evaluate(() => {
    const { map } = crc.maps.readyViews().find(v => v.type === 'CENTER');
    return [map.getSource('radar-minimums')._data.features.map(f => f.properties.text).filter(Boolean).sort().join(' '), map.getSource('radar-lines')._data.features.some(f => f.properties.tip.startsWith('QQXX CTR'))];
  });
  const closed = (on) => page.evaluate((o) => crc.dock.showMap({ type: 'APPROACH', facility: 'INCIRLIK' }, o), !on);
  await zoom(8);
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'APPROACH').map.getSource('radar-minimums')._data.features.length), { message: 'the Approach map has them itself', timeout: 20000 }).toBeGreaterThan(0);
  expect(await seen()).toEqual(['', false]);
  await closed(true);
  await expect.poll(seen, { timeout: 15000 }).toEqual(['144 22', true]);
  await page.screenshot({ path: test.info().outputPath('taken-over.png') });
  await zoom(6);
  await expect.poll(seen).toEqual(['', false]);
  await zoom(8);
  await expect.poll(seen).toEqual(['144 22', true]);
  await closed(false);
  await expect.poll(seen, { timeout: 15000 }).toEqual(['', false]);
  expect(errors()).toEqual([]);
});
