'use strict';

/* The published points on the scope map (crc-sync docs/adr/0193), from the real SOT through crc-sync: the layer menu's Points
 * switch draws them, and a name the mission has too is drawn once, where the mission has it. Names and places are invented. */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { seedSotAsAdmin } = require('./helpers/sot');

test.describe.configure({ timeout: 90000 });
useFakeDcs(test, { navPoints: [{ name: 'MANAZ', lat: 36.6, lon: 34.9 }] });

const record = (lat, lon, boundary) => ({ lat, lon, boundary, entry: null, exit: null, source: 'AIP-XX', cycle: '2026-01-01' });
const POINTS = { QQAAA: record(37.3, 34.6, true), QQBBB: record(37.4, 35.9, false), MANAZ: record(36.605, 34.9, false) };

test.beforeAll(async () => {
  for (const [key, r] of Object.entries(POINTS)) await seedSotAsAdmin('points', 'published', { op: 'put', key, record: r });
});
test.afterAll(async () => {
  for (const key of Object.keys(POINTS)) await seedSotAsAdmin('points', 'published', { op: 'delete', key });
});

/** The names drawn in `layers`, sorted, each as often as it is there. */
const drawn = (page, layers) => page.evaluate((ids) => crc.maps.lastUsedView().map.queryRenderedFeatures({ layers: ids }).map(f => f.properties.name).sort(), layers);
const PUBLISHED = ['pubpt-icons', 'pubpt-names', 'pubpt-names-boundary'];
const ICONS = ['navpt-icons', 'pubpt-icons'];

async function open(page) {
  await openPanel(page);
  await page.waitForFunction(() => !!crc.maps.lastUsedView(), null, { timeout: 20000 });
  await waitForTheater(page, expect);
  await expect.poll(() => drawn(page, ['navpt-icons']), { timeout: 20000 }).toEqual(['MANAZ']);
}

test('the Points switch draws the published points, and a name the mission has too is drawn once', async ({ page }) => {
  await open(page);
  expect(await drawn(page, PUBLISHED)).toEqual([]);

  await page.locator('.airspace-menu-map-btn').click();
  const points = page.locator('.map-panel .airspace-menu-pop').getByRole('checkbox', { name: 'Points' });
  await expect(points).not.toBeChecked();
  await points.check();
  await expect.poll(() => drawn(page, ICONS)).toEqual(['MANAZ', 'QQAAA', 'QQBBB']);
  await expect.poll(() => drawn(page, ['pubpt-names', 'pubpt-names-boundary'])).toEqual(['QQAAA', 'QQBBB']);
  await page.locator('.airspace-menu-map-btn').click();
  await page.evaluate(() => crc.maps.lastUsedView().map.jumpTo({ zoom: 6.5 }));
  await expect.poll(() => drawn(page, ['pubpt-names', 'pubpt-names-boundary']), { message: 'further out only the boundary points have names' }).toEqual(['QQAAA']);

  await page.reload();
  await open(page);
  await expect.poll(() => drawn(page, ICONS)).toEqual(['MANAZ', 'QQAAA', 'QQBBB']);
});
