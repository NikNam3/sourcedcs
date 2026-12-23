'use strict';

/* Several maps (docs/superpowers/specs/2026-12-23-map-panels-design.md): a map is a normal panel. Opened and closed by hand, each with
 * its own place, all with the one picture. The layouts are saved in localStorage, so a reload is a restart. */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');
const { installAppModules } = require('./helpers/modules');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');

const dcs = useFakeDcs(test, { units: true });

test.setTimeout(60000);

const LAYOUT_KEY = 'crc-desktop-dock-layout-v2';
const add = (page) => page.evaluate(() => crc.dock.addMap({ type: 'TACTICAL' }));
const ready = (page, n) => expect.poll(() => page.evaluate(() => crc.maps.readyViews().length), { timeout: 20000 }).toBe(n);
const close = (page, id) => page.evaluate((i) => { const { api } = crc.dock.dock; api.removePanel(api.getPanel(i)); }, id);
const tabs = (page) => page.locator('.dv-tab', { hasText: /^(GROUND|APPROACH)/ }).allTextContents();
const placeOf = (page, i) => page.evaluate((n) => { const { map } = crc.maps.readyViews()[n]; return [map.getCenter().lng, map.getCenter().lat, map.getZoom()].map(v => Math.round(v * 100) / 100); }, i);

test('a second map shows the same picture at its own place, and both come back after a restart', async ({ page }) => {
  const { consoleErrors } = await openPanel(page, { signedOn: ['LC'], map: null });
  await waitForTheater(page, expect);
  await ready(page, 1);
  await page.evaluate(() => crc.dock.addMap({ type: 'APPROACH' }));
  await ready(page, 2);
  expect(await tabs(page)).toEqual(['GROUND LTAG', 'APPROACH INCIRLIK']);
  const drawn = () => page.evaluate(() => crc.maps.readyViews().map(({ map }) => map.getSource('airports')._data.features.length));
  await expect.poll(async () => { const [a, b] = await drawn(); return a > 0 && a === b; }, 'the airports are on both').toBe(true);

  await page.evaluate(() => { const [a, b] = crc.maps.readyViews(); a.map.jumpTo({ center: [33, 39], zoom: 6 }); b.map.jumpTo({ center: [35.43, 37], zoom: 13 }); });
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) ?? '', LAYOUT_KEY), { timeout: 8000 }).toContain('"zoom":13');
  const before = [await placeOf(page, 0), await placeOf(page, 1)];
  expect(before[0]).not.toEqual(before[1]);
  await page.reload();
  await installAppModules(page);
  await ready(page, 2);
  expect([await placeOf(page, 0), await placeOf(page, 1)].sort()).toEqual(before.sort());
  expect(consoleErrors.filter(e => /TypeError|ReferenceError|is not a|undefined/.test(e))).toEqual([]);
});

test('a layout saved by 2.9.0 comes back: its Approach map keeps its place and learns whose it is', async ({ page }) => {
  await openPanel(page, { signedOn: ['LC'], map: null });
  await waitForTheater(page, expect);
  await ready(page, 1);
  await page.evaluate(() => crc.dock.addMap({ type: 'APPROACH' }));
  await ready(page, 2);
  await page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'APPROACH').map.jumpTo({ center: [35.5, 37.1], zoom: 11 }));
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) ?? '', LAYOUT_KEY), { timeout: 8000 }).toContain('"zoom":11');
  await page.addInitScript((key) => { // as 2.9.0 wrote it
    const layout = JSON.parse(localStorage.getItem(key));
    for (const panel of Object.values(layout.panels)) if (panel.params?.facility) { delete panel.params.facility; panel.title = 'APPROACH'; }
    localStorage.setItem(key, JSON.stringify(layout));
  }, LAYOUT_KEY);
  await page.reload();
  await installAppModules(page);
  await ready(page, 2);
  await expect.poll(async () => (await tabs(page)).sort()).toEqual(['APPROACH INCIRLIK', 'GROUND LTAG']);
  const at = () => page.evaluate(() => { const v = crc.maps.readyViews().find(o => o.type === 'APPROACH'); return [v.facility, Math.round(v.map.getZoom() * 100) / 100]; });
  await expect.poll(at).toEqual(['INCIRLIK', 11]);
});

