'use strict';

/* U-SCOPE-SMALL (live test 2026-10-20): Settings → Declutter's "DCS drawings" and "Airport surface" switches.
 * Run on E2E_LANE=3.
 *
 * The rig has no DCS mission: the drawings arrive as the `init` frame through the page's
 * own WebSocket handler. The basemap has no tiles here (the harness blocks both sources), but its style layers exist,
 * so the airport surface switch is checked on their visibility.
 *
 * U-SURFACE (H162): the surface shows only while a Position the controller's Facility lists in `airportSurfacePositions`
 * (Incirlik: GC, LC) is held, and also on the black ATC scope, there in the video map's dim grey. */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');

const pts = (a) => a.map(([lat, lon]) => ({ lat, lon }));
const MISSION = () => ({
  type: 'init', version: 1, missionId: 'm-scope-small', bullseye: {}, airports: [], theatre: 'Syria', waypoints: [],
  drawings: [
    { primitiveType: 'Polygon', polygonMode: 'free', closed: true, name: 'ADANA SOUTH MOA', layerName: 'Common', points: pts([[36.2, 35.2], [36.2, 35.8], [36.7, 35.8], [36.7, 35.2]]) },
    { primitiveType: 'Polyline', polygonMode: '', closed: false, name: 'INGRESS PINK', layerName: 'Blue', points: pts([[36, 35], [37, 36]]) },
    { primitiveType: 'Polygon', polygonMode: 'free', closed: true, name: 'FAR BOX', layerName: 'Author', points: pts([[33.0, 30.0], [33.0, 30.5], [33.5, 30.5], [33.5, 30.0]]) },
  ],
});

const SURFACE = ['Airport pavement', 'Taxiway', 'Runway designators', 'Taxiway labels', 'Apron labels', 'Airport gate'];
const drawingData = (page) => page.evaluate(() => {
  const d = crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getSource('drawings')._data;
  return typeof d === 'string' ? 0 : d.features.length;
});

async function boot(page, signedOn = ['AP']) {
  await openPanel(page, { signedOn, facilityId: 'INCIRLIK' });
  await page.waitForFunction(() => crc.maps.readyViews().some(v => v.type === 'TACTICAL'), null, { timeout: 20000 });
  await page.evaluate((m) => crc.app._ws.onmessage({ data: JSON.stringify(m) }), MISSION());
}
async function declutter(page) {
  await page.evaluate(() => crc.dock.toggleDockPanel('settings', true));
  const panel = page.locator('#settings-panel');
  await panel.locator('.stab[data-pane="radar"]').click();
  await expect(panel.locator('#stab-radar')).toBeVisible();
  return panel;
}

test('DCS drawings: on by default; the switch hides and shows the drawing layers\' data', async ({ page }) => {
  await boot(page);
  await expect.poll(() => drawingData(page)).toBe(3);
  const panel = await declutter(page);
  const sw = panel.locator('#set-drawings');
  await expect(sw).toBeChecked();
  await expect(panel.locator('#stab-radar #set-text-marks')).toHaveCount(1); // moved next to it
  await sw.evaluate(el => el.click());
  await expect.poll(() => drawingData(page)).toBe(0);
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('crc-desktop-settings')))).drawingsEnabled).toBe(false);
  await sw.evaluate(el => el.click());
  await expect.poll(() => drawingData(page)).toBe(3);
});

test('Airport surface: on by default; the switch sets the surface layers\' visibility, the runways stay', async ({ page }) => {
  await boot(page, ['GC']);
  const vis = () => page.evaluate((ids) => ids.map(id => crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getLayoutProperty(id, 'visibility') || 'visible'), SURFACE);
  await expect.poll(vis).toEqual(SURFACE.map(() => 'visible'));
  const panel = await declutter(page);
  const sw = panel.locator('#set-airport-surface');
  await expect(sw).toBeChecked();
  await sw.evaluate(el => el.click());
  await expect.poll(vis).toEqual(SURFACE.map(() => 'none'));
  expect(await page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getLayoutProperty('Aeroway', 'visibility') || 'visible')).toBe('visible');
  await sw.evaluate(el => el.click());
  await expect.poll(vis).toEqual(SURFACE.map(() => 'visible'));
});

