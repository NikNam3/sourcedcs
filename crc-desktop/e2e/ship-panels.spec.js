'use strict';

/* The ship's panels (crc-sync docs/adr/0226) in two windows: the bridge plans, the tower opens the deck, Marshal takes a jet that comes back, and
   each sees what the other did. The shipped facility file, a fake DCS with the ship at sea; DCS is told nothing (`orders: false`). */

const { test, expect } = require('./helpers/test');
const { useFakeDcs, waitForTheater } = require('./helpers/fake-dcs');
const { seedSot, seedSotAsAdmin } = require('./helpers/sot');
const { putCarrierRecords, removeCarrierRecords, startCarrier, SHIP } = require('./helpers/carrier');
const { fakeToken, openPanel } = require('./helpers/app');
const { installAppModules } = require('./helpers/modules');
const { makeFlight } = require('./helpers/flights');
const { writeTerrainGrid, removeTerrainGrid } = require('./helpers/terrain');

test.describe.configure({ timeout: 90000 });
test.use({ actionTimeout: 10000 });
const SEA_LEVEL = 0, SLOW = { timeout: 20000 };
let terrain, carrier;
test.beforeAll(() => { terrain = writeTerrainGrid({ latMin: 33.2, latMax: 36.2, lonMin: 32.9, lonMax: 36 }, () => SEA_LEVEL); });
const WEATHER = { wind: { atGround: { speed: 6, dir: 60 }, at2000: { speed: 8, dir: 70 }, at8000: { speed: 15, dir: 80 } }, groundTurbulence: 0, season: { temperature: 22 }, qnh: 760, visibility: { distance: 80000 },
  enable_fog: false, fog: { thickness: 0, visibility: 0 }, enable_dust: false, dust_density: 0, clouds: { base: 700, thickness: 300, density: 3, iprecptns: 0 }, name: 'E2E' };
const dcs = useFakeDcs(test, { units: true, ships: true, weather: WEATHER });
test.beforeAll(() => putCarrierRecords(seedSot, seedSotAsAdmin));
test.afterAll(async () => { await removeCarrierRecords(seedSot, seedSotAsAdmin); removeTerrainGrid(terrain); });

const open = [];
test.beforeEach(async () => { carrier = await startCarrier(dcs()); });
test.afterEach(async () => {
  carrier.stop();
  const all = open.splice(0);
  for (const c of all) await c.context.close().catch(() => {});
  expect(all.flatMap(c => c.errors())).toEqual([]);
});

/** A controller at the ship with these panels open, the last one in front. */
async function sit(browser, signedOn, name, panels = [], facilityId = 'CARRIER', deviceScaleFactor = 1) {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1700, height: 1050 }, deviceScaleFactor });
  const page = await context.newPage();
  const { consoleErrors } = await openPanel(page, { signedOn, facilityId, controller: name, map: null });
  open.push({ context, errors: () => consoleErrors.filter(t => !/^Failed to load resource/.test(t)) });
  await waitForTheater(page, expect);
  for (const id of panels) await page.evaluate((i) => crc.dock.toggleDockPanel(i, true), id);
  return { page, key: (a, v) => page.locator(`[data-a="${a}"]${v === undefined ? '' : `[data-v="${v}"]`}`).first(),
    panel: (id) => page.locator(`#${id}-panel`), show: (id) => page.evaluate((i) => crc.dock.toggleDockPanel(i, true), id) };
}
const factOf = (page, fact) => page.evaluate(([ship, name]) => crc.flights.flightPlaces().find(p => p.id === ship)?.facts[name] ?? null, [SHIP, fact]);

/** Presses one of the choices that open under a key. */
const choose = (page, text) => page.locator('.ship-choice', { hasText: text }).first().click();

test('a window planned on the bridge, the Case and the deck from the tower: each sees what the other did', async ({ browser }) => {
  const bridge = await sit(browser, ['CV_BRIDGE'], 'sp-bridge', ['airplan']);
  const boss = await sit(browser, ['CV_PRIFLY'], 'sp-boss', ['prifly']);
  await bridge.key('now', 'LAUNCH').click();
  await expect.poll(async () => (await factOf(boss.page, 'airPlan')).values.windows.map(w => w.kind), SLOW).toEqual(['LAUNCH']);
  await boss.key('recovery', '3').click();
  await expect.poll(() => factOf(bridge.page, 'flyingCase').then(f => f.state), SLOW).toBe('CASE_3');
  await expect(boss.key('recovery', '3')).toHaveClass(/on/);

  // By hand, from the helm: she leaves the plan and the tower sees it.
  await bridge.show('helm');
  await bridge.key('mode', 'HAND').click();
  await expect.poll(() => factOf(boss.page, 'shipOrder').then(f => f.state), SLOW).not.toBe('TRACK_CONTROL');
  await bridge.key('mode', 'PLAN').click();
  await expect.poll(() => factOf(boss.page, 'shipOrder').then(f => f.state), SLOW).toBe('TRACK_CONTROL');

  // A reload in the middle keeps all of it.
  await boss.page.reload();
  await expect(boss.page.locator('.prifly-panel [data-a="recovery"][data-v="3"]').first()).toHaveClass(/on/, SLOW);
});

