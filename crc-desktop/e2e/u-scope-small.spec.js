'use strict';

/* U-SCOPE-SMALL (live test 2026-10-20): the tactical map's mission drawings and airport surface.
 * Run on E2E_LANE=3.
 *
 * The rig has no DCS mission: the drawings arrive as the `init` frame through the page's
 * own WebSocket handler. The basemap has no tiles here (the harness blocks both sources), but its style layers exist,
 * so the airport surface is checked on their visibility.
 *
 * U-SURFACE (H162): the surface shows only while a Position the controller's Facility lists in `airportSurfacePositions`
 * (Incirlik: GC, LC) is held. */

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

test('mission drawings: on by default; the switch hides and shows them', async ({ page }) => {
  await boot(page);
  await expect.poll(() => drawingData(page)).toBe(3);
  await page.evaluate(() => crc.dock.toggleDockPanel('settings', true));
  const sw = page.locator('#settings-panel [data-set="TACTICAL drawings"]');
  await expect(sw).toHaveText('ON');
  const vis = () => page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getLayoutProperty('drawing-lines', 'visibility'));
  await expect.poll(vis).toBe('visible');
  await sw.click();
  await expect.poll(vis).toBe('none');
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('crc-desktop-settings')))).mapTACTICALdrawings).toBe(false);
  await sw.click();
  await expect.poll(vis).toBe('visible');
});

// The server answers efsp-set-positions with the ack and THEN the session's own `coverage` frame, as two messages: wait for both.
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

test('the airport surface follows GC/LC held; only AP and a Center sector held hide it, the runways stay (H162)', async ({ page }) => {
  await boot(page, ['GC', 'AP']);
  await hold(page, 'ANKARA', ['LTAA15L']);
  const vis = () => page.evaluate((ids) => ids.map(id => crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getLayoutProperty(id, 'visibility') || 'visible'), SURFACE);
  await expect.poll(vis).toEqual(SURFACE.map(() => 'visible'));
  await hold(page, 'INCIRLIK', ['AP']);
  await expect.poll(vis).toEqual(SURFACE.map(() => 'none'));
  expect(await page.evaluate(() => crc.maps.readyViews().find(v => v.type === 'TACTICAL').map.getLayoutProperty('Aeroway', 'visibility') || 'visible')).toBe('visible');
  await hold(page, 'INCIRLIK', ['LC', 'AP']);
  await expect.poll(vis).toEqual(SURFACE.map(() => 'visible'));
  await hold(page, 'INCIRLIK', []);
  await hold(page, 'ANKARA', []);
  await expect.poll(vis).toEqual(SURFACE.map(() => 'none'));
});
