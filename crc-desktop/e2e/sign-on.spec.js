'use strict';

/* The sign-on map (app/public/js/panels/sign-on/) in a real browser: where it stands after the login, picking on the map and in the
   column, and asking another window for a sector. Three sectors in a row stand for the Center's: boxes, their neighbours the
   shipped facility file's. */

const { test, expect } = require('./helpers/test');
const { fakeToken } = require('./helpers/app');
const { installAppModules } = require('./helpers/modules');
const { useFakeDcs } = require('./helpers/fake-dcs');
const { seedSotAsAdmin, withSotAway } = require('./helpers/sot');

const FACILITY = 'ANKARA';
const LAYERS = [['L', null, { value: 325, unit: 'FL' }], ['U', { value: 325, unit: 'FL' }, { value: 660, unit: 'FL' }]];
const RECORDS = [['14', 36], ['15', 38.5], ['16', 41]].flatMap(([n, w]) => LAYERS.map(([l, floor, ceiling]) => ({ airspaceId: `LTAA-${n}${l}-C`, theater: 'Syria', kind: 'JURISDICTION',
  name: `ANKARA ${n}${l}`, controllingPositionId: null, sourceText: null, airspaceClass: 'C', vfrService: null, floor, ceiling, ownerPositionIds: [`LTAA${n}${l}`], excludes: [],
  geometry: { source: 'POLYGON', points: [[40, w], [40, w + 2.5], [42, w + 2.5], [42, w]] } })));

useFakeDcs(test);
test.beforeAll(async () => { for (const record of RECORDS) await seedSotAsAdmin('airspaces', 'all', { op: 'put', key: `Syria/${record.airspaceId}`, record }); });
test.afterAll(async () => { for (const { airspaceId } of RECORDS) await seedSotAsAdmin('airspaces', 'all', { op: 'delete', key: `Syria/${airspaceId}` }); });

/** The page after the login, nothing signed on. */
async function login(page, controller) {
  await page.addInitScript(([key, token]) => { localStorage.setItem(key, token); }, ['crc-desktop-sync-token', fakeToken(controller)]);
  await page.goto('/');
  await installAppModules(page);
  await expect(page.locator('#sign-on')).toBeVisible();
}
const sector = (page, n) => page.locator('.sign-on-sector', { has: page.getByText(n, { exact: true }) });
const yours = (page) => page.locator('.sign-on-yours');
const go = (page) => page.locator('.sign-on-go');
const primaries = (page) => page.evaluate(() => Object.fromEntries(crc.state.getAllEfspPositions().filter(p => p.primary).map(p => [p.positionId, p.primary.controllerId])));
const acked = (page, facility = FACILITY) => page.evaluate(f => crc.ws.getAckedPositions(f), facility);
/** Signed off everywhere, so the next test finds every Position free. */
const leave = (page) => page.evaluate(() => { for (const f of crc.topology.facilityIds()) if (crc.ws.getSignedOnPositions(f).length) crc.ws.sendEfspSetPositions(f, []); });