test('the flight deck: a pilot on deck is given a catapult and told to taxi; the deck has no cold jets as shipped', async ({ browser }) => {
  const deck = await sit(browser, ['CV_BRIDGE', 'CV_HANDLER'], 'sp-deck', ['airplan']);
  const { page } = deck, panel = page.locator('.flightdeck-panel'), key = (a, v) => panel.locator(`[data-a="${a}"][data-v="${v}"]`), rows = panel.locator('[data-s="launch"] tr.can');
  await deck.key('now', 'LAUNCH').click();
  await page.evaluate(() => crc.dock.dock.api.getPanel('flightdeck').api.setActive()); // open since HANDLER was taken
  await expect(panel.locator('.jt.hot')).toHaveCount(2, SLOW);
  await panel.locator('.jt.hot').first().click();
  await key('cat', '2').click();
  await expect(rows).toHaveCount(1, SLOW);
  await expect(rows.first().locator('[title="Given"]')).toHaveText('2');
  await expect(rows.first()).toHaveClass(/live/);
  await key('taxi', '').click();
  await expect(rows.first()).toContainText('TAXI', SLOW);
  await expect(key('set', 'RECOVERY')).toBeDisabled();
});

test('Marshal takes a jet that comes back: checked in, fuel, established; the tower\'s board has it too', async ({ browser }) => {
  const marshal = await sit(browser, ['CV_MARSHAL'], 'sp-marshal', ['marshal']);
  const boss = await sit(browser, ['CV_PRIFLY'], 'sp-boss2', ['statusboard']);
  const { page } = marshal;
  await makeFlight(page, 'CV_MARSHAL', 'PYTHON21', { airborne: true, type: 'F18' });
  const jet = () => page.evaluate(() => crc.flights.shipAircraft().find(a => a.flightId !== null)?.id ?? null);
  await expect.poll(jet, SLOW).not.toBeNull();
  const id = await jet();
  const tell = page.locator(`.marshal-panel [data-a="tell"][data-v="${id}"]`).first();
  await expect(tell).toHaveText('PY21');
  await tell.click();
  await choose(page, 'CHECKED IN');
  const recovery = (on) => on.page.evaluate((i) => crc.flights.shipAircraft().find(a => a.id === i)?.facts.recovery, id);
  await expect.poll(() => recovery(boss).then(r => r.state), SLOW).toBe('CHECKED_IN');
  await page.locator(`.marshal-panel [data-a="fuel"][data-v="${id}"]`).click();
  await page.locator('.ship-ask').fill('5.5');
  await page.keyboard.press('Enter');
  await expect.poll(() => recovery(boss).then(r => r.values.fuelLb), SLOW).toBe(5500);
  await expect(boss.page.locator('.statusboard-panel')).toContainText('PYTHON21');

  // What nobody can read is refused in the field and nothing is sent.
  await page.locator(`.marshal-panel [data-a="fuel"][data-v="${id}"]`).click();
  await page.locator('.ship-ask').fill('LOTS');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ship-ask')).toHaveClass(/bad/);
  expect((await recovery(boss)).values.fuelLb).toBe(5500);
});

test('ADD EVENT plans a launch and its recovery with one press', async ({ browser }) => {
  const bridge = await sit(browser, ['CV_BRIDGE'], 'sp-event', ['airplan']);
  await bridge.key('add').click();
  await expect.poll(async () => (await factOf(bridge.page, 'airPlan')).values.windows.map(w => `${w.kind} ${w.event}`), SLOW).toEqual(['LAUNCH 1', 'RECOVERY 1']);
});

