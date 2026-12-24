'use strict';

/* The themes (css/theme.css): one ground and one text colour, everywhere the panels, their tabs and the top bar are. */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');

const colours = (page, selector) => page.locator(selector).first().evaluate((el) => {
  const { backgroundColor, color } = getComputedStyle(el);
  return { backgroundColor, color };
});
/** A mixed colour is computed as `color(srgb r g b)`, a plain one as `rgb(r, g, b)`. */
const channels = (c) => { const n = c.match(/[\d.]+/g).map(Number).slice(0, 3); return c.startsWith('color') ? n.map(x => Math.round(x * 255)) : n; };

test('grey, black and white, light: the ground and the text follow, and the panels stay readable', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 950 });
  await openPanel(page, { signedOn: ['AP', 'PAR'] });
  await page.evaluate(() => { for (const id of ['airport', 'frequencies', 'par', 'settings', 'airspace']) crc.dock.toggleDockPanel(id, true); });
  const shot = async (name) => {
    for (const tab of ['FREQ', 'AIRPORT', 'PAR']) {
      const el = page.locator('.dv-tab', { hasText: tab }).first();
      if (await el.count()) { await el.click(); await page.screenshot({ path: test.info().outputPath(`${name}-${tab}.png`) }); }
    }
  };
  await shot('grey');
  const theme = async (name) => { await page.locator('.dv-tab', { hasText: 'SETTINGS' }).first().click(); await page.locator('.stab[data-pane="theme"]').click(); await page.locator(`.theme-tile[data-theme="${name}"]`).click(); };

  await theme('BLACK');
  await page.locator('#settings-panel').screenshot({ path: test.info().outputPath('tiles.png') });
  await expect(page.locator('body')).toHaveClass(/black-white/);
  const strips = await colours(page, '#strips-panel');
  expect(channels(strips.backgroundColor)).toEqual([0, 0, 0]);
  expect(channels(strips.color)).toEqual([255, 255, 255]);
  expect(channels((await colours(page, '#topbar')).backgroundColor)).toEqual([0, 0, 0]);
  await shot('black');

  await theme('WHITE');
  expect(channels((await colours(page, '#strips-panel')).backgroundColor)).toEqual([255, 255, 255]);
  await theme('LIGHT');
  await shot('light');
});