// The black scope needs an ATC-only session (atc-scope.js atcBlackScope): one ATC radar in the coverage, no datalink.
const APP_RADAR = { id: 'app:Incirlik', type: 'approach', presentation: 'ATC', label: 'LTAG APP', airport: 'Incirlik', lat: 37.002, lon: 35.426, elevM: 60, rangeM: 80 * 1852, sweepMs: 3000, caps: { ssr: true } };
const atcOnly = (page) => page.evaluate((r) => crc.app.applyCoverage({ radars: [r], signedOnPositions: [], datalink: false }), APP_RADAR);
// The server answers efsp-set-positions with the ack and THEN the session's own `coverage` frame, as two messages: wait
// for both, or the real coverage (no radars: the rig has no DCS) lands after atcOnly's and takes the black scope away.
const signOn = async (page, facilityId, list) => {
  await page.evaluate(([f, l]) => crc.ws.sendEfspSetPositions(f, l), [facilityId, list]);
  await page.waitForFunction(([f, l]) => JSON.stringify(crc.ws.getAckedPositions(f)) === JSON.stringify(l), [facilityId, list]);
  await page.waitForFunction(([f, l]) => {
    const held = crc.picture.coverageSignedOnPositions.filter(p => p.facilityId === f).map(p => p.positionId).sort();
    return JSON.stringify(held) === JSON.stringify([...l].sort());
  }, [facilityId, list]);
};
/** Other Positions, and the tactical map again: the change took it away, as nobody here works on one (docs/adr/0201). Their highest map stays beside it (0210). */
async function hold(page, facility, positions) {
  await signOn(page, facility, positions);
  await expect.poll(() => page.evaluate(() => {
    if (!crc.dock.openMaps().some(m => m.title.startsWith('MAP'))) crc.dock.addMap({ type: 'TACTICAL' });
    return crc.maps.readyViews().map(v => v.type);
  }), { timeout: 20000 }).toContain('TACTICAL');
}
const paintOf = (page, id, prop) => page.evaluate(([i, p]) => crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getPaintProperty(i, p), [id, prop]);

test('Airport surface follows GC/LC held, also on the black scope in grey; only AP and a Center sector held hide it (H162)', async ({ page }) => {
  await boot(page, ['GC', 'AP']);
  await hold(page, 'ANKARA', ['S15L']);
  const vis = () => page.evaluate((ids) => ids.map(id => crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getLayoutProperty(id, 'visibility') || 'visible'), SURFACE);
  const black = () => page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getPaintProperty('Background', 'background-color') === '#000000');
  await page.evaluate(() => { crc.settings.settings.atcMapBackground = false; });
  await atcOnly(page);
  await expect.poll(black).toBe(true);
  await expect.poll(vis).toEqual(SURFACE.map(() => 'visible'));
  // the video map's dim grey, nothing brighter than the runways
  expect(await paintOf(page, 'Aeroway', 'line-color')).toBe('#8C8C8C');
  expect(await paintOf(page, 'Taxiway', 'line-color')).toBe('#5A5A5A');
  expect(await paintOf(page, 'Taxiway labels', 'text-color')).toBe('#8C8C8C');

  // GC signed off: only AP and a Center sector held, the surface goes
  await hold(page, 'INCIRLIK', ['AP']);
  await atcOnly(page);
  await expect.poll(vis).toEqual(SURFACE.map(() => 'none'));
  expect(await page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getLayoutProperty('Aeroway', 'visibility') || 'visible')).toBe('visible');

  // LC held: back, still black
  await hold(page, 'INCIRLIK', ['LC', 'AP']);
  await atcOnly(page);
  await expect.poll(vis).toEqual(SURFACE.map(() => 'visible'));
  await expect.poll(black).toBe(true); // the background follows on atc-scope.js's next 500 ms beat, not at once

  // the map background back: the theme's paint returns, on the same black ground
  await page.evaluate(() => { crc.settings.settings.atcMapBackground = true; });
  await expect.poll(() => paintOf(page, 'Taxiway', 'line-color')).not.toBe('#5A5A5A');
  await expect.poll(vis).toEqual(SURFACE.map(() => 'visible'));

  // signed off everything: hidden
  await hold(page, 'INCIRLIK', []);
  await hold(page, 'ANKARA', []);
  await expect.poll(vis).toEqual(SURFACE.map(() => 'none'));
});