test('an event let go somewhere waits there and never goes back first', async ({ browser }) => {
  const { page, key } = await sit(browser, ['CV_BRIDGE'], 'sp-drag', ['airplan']);
  await key('add').click();
  const first = async () => (await factOf(page, 'airPlan')).values.windows[0], box = page.locator('.aplot .wn .bx').first(), mark = page.locator('.aplot .wn').first();
  await expect.poll(async () => (await factOf(page, 'airPlan')).values.windows.length && !(await first()).isNew, SLOW).toBe(true);
  await expect(mark).not.toHaveClass(/wait/);
  const at = async () => Number(await box.getAttribute('x'));
  for (const by of [90, -400]) { // later, and right away; this ship has no wind for a route, so what is asked stands
    const from = await at(), was = (await first()).startAt, r = await box.boundingBox();
    await page.mouse.move(r.x + 8, r.y + r.height / 2);
    await page.mouse.down();
    const now = await page.locator('.aplot .nw').boundingBox(), to = by > 0 ? r.x + 8 + by : now.x + 14;
    await page.mouse.move(to, r.y + r.height / 2, { steps: 5 });
    await page.evaluate(() => { window.seen = []; const look = () => { const g = document.querySelector('.aplot .wn'); window.seen.push([Number(g.querySelector('.bx').getAttribute('x')), g.getAttribute('class')]); window.frames1 = requestAnimationFrame(look); }; document.addEventListener('pointerup', () => queueMicrotask(look), { once: true }); });
    await page.mouse.up();
    await expect(mark).toHaveClass(/wait/);
    await expect.poll(async () => (await first()).startAt !== was && !(await first()).isNew, SLOW).toBe(true);
    await expect(mark).not.toHaveClass(/wait/);
    const seen = await page.evaluate(() => { cancelAnimationFrame(window.frames1); return window.seen; });
    expect(seen.some(([, cls]) => /wait/.test(cls))).toBe(true);
    expect(seen.filter(([x]) => Math.abs(x - from) < 1)).toEqual([]);
    await expect(page.locator('.airplan .alarm')).not.toContainText('PLANNED');
  }
});

test('STRIKE alone covers the ship and gets every panel of her; FACSFAC gets AIR PLAN, Incirlik approach none', async ({ browser }) => {
  const strike = await sit(browser, ['CV_STRIKE'], 'sp-strike');
  const facsfac = await sit(browser, ['FACSFAC'], 'sp-facsfac', [], 'FACSFAC');
  const approach = await sit(browser, ['AP'], 'sp-ap', [], 'INCIRLIK');
  const offered = (c) => c.page.evaluate(async () => (await import('/js/panels/ship/ship-reads.js')).shipIds());
  await expect.poll(() => offered(strike), SLOW).toEqual([SHIP]);
  expect(await facsfac.page.evaluate(async () => (await import('/js/panels/ship/ship-panels.js')).shipPanelIds())).toEqual(['airplan']);
  expect(await offered(approach)).toEqual([]);
  const ids = await strike.page.evaluate(async () => Object.keys((await import('/js/panels/ship/ship-panels.js')).SHIP_PANELS));
  for (const id of ids) {
    await strike.show(id);
    await expect(strike.page.locator(`.${id}-panel`)).toBeVisible();
  }
});

test('a radar turns again after its tab was behind another one', async ({ browser }) => {
  const boss = await sit(browser, ['CV_MARSHAL'], 'sp-radar', ['marshalmap']);
  await boss.page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.putImageData;
    window.pictures = 0;
    CanvasRenderingContext2D.prototype.putImageData = function count(...args) { window.pictures += 1; return draw.apply(this, args); };
  });
  const pictures = () => boss.page.evaluate(() => window.pictures);
  await expect.poll(pictures, SLOW).toBeGreaterThan(5);
  await boss.show('airplan');
  const scope = boss.page.locator('.scope canvas');
  await expect(scope).toHaveCount(0); // the dock takes it off the page
  await boss.page.locator('.dv-tab', { hasText: 'MAP MARSHAL' }).click();
  await expect(scope).toBeVisible();
  const before = await pictures();
  await expect.poll(pictures, SLOW).toBeGreaterThan(before + 10);
});

test('every panel of the ship fills its space, wide, tall or small, and never scrolls', async ({ browser }) => {
  test.setTimeout(170000);
  const strike = await sit(browser, ['CV_STRIKE'], 'sp-fill', [], 'CARRIER', 1.25), { page } = strike; // Windows' usual display scaling
  await expect.poll(() => page.evaluate(async () => (await import('/js/panels/ship/ship-reads.js')).shipIds()), SLOW).toEqual([SHIP]);
  const ids = await page.evaluate(async () => Object.keys((await import('/js/panels/ship/ship-panels.js')).SHIP_PANELS));
  const wrong = [];
  for (const id of ids) {
    await strike.show(id);
    await page.evaluate((i) => crc.dock.dock.api.getPanel(i).api.maximize(), id);
    for (const [name, width, height] of [['wide', 1700, 520], ['tall', 620, 1100], ['large', 1700, 1050], ['small', 520, 420]]) {
      await page.setViewportSize({ width, height });
      const seen = () => page.evaluate((i) => {
        const root = document.querySelector(`.ship-panel.${i}-panel, .${i}-panel .ship-panel`) ?? document.querySelector('.ship-panel');
        const box = root.firstElementChild.getBoundingClientRect(), its = root.getBoundingClientRect();
        return { scrolls: root.scrollHeight - root.clientHeight > 1 || root.scrollWidth - root.clientWidth > 1, w: Math.round(box.width - its.width), h: Math.round(box.height - its.height) };
      }, id);
      const isFull = async () => { const its = await seen(); return !its.scrolls && Math.abs(its.w) <= 1 && Math.abs(its.h) <= 1; };
      await expect.poll(isFull).toBe(true).catch(async () => wrong.push(`${id} ${name} ${JSON.stringify(await seen())}`));
    }
    await page.setViewportSize({ width: 1700, height: 1050 });
    await page.evaluate((i) => crc.dock.dock.api.getPanel(i).api.exitMaximized(), id);
    await page.evaluate((i) => crc.dock.toggleDockPanel(i, false), id);
  }
  expect(wrong).toEqual([]);
});

