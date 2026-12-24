'use strict';

/* The SETTINGS panel (docs/adr/0211): every tab opens alone, a value steps, holds and goes back, and a panel's own tab stands in DISPLAY. */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');

const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('crc-desktop-settings') ?? '{}'));
async function openSettings(page) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await openPanel(page, { signedOn: ['OPS'] });
  await page.evaluate(() => crc.dock.toggleDockPanel('settings', true));
  const panel = page.locator('#settings-panel');
  await expect(panel).toBeVisible();
  return { panel, tab: (id) => panel.locator(`.stab[data-pane="${id}"]`) };
}

test('every tab opens, one at a time, and DISPLAY alone has a second row', async ({ page }) => {
  const { panel, tab } = await openSettings(page);
  await expect(panel.locator('.settings-tabs').first().locator('.stab')).toHaveText(['DISPLAY', 'RADIO', 'MISSION', 'SERVER']);
  await expect(panel.locator('.settings-second .stab')).toHaveText(['MAPS', 'PAR', 'THEME']);
  for (const id of ['maps', 'par', 'theme', 'radio', 'mission', 'server']) {
    await tab(id).click();
    await expect(panel.locator(`#stab-${id}`)).toBeVisible();
    await expect(panel.locator('.stab-pane:visible')).toHaveCount(1);
    await expect(panel.locator('.settings-second')).toBeVisible({ visible: ['maps', 'par', 'theme'].includes(id) });
    await panel.screenshot({ path: test.info().outputPath(`${id}.png`) });
  }
});

test('a map setting steps on a click, back on a right click, and its column goes back to what it was delivered with', async ({ page }) => {
  const { panel } = await openSettings(page);
  const final = panel.locator('[data-set="APPROACH final"]'), back = panel.locator('.set-table th').nth(2).locator('.set-back');
  await expect(final).toHaveText('25');
  await expect(back).toBeHidden();
  await final.click();
  await expect(final).toHaveText('40');
  await final.click();
  await expect(final).toHaveText('OFF');
  await final.click({ button: 'right' });
  await expect(final).toHaveText('40');
  expect((await saved(page)).mapAPPROACHfinal).toBe(40);
  await back.click();
  await expect(final).toHaveText('25');
  await expect(back).toBeHidden();
  await expect(panel.locator('[data-set="GROUND final"]')).toHaveCount(0);
});

test('a panel\'s own settings are a tab of DISPLAY: they edit and are kept', async ({ page }) => {
  const { panel, tab } = await openSettings(page);
  await page.evaluate(() => crc.settingsRegistry.registerSettingsTab('spec', [
    { key: 'specAuto', type: 'toggle', label: 'Autoscale', default: true },
    { key: 'specGpa', type: 'number', label: 'Glideslope', unit: '°', default: 3.06, min: 2, max: 4, step: 0.01 },
  ], { label: 'Spec' }));
  await expect(tab('spec')).toHaveText('SPEC');
  await tab('spec').click();
  await expect(panel.locator('#set-specGpa')).toHaveValue('3.06');
  await panel.locator('#set-specGpa').fill('3.5');
  await panel.locator('#set-specGpa').blur();
  await panel.locator('#set-specAuto').click();
  await expect(panel.locator('#set-specAuto')).toHaveText('OFF');
  expect(await saved(page)).toMatchObject({ specGpa: 3.5, specAuto: false });
  await tab('maps').click();
  await expect(panel.locator('#stab-spec')).toBeHidden();
});

test('a bullseye typed in is moved, and goes back to the mission\'s', async ({ page }) => {
  const { panel, tab } = await openSettings(page);
  await page.evaluate(() => crc.app._ws.onmessage({ data: JSON.stringify({ type: 'init', version: 1, missionId: 'm-bull', theatre: 'Syria', airports: [], waypoints: [], drawings: [],
    bullseye: { blue: { lat: 36, lon: 35 }, red: null } }) }));
  await tab('mission').click();
  const lat = panel.getByLabel('blue bullseye latitude');
  await expect(lat).toHaveValue('N36 00.0');
  await lat.fill('N37 30');
  await lat.press('Enter');
  await expect(lat).toHaveValue('N37 30.0');
  expect(await page.evaluate(() => crc.picture.getBullseye().blue)).toEqual({ lat: 37.5, lon: 35 });
  await panel.locator('.set-btn:enabled', { hasText: 'USE MISSION' }).click();
  await expect(lat).toHaveValue('N36 00.0');
});
