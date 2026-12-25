'use strict';

/* A dock panel in a window of its own (dock-popouts.js, windows.js): out and back, a map that still draws and drags there, popups in
 * the panel's window, and the windows back after a restart. Electron's part (where a window may stand, what it may open) is
 * tests/popout-window.test.js. */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');
const { installAppModules } = require('./helpers/modules');

test.setTimeout(60000);

const LAYOUT_KEY = 'crc-desktop-dock-layout-v2';
const errorsIn = (list) => list.filter(e => /TypeError|ReferenceError|is not a|undefined|dockview:/.test(e));
const groupOf = (page, tab) => page.locator('.dv-groupview', { has: page.locator('.dv-tab', { hasText: tab }) });
const ready = (page, n) => expect.poll(() => page.evaluate(() => crc.maps.readyViews().length), { timeout: 20000 }).toBe(n);
const placeOf = (page) => page.evaluate(() => { const { lng, lat } = crc.maps.readyViews()[0].map.getCenter(); return [lng, lat]; });

async function popOut(page, tab) {
  const [win] = await Promise.all([page.waitForEvent('popup'), groupOf(page, tab).locator('.dock-window-btn').click()]);
  await expect(win.locator('.dv-tab', { hasText: tab })).toBeVisible();
  return win;
}

test('a map pops out, draws and pans there, and comes back', async ({ page }) => {
  const { consoleErrors } = await openPanel(page, { signedOn: ['OPS'] });
  await ready(page, 1);
  const win = await popOut(page, /^MAP$/);
  await expect(page.locator('.map-panel')).toHaveCount(0);
  const canvas = win.locator('.maplibregl-canvas');
  await expect(canvas).toBeVisible();
  const size = await win.evaluate(() => [innerWidth, document.querySelector('.maplibregl-canvas').clientWidth]);
  expect(Math.abs(size[0] - size[1])).toBeLessThan(4);
  expect(await page.evaluate(() => crc.maps.readyViews()[0].map.painter.context.gl.isContextLost())).toBe(false);

  const before = await placeOf(page);
  const box = await canvas.boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await win.mouse.move(x, y);
  await win.mouse.down();
  await win.mouse.move(x + 60, y + 40, { steps: 5 });
  await win.mouse.up();
  await expect.poll(async () => (await placeOf(page))[0]).not.toBeCloseTo(before[0], 3);
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews()[0].map.isMoving())).toBe(false); // the pan's own run-out
  const after = await placeOf(page);
  await win.mouse.move(x - 80, y - 80, { steps: 4 });
  expect(await placeOf(page), 'the button was let go: moving on does not pan').toEqual(after);

  await win.setViewportSize({ width: 700, height: 500 });
  await expect.poll(() => win.evaluate(() => document.querySelector('.maplibregl-canvas').clientWidth)).toBe(700);

  await Promise.all([win.waitForEvent('close'), win.locator('.dock-window-btn').click()]);
  await expect(page.locator('.map-panel .maplibregl-canvas')).toBeVisible();
  await ready(page, 1);
  expect(errorsIn(consoleErrors)).toEqual([]);
});

test('the strips work in their own window: their popup opens there and Esc closes it', async ({ page }) => {
  const { consoleErrors } = await openPanel(page, { signedOn: ['LC'], map: null });
  await page.evaluate(() => crc.dock.toggleDockPanel('strips', true));
  const win = await popOut(page, /^STRIPS$/);
  expect(await win.evaluate(() => getComputedStyle(document.querySelector('#strips-panel')).display)).not.toBe('none');
  await win.locator('.strips-add').click();
  await expect(win.locator('.strips-popup')).toBeVisible();
  await expect(page.locator('.strips-popup')).toHaveCount(0);
  await win.keyboard.press('Escape');
  await expect(win.locator('.strips-popup')).toHaveCount(0);
  await win.close({ runBeforeUnload: true });
  await expect(page.locator('#strips-panel')).toBeVisible();
  expect(errorsIn(consoleErrors)).toEqual([]);
});