test('the ship on the sign-on map: a click, a Position, and its own display opens; STRIKE\'s map opens round her', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1500, height: 950 } });
  const page = await context.newPage();
  open.push({ context, errors: () => [] });
  await page.addInitScript(([key, token]) => { localStorage.setItem(key, token); }, ['crc-desktop-sync-token', fakeToken('sp-picker')]);
  await page.goto('/');
  await installAppModules(page);
  await expect(page.locator('#sign-on')).toBeVisible();
  const at = () => page.evaluate(async () => { const m = (await import('/js/panels/sign-on/start.js')).signOnMap(), f = m?.isStyleLoaded() && m.queryRenderedFeatures({ layers: ['airports'] }).find(x => x.properties.icon === 'ship'); return f ? m.project(f.geometry.coordinates) : null; });
  await expect.poll(at, SLOW).not.toBeNull();
  const box = await page.locator('.sign-on-map').boundingBox(), marshal = page.locator('.sign-on-row[data-position="CV_MARSHAL"]');
  await expect.poll(async () => { const p = await at(); if (p) await page.mouse.click(box.x + p.x, box.y + p.y); return marshal.count(); }, SLOW).toBe(1); // the map may still move to its places
  await marshal.click();
  await page.locator('.sign-on-go').click();
  await expect(page.locator('.marshalmap-panel').first()).toBeVisible(SLOW);
  const widths = () => page.evaluate(() => crc.dock.dock.api.getPanel('marshalmap').group.element.clientWidth / innerWidth);
  await expect.poll(widths).toBeGreaterThan(0.6);
  await page.locator('#btn-positions').click();
  await page.locator('.sign-on-row[data-position="CV_STRIKE"]').click();
  await page.locator('.sign-on-go').click();
  const spanNm = () => page.evaluate(() => { const v = crc.maps.lastUsedView() ?? crc.maps.readyViews()[0]; if (!v) return null; const b = v.map.getBounds(), c = v.map.getCenter(); return [Math.round((b.getNorth() - b.getSouth()) * 60), Math.abs(c.lat - 35) < 1 && Math.abs(c.lng - 34.5) < 1]; });
  await expect.poll(async () => { const s = await spanNm(); return !!s && s[0] >= 100 && s[0] < 260 && s[1]; }, SLOW).toBe(true);
  const maps = () => page.evaluate(() => crc.dock.dock.api.panels.filter(p => p.id.startsWith('map-')).map(p => p.id));
  const [map] = await maps();
  await page.locator('.dv-tab', { hasText: 'APPROACH' }).filter({ hasText: 'CARRIER' }).locator('.dv-default-tab-action').click(); // her flights are on her panels: it need not stay
  await expect.poll(maps).not.toContain(map);
});

test('FACSFAC sees the ship on its Center map, reads AIR PLAN and has no other panel of hers', async ({ browser }) => {
  const [bridge, facsfac] = [await sit(browser, ['CV_BRIDGE'], 'sp-bridge', ['airplan']), await sit(browser, ['FACSFAC'], 'sp-facsfac', ['airplan'], 'FACSFAC')];
  await bridge.key('now', 'LAUNCH').click();
  await expect.poll(async () => (await factOf(facsfac.page, 'airPlan'))?.values.windows.map(w => w.kind), SLOW).toEqual(['LAUNCH']);
  await expect(facsfac.key('now', 'RECOVERY')).toBeDisabled();
  await facsfac.page.evaluate(() => crc.maps.openMap?.('CENTER'));
  const drawn = () => facsfac.page.evaluate(() => crc.maps.readyViews().flatMap(v => v.map.getSource('radar-ships')?._data?.features ?? v.map.getSource('radar-ships')?._data?.geojson?.features ?? []).filter(f => f.properties.is === 'ship').map(f => f.properties.text));
  await expect.poll(drawn, SLOW).toEqual([expect.stringContaining(SHIP)]);
  expect(await facsfac.page.evaluate(() => crc.flights.shipAircraft().length)).toBe(0);
});
