'use strict';

/* The Center and Approach maps (docs/adr/0200): opened beside the tactical one, with traffic, a hot area and one hot soon. */

const { test, expect } = require('./helpers/test');
const { makeFlight, strip, stripsController } = require('./helpers/flights');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { bookAirspace, clearBookings } = require('./helpers/sot');

const dcs = useFakeDcs(test, { units: true });
test.setTimeout(100000);

const LAYOUT_KEY = 'crc-desktop-dock-layout-v2';
const add = (page, type) => page.evaluate((t) => crc.dock.addMap({ type: t }), type);
const seen = (page, type) => page.evaluate((k) => {
  const view = crc.maps.readyViews().find(v => v.type === k);
  const of = (source) => view.map.getSource(source)._data.features;
  const segments = (p) => Array.from({ length: 24 }, (_, i) => p[`s${i}`]).join('');
  return { labels: of('labels').map(f => segments(f.properties)), units: of('units').map(f => f.properties), vectors: of('ppl').length,
    fills: of('radar-fills').map(f => f.properties.id), dashed: of('radar-lines').filter(f => f.properties.dashed).map(f => f.properties.id), own: of('radar-own').length };
}, type);

let flying = null;
test.beforeEach(clearBookings); // another spec's booking of the same area would refuse these
test.afterEach(async () => { clearInterval(flying); await clearBookings(); });