test('its tab\'s close button closes the panel and the window', async ({ page }) => {
  await openPanel(page, { signedOn: ['OPS'], map: null });
  await page.evaluate(() => crc.dock.toggleDockPanel('settings', true));
  const win = await popOut(page, /^SETTINGS$/);
  await Promise.all([win.waitForEvent('close'), win.locator('.dv-default-tab-action').click()]);
  expect(await page.evaluate(() => crc.dock.isDockPanelOpen('settings'))).toBe(false);
});

test('the windows come back after a restart', async ({ page }) => {
  await openPanel(page, { signedOn: ['OPS'], map: null });
  await page.evaluate(() => crc.dock.toggleDockPanel('settings', true));
  await popOut(page, /^SETTINGS$/);
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) ?? '', LAYOUT_KEY), { timeout: 8000 }).toContain('popoutGroups');
  const [win] = await Promise.all([page.waitForEvent('popup'), page.reload()]);
  await installAppModules(page);
  await expect(win.locator('.dv-tab', { hasText: /^SETTINGS$/ })).toBeVisible();
  await expect(win.locator('#settings-panel')).toBeVisible();
});

test('a saved window that cannot open leaves its panel in the main window', async ({ page }) => {
  await openPanel(page, { signedOn: ['OPS'], map: null });
  await page.evaluate(() => crc.dock.toggleDockPanel('settings', true));
  await popOut(page, /^SETTINGS$/);
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) ?? '', LAYOUT_KEY), { timeout: 8000 }).toContain('popoutGroups');
  await page.addInitScript(() => { window.open = () => null; });
  await page.reload();
  await expect(page.locator('#dock-root #settings-panel')).toBeVisible();
});

/** The tab dragged by hand onto the right part of the group's panel. */
async function dragTabToTheRight(win, tab) {
  const from = await win.locator('.dv-tab', { hasText: tab }).boundingBox();
  const { width, height } = await win.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await win.mouse.move(from.x + 15, from.y + from.height / 2);
  await win.mouse.down();
  await win.mouse.move(from.x + 40, from.y + 60, { steps: 5 });
  await win.mouse.move(width - 20, height / 2, { steps: 10 });
  await win.mouse.up();
}
const groupsOf = (win) => win.evaluate(() => [...document.querySelectorAll('.dv-groupview')].filter(g => g.offsetWidth)
  .map(g => ({ tabs: [...g.querySelectorAll('.dv-tab')].map(t => t.textContent.trim()), x: Math.round(g.getBoundingClientRect().x), width: g.offsetWidth })).sort((a, b) => a.x - b.x));

/** SETTINGS and ALTITUDE stacked in one window of 900 by 600. */
async function twoInAWindow(page) {
  await page.evaluate(() => ['settings', 'altitude'].forEach(id => crc.dock.toggleDockPanel(id, true)));
  const win = await popOut(page, /^SETTINGS$/);
  await win.setViewportSize({ width: 900, height: 600 });
  await page.evaluate(() => { const api = crc.dock.dock.api; api.getPanel('altitude').api.moveTo({ group: api.getPanel('settings').group }); });
  await expect(win.locator('.dv-tab')).toHaveCount(2);
  return win;
}

test('a window splits by a dragged tab, comes back split, and gives back one group or all', async ({ page }) => {
  const { consoleErrors } = await openPanel(page, { signedOn: ['OPS'], map: null });
  const first = await twoInAWindow(page);
  await dragTabToTheRight(first, /^ALTITUDE$/);
  await expect.poll(async () => (await groupsOf(first)).map(g => g.tabs)).toEqual([['SETTINGS'], ['ALTITUDE']]);
  await page.evaluate(() => crc.dock.dock.api.getPanel('settings').group.api.setSize({ width: 600 }));
  await expect.poll(async () => (await groupsOf(first))[0].width).toBe(600);
  await expect.poll(() => page.evaluate((k) => {
    const [win] = JSON.parse(localStorage.getItem(k) ?? '{}').popoutGroups ?? [];
    return win?.grid?.root.data.map(l => Math.round(l.size));
  }, LAYOUT_KEY), { timeout: 8000 }).toEqual([600, 300]);

  const [win] = await Promise.all([page.waitForEvent('popup'), page.reload()]);
  await installAppModules(page);
  await expect.poll(async () => (await groupsOf(win)).map(g => g.tabs)).toEqual([['SETTINGS'], ['ALTITUDE']]);
  const [left, right] = await groupsOf(win);
  expect(left.width / (left.width + right.width)).toBeCloseTo(2 / 3, 1);
  await expect(win.locator('#altitude-panel')).toBeVisible();

  await groupOf(win, /^ALTITUDE$/).locator('.dock-window-btn').click();
  await expect(page.locator('#dock-root #altitude-panel')).toBeVisible();
  await expect.poll(async () => (await groupsOf(win)).map(g => g.tabs)).toEqual([['SETTINGS']]);

  await page.evaluate(() => { const api = crc.dock.dock.api; api.getPanel('altitude').api.moveTo({ group: api.getPanel('settings').group, position: 'bottom' }); });
  await expect(win.locator('#altitude-panel')).toBeVisible();
  await win.close({ runBeforeUnload: true });
  for (const id of ['settings', 'altitude']) await expect(page.locator(`#dock-root #${id}-panel`)).toBeVisible();
  expect(errorsIn(consoleErrors)).toEqual([]);
});

