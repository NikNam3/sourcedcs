'use strict';

/* The RADIO panel's layout (radio-panel.css): one line a radio in a wide panel; in a narrow one the volume, pan, mute and link go on a second
   line. At no width is a control cut off or out of the panel. */

const { test, expect } = require('./helpers/test');
const { installAppModules } = require('./helpers/modules');
const { stripsController } = require('./helpers/flights');

test('nothing is cut off as the panel gets narrow', async ({ browser, baseURL }) => {
  const { page, errors } = await stripsController(browser, baseURL, ['GC', 'LC'], 'radio-narrow');
  await page.evaluate(() => crc.dock.toggleDockPanel('radio2', true));
  const panel = page.locator('#radio-panel');
  await panel.locator('.radio-fold-toggle').first().click();
  await panel.locator('.radio-small-btn', { hasText: '+ GROUP' }).click();
  await panel.locator('.radio-small-btn', { hasText: '+ RADIO' }).click();
  for (const width of [760, 680, 640, 500, 400, 340, 300]) {
    const { wrong, lines } = await page.evaluate((w) => {
      const root = document.getElementById('radio-panel');
      root.style.width = `${w}px`;
      const right = root.getBoundingClientRect().left + root.clientWidth, out = [];
      for (const n of root.querySelectorAll('*')) {
        const box = n.getBoundingClientRect();
        if (box.width && box.right > right + 0.5) out.push(`${n.className} "${n.textContent}"`);
      }
      const name = root.querySelector('.radio-fold-label');
      if (name.scrollWidth > name.clientWidth + 1) out.push(`cut: ${name.textContent}`);
      const row = root.querySelector('.radio-row:not(.radio-fold)');
      const top = (c) => row.querySelector(c).getBoundingClientRect().top;
      return { wrong: out, lines: top('.radio-link') > top('.radio-freq') + 10 ? 2 : 1 };
    }, width);
    expect(wrong, `${width} px`).toEqual([]);
    expect(lines, `${width} px`).toBe(width > 670 ? 1 : 2);
    if ([760, 340].includes(width)) await panel.screenshot({ path: test.info().outputPath(`radio-${width}.png`) });
  }
  expect(errors()).toEqual([]);
});

test('the radio runs with its panel closed since the start', async ({ browser, baseURL }) => {
  const { page, errors } = await stripsController(browser, baseURL, ['GC', 'LC'], 'radio-closed');
  await page.evaluate(() => crc.dock.toggleDockPanel('radio2', false));
  await page.waitForFunction((key) => { const saved = localStorage.getItem(key); return saved && !saved.includes('radio2'); }, 'crc-desktop-dock-layout-v2');
  await page.reload();
  await installAppModules(page);
  await expect(page.locator('#radio-panel')).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('#radio-panel .radio-row').length)).toBeGreaterThan(0);
  await page.evaluate(() => crc.dock.toggleDockPanel('radio2', true));
  await expect(page.locator('#radio-panel .radio-ptt, #radio-panel button').first()).toBeVisible();
  expect(errors()).toEqual([]);
});

test('the tower alone hears ground too, until somebody works ground', async ({ browser, baseURL }) => {
  const { page, errors } = await stripsController(browser, baseURL, ['LC'], 'radio-covering');
  await page.evaluate(() => crc.dock.toggleDockPanel('radio2', true));
  await page.locator('#radio-panel .radio-fold-toggle').first().click();
  const ground = page.locator('#radio-panel .radio-row[data-radio-id="POSITION:GC:UHF"]');
  await expect(ground).toBeVisible();
  const other = await stripsController(browser, baseURL, ['GC'], 'radio-ground');
  await expect(ground).toHaveCount(0);
  expect([...errors(), ...other.errors()]).toEqual([]);
});
