'use strict';

/* One controller at a tower, its approach control and a Center (docs/adr/0210): whose map shows a flight in full, what another takes over while
   that map cannot be seen, the routes of one map alone, and a strip unselected. */

const { test, expect } = require('./helpers/test');
const { enter, makeFlight, stripsController } = require('./helpers/flights');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');

const dcs = useFakeDcs(test, { units: true, navPoints: [{ name: 'LBONE', lat: 37.9, lon: 35.42 }, { name: 'LBTWO', lat: 37.6, lon: 35.42 }] });
test.setTimeout(120000);

const CYAN = '#5fe3f2', TEAL = '#4d9e9a';
const viewOf = (page, type, read, arg) => page.evaluate(([t, r, a]) => {
  const view = crc.maps.readyViews().find(v => v.type === t);
  return view ? new Function('view', 'arg', `return (${r})(view, arg)`)(view, a) : null;
}, [type, read.toString(), arg]);
/** Each label of a map: its first piece's colour, and whether it is the full block (the type on a Center map, the callsign on an Approach map). */
const labels = (page, type) => viewOf(page, type, (view, word) => view.map.getSource('labels')._data.features.map(({ properties: p }) => [p.c0, Object.keys(p).filter(k => /^s\d/.test(k)).some(k => p[k].includes(word)) ? 'full' : 'short']), type === 'CENTER' ? 'F16' : 'VIPER11');
/** The map has drawn once more, with what it was just given. */
const drawnOnce = (page, type) => viewOf(page, type, (v) => new Promise(done => { v.map.once('render', () => done()); v.map.triggerRepaint(); }));
const show = (page, map, on) => page.evaluate(([m, o]) => crc.dock.showMap(m, o), [map, on]);
const APPROACH = { type: 'APPROACH', facility: 'INCIRLIK' }, GROUND = { type: 'GROUND', field: 'LTAG' };

let flying = null;
test.afterEach(() => clearInterval(flying));

test('a flight is worked on its own Position\'s map, or on the next higher one that can be seen', async ({ browser, baseURL }) => {
  let lat = 39.0, taxi = 36.999;
  const move = () => {
    lat -= 0.00135; taxi += 0.00005;
    dcs().setUnit({ id: 11, name: 'VIPER11', lat, lon: 35.42, altM: 7000, heading: 180, speed: 150 });
    dcs().setUnit({ id: 12, name: 'TAXI', lat: taxi, lon: 35.421, altM: 48, heading: 0, speed: 8 });
  };
  move(); flying = setInterval(move, 1000);
  const { page, errors } = await stripsController(browser, baseURL, ['LTAA15L'], 'topdown', { facilityId: 'ANKARA' });
  await waitForTheater(page, expect);
  await page.evaluate(() => crc.ws.sendEfspSetPositions('INCIRLIK', ['AP', 'LC']));
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews().map(v => v.type).sort()), { timeout: 30000 }).toEqual(['APPROACH', 'CENTER', 'GROUND']);
  for (const type of ['APPROACH', 'CENTER']) await viewOf(page, type, (v) => { v.map.jumpTo({ center: [35.42, 39.1], zoom: 7.6 }); });
  const id = await makeFlight(page, 'LTAA15L', 'VIPER11', { airborne: true, type: 'F16' });
  await expect.poll(async () => (await page.evaluate(([i]) => crc.flightWs.sendBind('LTAA15L', i, '11'), [id])).ok).toBe(true);
  await enter(page, 'LTAA15L', id, 'VIA LBONE LBTWO');

  await expect.poll(() => labels(page, 'CENTER')).toEqual([[CYAN, 'full']]);
  await expect.poll(() => labels(page, 'APPROACH')).toEqual([[TEAL, 'short']]);

  await expect(page.locator('.dv-tab', { hasText: 'CENTER' }).locator('.dv-default-tab-action')).toBeHidden();

  // the route: on the map it was asked for on, from the aircraft
  const target = await viewOf(page, 'CENTER', (v) => { const f = v.map.getSource('units')._data.features.find(u => u.properties.id === '11'), p = v.map.project(f.geometry.coordinates), b = v.map.getCanvas().getBoundingClientRect(); return [p.x + b.left, p.y + b.top]; });
  const drawn = (type) => viewOf(page, type, (v) => v.map.getSource('filed-route')._data.features.map(f => f.properties.label?.split('\n')[0] ?? 'line'));
  await page.mouse.click(...target, { button: 'right' });
  await expect.poll(() => drawn('CENTER'), { timeout: 15000 }).toEqual(['line', 'LBONE', 'LBTWO']);
  expect(await drawn('APPROACH')).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('three-maps.png') });
  await page.mouse.click(target[0] + 60, target[1] + 60, { button: 'right' });
  await expect.poll(() => drawn('CENTER')).toEqual([]);

  // handed to another of my Positions, which the server grants at once: the maps change places
  lat = 38.1; move();
  await expect.poll(async () => { const { holder } = await page.evaluate((i) => crc.flights.flightRecord(i).facts.control.values, id); if (holder !== 'AP') await enter(page, holder, id, 'HO AP').catch(() => {}); return holder; }, { timeout: 20000 }).toBe('AP');
  await expect.poll(() => labels(page, 'APPROACH')).toEqual([[CYAN, 'full']]);
  await expect.poll(() => labels(page, 'CENTER')).toEqual([[TEAL, 'short']]);
  await show(page, APPROACH, false);
  await expect.poll(() => labels(page, 'CENTER')).toEqual([[TEAL, 'full']]);
  await page.screenshot({ path: test.info().outputPath('taken.png') });

  await viewOf(page, 'CENTER', (v) => { v.map.jumpTo({ center: [35.42, 38.0], zoom: 7.6 }); });
  await expect.poll(() => viewOf(page, 'CENTER', (v) => { // drawn there, so a click finds it
    const f = v.map.getSource('units')._data.features.find(u => u.properties.id === '11');
    return v.map.queryRenderedFeatures(v.map.project(f.geometry.coordinates)).some(r => r.properties.id === '11');
  })).toBe(true);
  // the strip: selected by a click on the target, unselected beside every contact
  await page.mouse.click(...await viewOf(page, 'CENTER', (v) => { const f = v.map.getSource('units')._data.features.find(u => u.properties.id === '11'), p = v.map.project(f.geometry.coordinates), b = v.map.getCanvas().getBoundingClientRect(); return [p.x + b.left, p.y + b.top]; }));
  await expect.poll(() => page.evaluate(() => crc.selection.selectedStrip()?.id)).toBe(id);
  await page.mouse.click(target[0] + 60, target[1] + 60);
  await expect.poll(() => page.evaluate(() => crc.selection.selectedStrip())).toBe(null);

  // the airfield: the Center map does the ground's work only while no Ground or Approach map can be seen
  const look = (type) => viewOf(page, type, (v) => v.look?.type ?? null);
  const zoom = (type, z) => viewOf(page, type, (v, to) => { v.map.jumpTo({ center: [35.426, 37.0], zoom: to }); }, z);
  await zoom('CENTER', 14.2);
  expect(await look('CENTER')).toBe(null);
  await show(page, GROUND, false);
  await expect.poll(() => look('CENTER')).toBe('GROUND');
  await expect.poll(() => viewOf(page, 'CENTER', (v) => v.map.getSource('units')._data.features.map(f => f.properties.symbol)), { timeout: 20000 }).toEqual(['ground/aircraft/#fff249']);
  await drawnOnce(page, 'CENTER');
  await page.screenshot({ path: test.info().outputPath('ground-look.png') });
  await zoom('CENTER', 7.6);
  await expect.poll(() => look('CENTER')).toBe(null);
  const pavement = () => viewOf(page, 'CENTER', (v) => v.map.getLayoutProperty('ground-pavement', 'visibility'));
  expect(await pavement()).toBe('none');
  await zoom('CENTER', 14.2); // and once more
  await expect.poll(() => look('CENTER')).toBe('GROUND');
  expect(await pavement()).toBe('visible');
  await zoom('CENTER', 7.6);
  await expect.poll(() => look('CENTER')).toBe(null);
  await drawnOnce(page, 'CENTER');
  await page.screenshot({ path: test.info().outputPath('back.png') });
  await show(page, APPROACH, true);
  await expect.poll(() => labels(page, 'APPROACH'), { timeout: 20000 }).toEqual([[CYAN, 'full']]);
  expect(errors()).toEqual([]);
});