test('a map stands beside another panel in one window, and draws', async ({ page }) => {
  const { consoleErrors } = await openPanel(page, { signedOn: ['OPS'] });
  await ready(page, 1);
  await page.evaluate(() => crc.dock.toggleDockPanel('settings', true));
  const win = await popOut(page, /^SETTINGS$/);
  await win.setViewportSize({ width: 1000, height: 600 });
  await page.evaluate(() => { const api = crc.dock.dock.api; api.getPanel(crc.dock.openMaps()[0].id).api.moveTo({ group: api.getPanel('settings').group, position: 'right' }); });
  await expect(win.locator('.maplibregl-canvas')).toBeVisible();
  await expect.poll(async () => { const [, map] = await groupsOf(win); return Math.abs(map.width - await win.evaluate(() => document.querySelector('.maplibregl-canvas').clientWidth)); }).toBeLessThan(4);
  expect(await page.evaluate(() => crc.maps.readyViews()[0].map.painter.context.gl.isContextLost())).toBe(false);
  expect(errorsIn(consoleErrors)).toEqual([]);
});

test('full screen: a button for each window, kept over a restart', async ({ page }) => {
  await page.addInitScript(() => { // Electron's half (window-full-screen.js)
    if (window.opener) return;
    window.asked = [];
    let hear;
    window.crcWindow = { onFullScreen: (cb) => { hear = cb; }, setFullScreen: (name, on) => { window.asked.push([name, on]); setTimeout(() => hear(name, on)); } };
  });
  await openPanel(page, { signedOn: ['OPS'], map: null });
  const first = await twoInAWindow(page);
  await page.evaluate(() => { const api = crc.dock.dock.api; api.getPanel('altitude').api.moveTo({ group: api.getPanel('settings').group, position: 'right' }); });
  await expect(first.locator('.dock-full-btn:visible')).toHaveCount(1);
  await expect(groupOf(first, /^ALTITUDE$/).locator('.dock-full-btn')).toBeVisible();
  await expect(page.locator('.dock-full-btn:visible')).toHaveCount(0);
  await first.locator('.dock-full-btn:visible').click();
  await expect(first.locator('.dock-full-btn:visible')).toHaveAttribute('title', /^Leave/);
  await page.locator('#btn-full-screen').click();
  await expect(page.locator('#btn-full-screen')).toHaveAttribute('title', /^Leave/);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('crc-desktop-panel-window') ?? ''), { timeout: 8000 }).toContain('"full":true');
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) ?? '', LAYOUT_KEY), { timeout: 8000 }).toContain('popoutGroups');

  const [win] = await Promise.all([page.waitForEvent('popup'), page.reload()]);
  await installAppModules(page);
  await expect(win.locator('.dock-full-btn:visible')).toHaveAttribute('title', /^Leave/);
  expect(await page.evaluate(() => window.asked)).toEqual([['', true], [await win.evaluate(() => window.name), true]]);
});

test('without Electron there is no full screen button', async ({ page }) => {
  await openPanel(page, { signedOn: ['OPS'], map: null });
  await expect(page.locator('#btn-full-screen')).toBeHidden();
});