test('a Center map beside the tactical one', async ({ browser, baseURL }) => {
  let lon = 35.6;
  const move = () => { lon += 0.0017; dcs().setUnit({ id: 7, name: 'VIPER11', lat: 37.45, lon, altM: 6000, heading: 90, speed: 150 }); dcs().setUnit({ id: 8, name: 'OTHER', lat: 37.0, lon: lon - 0.5, altM: 3000, heading: 90, speed: 150 }); };
  move(); flying = setInterval(move, 1000);
  await bookAirspace('MOAE', { fromS: -60, toS: 3600 });
  await bookAirspace('MOAN', { fromS: 1500, toS: 3600 });
  const { page } = await stripsController(browser, baseURL, ['S15L'], 'center-map', { facilityId: 'ANKARA' });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await waitForTheater(page, expect);
  await add(page, 'CENTER');
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews().length), { timeout: 20000 }).toBe(2);
  await page.evaluate(() => crc.maps.readyViews()[1].map.jumpTo({ center: [35.9, 37.3], zoom: 7.6 }));
  await expect.poll(async () => (await seen(page, 'CENTER')).units.length, { timeout: 20000 }).toBe(2);

  const id = await makeFlight(page, 'S15L', 'VIPER11', { airborne: true, type: 'F16' });
  await strip(page, 'VIPER11', 'S15L').locator('.strip-menu').click();
  await page.getByRole('button', { name: 'Bind' }).click();
  const target = await page.evaluate(() => {
    const { map } = crc.maps.readyViews()[1], t = [...crc.picture.tracks.values()].sort((a, b) => b.lat - a.lat)[0];
    const p = map.project([t.lon, t.lat]), box = map.getCanvas().getBoundingClientRect();
    return [p.x + box.left, p.y + box.top];
  });
  await page.mouse.click(...target);
  await expect.poll(() => page.evaluate((i) => crc.flights.flightRecord(i).bindings.track ?? null, id), 'bound by a click on the Center map').not.toBeNull();
  await expect.poll(async () => (await seen(page, 'CENTER')).labels.some(l => /^VIPER11 (\S+ )?F16/.test(l))).toBe(true);
  const c = await seen(page, 'CENTER');
  expect(c.fills).toEqual(['MOAE']);
  expect(c.dashed).toContain('MOAN');
  expect(c.own).toBeGreaterThan(0);
  await expect.poll(async () => (await seen(page, 'CENTER')).vectors, { message: 'a line of one minute ahead of each', timeout: 30000 }).toBe(2); // a speed takes two sweeps
  expect(c.units.every(u => u.disc === false && u.symbol.startsWith('center/'))).toBe(true);
  expect((await seen(page, 'TACTICAL')).units.every(u => u.symbol === '')).toBe(true);

  await expect(page.locator('.scope-lists-btn'), 'each radar map has its lists').toHaveCount(2);
  await expect(page.locator('[data-map-type="CENTER"] .scope-list[data-list="runway"]'), 'no runway box at a Center').toHaveCount(0);

  // the top bar's cells are the Center map's: the last one opened, until another is clicked
  const high = page.locator('[data-level="high"]');
  await high.fill('050'); await high.press('Enter');
  await expect.poll(async () => (await seen(page, 'CENTER')).units.length, 'above FL050 and not mine: gone, on this map only').toBe(1);
  expect((await seen(page, 'TACTICAL')).units.length).toBe(2);
  await high.fill('660'); await high.press('Enter');
  await expect(page.locator('#bar-vector')).toContainText('60 s');
  await page.locator('#bar-vector').click();
  await expect(page.locator('#bar-vector')).toContainText('120 s');

  // the pointer opens a label, from the target and from the text
  const box = () => page.evaluate(() => { const v = crc.maps.readyViews()[1]; return v.map.getSource('labels')._data.features.filter(f => f.properties.box).map(f => f.properties.id); });
  const spot = (what) => page.evaluate(([w, i]) => {
    const { map, labelOffsets } = crc.maps.readyViews()[1], track = crc.flights.flightRecord(i).bindings.track, t = crc.picture.tracks.get(String(track));
    const [dLat, dLon] = w === 'label' ? labelOffsets.get(String(track)) : [0, 0], p = map.project([t.lon + dLon, t.lat + dLat]), b = map.getCanvas().getBoundingClientRect();
    return [p.x + b.left, p.y + b.top];
  }, [what, id]);
  for (const what of ['target', 'label']) {
    await page.mouse.move(5, 400);
    await expect.poll(box).toEqual([]);
    await expect.poll(async () => { await page.mouse.move(...await spot(what)); return (await box()).length; }, `the pointer on the ${what}`).toBe(1);
    if (what === 'label') await page.screenshot({ path: test.info().outputPath('open-label.png') });
  }

  // a click does the same on either: it selects the flight
  for (const what of ['target', 'label']) {
    await page.evaluate(() => crc.selection.clearSelection());
    await expect(page.locator('#bar-flight')).toHaveText('');
    await expect.poll(async () => { await page.mouse.click(...await spot(what)); return page.locator('#bar-flight').textContent(); }, `a click on the ${what}`).toBe('VIPER11');
  }

  // a value of the open label is edited where it stands: the heading
  await page.keyboard.press('Escape');
  const heading = () => page.evaluate(async () => { // where it stands on the screen, once the label is open
    const { fieldAt, glyphWidths } = await import('/js/maps/label-fields.js');
    const { map, openLabel } = crc.maps.readyViews()[1], box = map.getCanvas().getBoundingClientRect();
    if (!openLabel) return null;
    for (let y = openLabel.y - 40; y < openLabel.y + 40; y += 4) for (let x = openLabel.x - 120; x < openLabel.x + 120; x += 4) {
      const hit = fieldAt(openLabel, { x, y }, glyphWidths(map, 'Roboto Mono Regular,Noto Sans Regular'));
      if (hit?.field === 'heading') return [(hit.left + hit.right) / 2 + box.left, (hit.top + hit.bottom) / 2 + box.top];
    }
    return null;
  });
  await expect.poll(async () => {
    await page.mouse.move(...await spot('label'));
    const at = await heading();
    if (at) await page.mouse.click(...at);
    return page.locator('.strips-popup input').count();
  }, { message: 'a click on the heading opens its field', timeout: 30000 }).toBe(1);
  await page.screenshot({ path: test.info().outputPath('edit-heading.png') });
  await page.locator('.strips-popup input').fill('120');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate((i) => crc.flights.flightRecord(i).facts.lateral.values.heading, id)).toBe(120);

  // a setting holds for the open map at once
  await page.locator('#btn-settings').click();
  await page.locator('.stab', { hasText: 'MAPS' }).click();
  const names = page.locator('#stab-maps .setting-row', { hasText: 'Names' }).first().locator('input');
  await names.evaluate(n => n.click());
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews()[1].show.names)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('settings.png') });
  await page.locator('#btn-settings').click();

  // the tooltip: at an area's border, not inside it
  const at = (lng, lat) => page.evaluate(([x, y]) => { const { map } = crc.maps.readyViews()[1]; const p = map.project([x, y]); const b = map.getCanvas().getBoundingClientRect(); return [p.x + b.left, p.y + b.top]; }, [lng, lat]);
  await page.mouse.move(...await at(36.425, 37.35));
  await expect(page.locator('.map-tip')).toContainText('MOAE');
  await page.mouse.move(...await at(36.55, 37.35));
  await expect(page.locator('.map-tip')).toBeHidden();

  const full = (id, on) => page.evaluate(([i, o]) => { const { api } = crc.dock.dock.api.getPanel(i); if (o) api.maximize(); else api.exitMaximized(); }, [id, on]);
  await full('map-2', true);
  await page.screenshot({ path: test.info().outputPath('center.png') });
  await full('map-2', false);
  await add(page, 'APPROACH');
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews().length), { timeout: 20000 }).toBe(3);
  await expect.poll(async () => (await seen(page, 'APPROACH')).units.filter(u => u.disc).length, 'STARS discs').toBe(2);
  await full('map-3', true);
  await page.screenshot({ path: test.info().outputPath('approach.png') });
  await full('map-3', false);

  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) ?? '', LAYOUT_KEY), { timeout: 8000 }).toMatch(/"type":"CENTER".*"vector":120/);
  await page.locator('#btn-radars').click();
  const isOpen = (name) => page.locator(`[data-panel="${name}"] input`);
  for (const name of ['TACTICAL', 'CENTER', 'APPROACH']) await expect(isOpen(name)).toBeChecked();
  await page.screenshot({ path: test.info().outputPath('panels.png') });
  await page.locator('[data-panel="APPROACH"] .toggle-slider').click();
  await expect.poll(() => page.evaluate(() => crc.dock.openMaps().length)).toBe(2);
  expect(errors).toEqual([]);
});
