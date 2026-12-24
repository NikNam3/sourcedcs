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

  await page.locator('label:has(#set-black-white)').click();
  await expect(page.locator('body')).toHaveClass(/black-white/);
  const strips = await colours(page, '#strips-panel');
  expect(channels(strips.backgroundColor)).toEqual([0, 0, 0]);
  expect(channels(strips.color)).toEqual([255, 255, 255]);
  expect(channels((await colours(page, '#topbar')).backgroundColor)).toEqual([0, 0, 0]);
  await shot('black');

  await page.locator('label:has(#set-light-mode)').click();
  expect(channels((await colours(page, '#strips-panel')).backgroundColor)).toEqual([255, 255, 255]);
  await page.locator('label:has(#set-black-white)').click();
  await shot('light');
});

test('a map\'s buttons stand side by side, whatever they say', async ({ page }) => {
  await openPanel(page, { signedOn: ['AP'] });
  const buttons = page.locator('.map-panel .map-buttons button');
  await expect(buttons).toHaveCount(2);
  const [a, b] = [await buttons.nth(0).boundingBox(), await buttons.nth(1).boundingBox()];
  expect(b.x + b.width).toBeLessThanOrEqual(a.x);
});