test('every map can be closed: the picture goes on without one, signing on works, and opening one brings it back whole', async ({ page }) => {
  const { consoleErrors } = await openPanel(page, { signedOn: ['AP'] });
  await waitForTheater(page, expect);
  await ready(page, 1);
  await page.locator('.dv-tab', { hasText: /^MAP$/ }).locator('.dv-default-tab-action').click();
  await ready(page, 0);
  await expect(page.locator('.map-panel')).toHaveCount(0);
  dcs().setUnit({ id: 9001, type: 'F-16C_50', lat: 37.1, lon: 35.5, altM: 3000 });
  await page.evaluate(() => { crc.changeBus.markEfspChanged('map', 'alerts', 'airspace', 'mission'); crc.geojson.applyScale(); });
  await page.waitForFunction(() => crc.picture.tracks.size > 0, null, { timeout: 15000 }); // the picture arrives and is drawn on no map
  await page.locator('#btn-positions').click();
  await expect(page.locator('#sign-on')).toBeVisible();
  await page.keyboard.press('Escape');
  await add(page);
  await ready(page, 1);
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews()[0].map.getSource('airports')._data.features.length)).toBeGreaterThan(0);
  expect(consoleErrors.filter(e => /Error/.test(e) && !/Failed to load resource|AJAXError|ERR_/.test(e))).toEqual([]);
});

test('a map closed in the middle of a drag leaves the other working', async ({ page }) => {
  await openPanel(page, { signedOn: ['OPS'] });
  await ready(page, 1);
  await add(page);
  await ready(page, 2);
  const box = await page.locator('.map-container').nth(1).boundingBox();
  await page.mouse.move(box.x + 200, box.y + 300);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(box.x + 260, box.y + 340);
  expect(await page.evaluate(() => crc.maps.readyViews().filter(v => v.measure).length)).toBe(1);
  await page.evaluate(() => { const { api } = crc.dock.dock; api.removePanel(api.getPanel(crc.maps.readyViews().find(v => v.measure).id)); });
  await page.mouse.up({ button: 'right' });
  await ready(page, 1);
  await page.locator('.map-container').click({ position: { x: 200, y: 300 } });
  expect(await page.evaluate(() => crc.maps.readyViews()[0].measure)).toBeNull();
});

test('at most eight maps, and opening and closing one thirty times leaves nothing behind', async ({ page }) => {
  test.setTimeout(180000); // 38 maps are made
  await openPanel(page, { signedOn: ['OPS'] });
  await ready(page, 1);
  const warned = [];
  page.on('console', (m) => { if (/too many active webgl/i.test(m.text())) warned.push(m.text()); });
  for (let i = 0; i < 30; i++) {
    await add(page);
    await expect(page.locator('.map-panel')).toHaveCount(2);
    await close(page, 'map-2');
  }
  await ready(page, 1);
  expect(warned, 'a closed map gives its graphics context back').toEqual([]);
  expect(await page.locator('.map-panel').count()).toBe(1);
  for (let n = 2; n <= 8; n++) { await add(page); await expect(page.locator('.map-panel')).toHaveCount(n); }
  await page.locator('#btn-radars').click();
  await expect(page.locator('[data-panel="GROUND LTAG"] input')).toBeDisabled();
});

test('Ctrl+Tab goes through maps stacked in one place and leaves the keyboard where it was', async ({ page }) => {
  await openPanel(page, { signedOn: ['LC'], map: null });
  await waitForTheater(page, expect);
  await ready(page, 1);
  await page.evaluate(() => {
    crc.dock.addMap({ type: 'APPROACH' });
    const { api } = crc.dock.dock, [first, second] = api.panels.filter(p => /^map(-\d+)?$/.test(p.id));
    second.api.moveTo({ group: first.group, position: 'center' });
  });
  await ready(page, 2);
  const inFront = () => page.evaluate(() => crc.dock.dock.api.panels.find(p => p.id === 'map').group.activePanel.title);
  await expect.poll(inFront).toBe('APPROACH INCIRLIK');
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 'typing'; i.style.cssText = 'position:fixed;top:0;left:0;z-index:9999'; document.body.append(i); i.focus(); });
  for (const [key, title] of [['Control+Tab', 'GROUND LTAG'], ['Control+Tab', 'APPROACH INCIRLIK'], ['Control+Shift+Tab', 'GROUND LTAG']]) {
    await page.keyboard.press(key);
    await expect.poll(inFront).toBe(title);
    await expect(page.locator('#typing')).toBeFocused();
  }
});