test('an offer on a map behind another tab turns its tab orange', async ({ browser, baseURL }) => {
  dcs().setUnit({ id: 11, name: 'VIPER11', lat: 38.1, lon: 35.42, altM: 5000, heading: 180, speed: 150 });
  const { page } = await stripsController(browser, baseURL, ['LTAA15L'], 'tab-ctr', { facilityId: 'ANKARA' });
  const ap = await stripsController(browser, baseURL, ['AP'], 'tab-ap');
  await show(ap.page, APPROACH, true); // the helper has put a tactical map in its place
  await expect.poll(() => ap.page.evaluate(() => crc.dock.openMaps().map(m => m.title)), { timeout: 30000 }).toContain('APPROACH INCIRLIK');
  const tab = ap.page.locator('.dv-tab', { hasText: 'APPROACH INCIRLIK' });
  const infront = (params) => ap.page.evaluate((p) => { const map = crc.dock.dock.api.panels.find(x => x.title === 'APPROACH INCIRLIK'); crc.dock.dock.addPanel({ id: 'map-8', component: 'map', title: 'IN FRONT', params: p, position: { referencePanel: map.id, direction: 'within' } }); }, params);
  await infront(GROUND);
  const id = await makeFlight(page, 'LTAA15L', 'VIPER11', { airborne: true, type: 'F16' });
  const orange = tab.locator('xpath=ancestor-or-self::*[contains(@class,"map-tab-offer")] | descendant::*[contains(@class,"map-tab-offer")]');
  await expect(orange).toHaveCount(0);
  await expect.poll(async () => (await page.evaluate(([i]) => crc.flightWs.sendBind('LTAA15L', i, '11'), [id])).ok).toBe(true);
  await enter(page, 'LTAA15L', id, 'HO AP');
  await expect(orange).toHaveCount(1);
  await ap.page.screenshot({ path: test.info().outputPath('orange.png') });
  await tab.click();
  await expect(orange, 'seen').toHaveCount(0);
  // a Center map in front takes the Approach's flights over: nothing is hidden
  await ap.page.evaluate(() => crc.dock.dock.api.removePanel(crc.dock.dock.api.getPanel('map-8')));
  await infront({ type: 'CENTER' });
  await expect.poll(() => ap.page.evaluate(() => crc.maps.visibleViews().map(v => v.type)), { timeout: 15000 }).toContain('CENTER');
  await expect(orange).toHaveCount(0);
});
