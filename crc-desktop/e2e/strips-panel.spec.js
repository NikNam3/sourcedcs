'use strict';

/* The STRIPS panel in a real browser (STATE-MODEL-PLAN-S3 Task 8): nothing is cut or scrolls sideways at any width, it
   opens from PANELS and comes back with the saved layout, and the request button works between two controllers. */

const { test, expect } = require('./helpers/test');
const { stripsController, setPanelWidth, makeFlight, enter, strip } = require('./helpers/flights');

test.describe.configure({ mode: 'serial', timeout: 90000 });
test.use({ resetScope: 'file' });

const _contexts = [];
test.afterEach(async () => { while (_contexts.length) await _contexts.pop().close().catch(() => {}); });
async function controller(browser, signedOn, name, opts) {
  const c = await stripsController(browser, test.info().project.use.baseURL, signedOn, name, opts);
  _contexts.push(c.context);
  return c;
}
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

/** Elements inside the panel that stick out of it, or whose own content is cut. */
const cut = (page) => page.evaluate(() => {
  const panel = document.getElementById('strips-panel');
  const box = panel.getBoundingClientRect();
  return [...panel.querySelectorAll('*')].filter(e => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && (r.right > box.right + 0.5 || r.left < box.left - 0.5 || (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline'));
  }).map(e => `${e.className || e.tagName}: ${e.textContent.slice(0, 40)}`);
});

test('nothing is cut or overflows at 320, 480 and 900 px', async ({ browser }) => {
  const { page, errors } = await controller(browser, ['CD', 'GC', 'LC', 'AP'], 'strips-all');
  const long = await makeFlight(page, 'CD', 'LONGCALLSIGN12', { type: 'F16C' });
  await enter(page, 'CD', long, 'CAF', 'clearance');
  await enter(page, 'CD', long, '240', 'vertical');
  await enter(page, 'CD', long, '310', 'vertical');
  await enter(page, 'CD', long, 'MINFUEL', 'emergency');
  for (let i = 1; i <= 6; i++) await makeFlight(page, i % 2 ? 'CD' : 'AP', `VIPER${i}1`, { airborne: i % 2 === 0, rules: i % 3 ? 'IFR' : 'VFR', type: 'F16' });
  await expect(page.locator('.strip')).toHaveCount(7);
  for (const width of [320, 480, 900]) {
    await setPanelWidth(page, width);
    await expect.poll(() => page.locator('#strips-panel').evaluate(e => Math.round(e.getBoundingClientRect().width))).toBeLessThanOrEqual(width + 2);
    expect(await cut(page), `${width} px`).toEqual([]);
    await shot(page, `width-${width}`);
  }
  expect(errors()).toEqual([]);
});

test('it opens from PANELS and a saved layout brings it back', async ({ browser }) => {
  const { page } = await controller(browser, ['CD'], 'strips-layout');
  await page.evaluate(() => crc.dock.toggleDockPanel('strips', false));
  await expect(page.locator('#strips-panel')).toBeHidden();
  await page.locator('#btn-radars').click();
  await page.locator('#panel-controls .panel-ctrl-label', { hasText: /^STRIPS/ }).click();
  await expect(page.locator('#strips-panel')).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('crc-desktop-dock-layout-v2') ?? '')).toContain('"strips"');
  await page.reload();
  await expect(page.locator('#strips-panel')).toBeVisible();
});

test('one controller\'s handoff is the other\'s blue button; a click takes it', async ({ browser }) => {
  const cd = await controller(browser, ['CD'], 'strips-cd');
  const gc = await controller(browser, ['GC'], 'strips-gc');
  const id = await makeFlight(cd.page, 'CD', 'COLT51');
  await enter(cd.page, 'CD', id, 'HO GC', 'control');
  const ask = strip(gc.page, 'COLT51', 'GC').locator('.strip-request');
  await expect(ask).toHaveText('CD ▸');
  await expect(strip(cd.page, 'COLT51', 'CD').locator('.strip-request')).toHaveCount(0);
  await ask.click();
  await expect(ask).toHaveCount(0);
  await expect(strip(gc.page, 'COLT51', 'GC').locator('.strip-bar')).toHaveClass(/is-mine/);
  await expect(strip(gc.page, 'COLT51', 'GC')).toHaveAttribute('data-selected', 'true');
  expect([...cd.errors(), ...gc.errors()]).toEqual([]);
});