test('two sectors by a click each, nothing sent before SIGN ON, then the scope over them; the button names them', async ({ page }) => {
  await login(page, 'ann');
  await expect(go(page)).toBeDisabled();
  await sector(page, 'LTAA14').locator('.sign-on-number').click();
  await expect(yours(page)).toContainText('14');
  await sector(page, 'LTAA15').locator('.sign-on-number').click();
  await expect(yours(page)).toContainText('15');
  expect(await acked(page)).toEqual([]);
  await go(page).click();
  await expect(page.locator('#sign-on')).toBeHidden();
  await expect.poll(() => acked(page)).toEqual(['LTAA14L', 'LTAA14U', 'LTAA15L', 'LTAA15U']);
  await expect(page.locator('#btn-positions')).toHaveText(/POSITIONS\s+LTAA14 LTAA15/);
  await expect.poll(() => page.evaluate(() => crc.maps.readyViews().map(v => v.type)), 'the sectors bring their map').toEqual(['CENTER']);
  const seen = await page.evaluate(() => { const b = crc.maps.lastUsedView().map.getBounds(); return [b.getWest(), b.getEast()]; });
  expect(seen[0]).toBeLessThan(36.1);
  expect(seen[1]).toBeGreaterThan(40.9);
  await page.locator('#btn-positions').click();
  await expect(page.locator('#sign-on')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#sign-on')).toBeHidden();
  await page.locator('#btn-positions').click();
  await page.getByRole('button', { name: 'CLEAR' }).click();
  await expect(go(page)).toHaveText('SIGN OFF');
  await go(page).click();
  await expect(page.locator('#sign-on'), 'signed off everything: the map is back').toBeVisible();
  await expect.poll(() => acked(page)).toEqual([]);
});

test('nothing of the scope lies on the sign-on map, and what is picked stays in sight with a long list above it', async ({ page }) => {
  await login(page, 'ann');
  for (const n of ['LTAA14', 'LTAA15']) { await sector(page, n).locator('.sign-on-number').click(); await expect(yours(page)).toContainText(n); }
  await page.locator('.sign-on-find').fill('ltaa');
  const covered = await page.evaluate(() => {
    const box = document.getElementById('sign-on').getBoundingClientRect(), on = new Set();
    for (let x = box.left + 5; x < box.right; x += 15) for (let y = box.top + 5; y < box.bottom; y += 15) {
      const top = document.elementFromPoint(x, y);
      if (!top?.closest('#sign-on')) on.add(top?.id || top?.className || top?.tagName);
    }
    return [...on];
  });
  expect(covered).toEqual([]);
  const hidden = await yours(page).evaluate(n => n.scrollHeight - n.clientHeight);
  expect(hidden, 'YOURS is not squeezed').toBeLessThanOrEqual(1);
});

test('a single layer by its box; a sector that does not touch is dark and not taken; its row shows its limits and why nothing moves', async ({ page }) => {
  await login(page, 'ann');
  await page.locator('i[data-position=LTAA14L]').click();
  await expect(page.locator('i[data-position=LTAA14L]')).toHaveClass('mine');
  await expect(page.locator('i[data-position=LTAA14U]')).toHaveClass('free');
  await expect(page.locator('i[data-position=LTAA16U]')).toHaveClass('no');
  await expect(yours(page)).toContainText('L');
  await expect(page.locator('.sign-on-list')).toContainText('GND–FL325');
  await page.locator('i[data-position=LTAA16U]').click();
  await expect(page.locator('.sign-on-list')).toContainText('LTAA16U');
  await expect(yours(page)).not.toContainText('16');
});

test('FIND takes any Position, a whole Center and an airport\'s at once', async ({ page }) => {
  await login(page, 'ann');
  await page.locator('.sign-on-find').fill('ltag lc');
  await page.locator('.sign-on-list .sign-on-row').click();
  await page.locator('.sign-on-find').fill('nic');
  await page.locator('.sign-on-list [data-position=NIC]').click();
  await go(page).click();
  await expect.poll(() => primaries(page)).toMatchObject({ LC: 'ann', NIC: 'ann' });
  await leave(page);
});

test('dragging moves the map and picks nothing; the wheel zooms', async ({ page }) => {
  await login(page, 'ann');
  const zoom = () => page.evaluate(async () => (await import('/js/panels/sign-on/start.js')).signOnMap().getZoom());
  const at = await sector(page, 'LTAA15').locator('.sign-on-number').boundingBox();
  await page.mouse.move(at.x + 5, at.y + 5);
  await page.mouse.down();
  await page.mouse.move(at.x + 80, at.y + 60, { steps: 5 });
  await page.mouse.up();
  await expect(yours(page)).not.toContainText('15');
  const before = await zoom();
  await page.mouse.wheel(0, -400);
  await expect.poll(zoom).toBeGreaterThan(before);
});

test('a second window asks for a sector: the first sees it with the map closed, and what goes along, and gives it', async ({ page, browser }) => {
  await login(page, 'ann');
  for (const n of ['LTAA14', 'LTAA15', 'LTAA16']) { await sector(page, n).locator('.sign-on-number').click(); await expect(yours(page)).toContainText(n); }
  await go(page).click();
  await expect.poll(() => acked(page)).toHaveLength(6);
  const other = await (await browser.newContext()).newPage();
  await login(other, 'bob');
  await expect(sector(other, 'LTAA15')).toContainText('ann');
  await sector(other, 'LTAA15').locator('.sign-on-number').click();
  await expect(go(other)).toHaveText('ASK');
  await go(other).click();
  await expect(page.locator('#btn-positions')).toHaveClass(/asked/);
  await page.locator('#btn-positions').click();
  await expect(page.locator('.sign-on-ask')).toContainText('bob asks LTAA15');
  await page.getByRole('button', { name: 'GIVE' }).click();
  await expect.poll(async () => { const p = await primaries(page); return [p.LTAA15L, p.LTAA15U]; }).toEqual(['bob', 'bob']);
  await expect(page.locator('.sign-on-ask')).toHaveCount(0);
  await expect(other.locator('#sign-on')).toBeHidden();
  await leave(page);
  await leave(other);
});

test('KEEP ends the request and changes nothing; OBS signs on as Observer without asking', async ({ page, browser }) => {
  await login(page, 'ann');
  await sector(page, 'LTAA15').locator('.sign-on-number').click();
  await expect(yours(page)).toContainText('15');
  await go(page).click();
  await expect.poll(() => acked(page)).toHaveLength(2);
  const other = await (await browser.newContext()).newPage();
  await login(other, 'bob');
  await other.locator('i[data-position=LTAA15L]').click();
  await go(other).click();
  await expect(page.locator('#btn-positions')).toHaveClass(/asked/);
  await page.locator('#btn-positions').click();
  await page.getByRole('button', { name: 'KEEP' }).click();
  await expect(other.locator('i[data-position=LTAA15L]')).toHaveClass('other');
  await other.locator('.sign-on-list [data-position=LTAA15L] .sign-on-observe').click();
  await expect(go(other)).toHaveText('SIGN ON');
  await go(other).click();
  await expect(other.locator('#sign-on')).toBeHidden();
  expect((await primaries(other)).LTAA15L).toBe('ann');
  await leave(page);
  await leave(other);
});

test('a restart has the last Positions picked, without one somebody took; a dropped connection opens nothing', async ({ page, browser }) => {
  await login(page, 'ann');
  for (const n of ['LTAA14', 'LTAA15']) { await sector(page, n).locator('.sign-on-number').click(); await expect(yours(page)).toContainText(n); }
  await go(page).click();
  await expect.poll(() => acked(page)).toHaveLength(4);
  await page.evaluate(() => {
    const root = document.getElementById('sign-on');
    window.opened = 0;
    new MutationObserver(() => { if (root.classList.contains('open')) window.opened++; }).observe(root, { attributes: true });
    window.dropped = crc.app._ws;
    window.dropped.close();
  });
  await expect.poll(() => page.evaluate(() => crc.app._ws !== window.dropped && crc.app._ws?.readyState), { timeout: 20000 }).toBe(1);
  await expect.poll(async () => { const p = await primaries(page); return [p.LTAA14L, p.LTAA15U]; }).toEqual(['ann', 'ann']);
  await expect(page.locator('#sign-on')).toBeHidden();
  expect(await page.evaluate(() => window.opened), 'not for a moment either').toBe(0);
  await leave(page);
  const other = await (await browser.newContext()).newPage();
  await login(other, 'bob');
  await sector(other, 'LTAA14').locator('.sign-on-number').click();
  await expect(yours(other)).toContainText('14');
  await go(other).click();
  await expect.poll(() => acked(other)).toHaveLength(2);
  await page.reload();
  await installAppModules(page);
  await expect(page.locator('#sign-on')).toBeVisible();
  await expect(yours(page)).toContainText('15');
  await expect(yours(page)).not.toContainText('14');
  await go(page).click();
  await expect.poll(() => acked(page)).toEqual(['LTAA15L', 'LTAA15U']);
  await leave(page);
  await leave(other);
});

test('with the SOT away a Position is still found and signed on to', async ({ page }) => {
  await withSotAway(async () => {
    await login(page, 'ann');
    await page.locator('.sign-on-find').fill('LTAA15L');
    await page.locator('.sign-on-list [data-position=LTAA15L]').click();
    await go(page).click();
    await expect.poll(() => acked(page)).toEqual(['LTAA15L']);
    await leave(page);
  });
});
