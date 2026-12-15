'use strict';

/* The strip command line in a real browser (STATE-MODEL-PLAN-S3 Task 9): where the keyboard is, the chips over the list,
   and a clearance and handoff typed and accepted without the mouse. */

const { test, expect } = require('./helpers/test');
const { stripsController, makeFlight, strip } = require('./helpers/flights');

test.describe.configure({ mode: 'serial', timeout: 90000 });
test.use({ resetScope: 'file' });

const _contexts = [];
test.afterEach(async () => { while (_contexts.length) await _contexts.pop().close().catch(() => {}); });
async function controller(browser, signedOn, name) {
  const c = await stripsController(browser, test.info().project.use.baseURL, signedOn, name, { width: 480 });
  _contexts.push(c.context);
  return { ...c, line: c.page.locator('.strips-input'), said: c.page.locator('.strips-line') };
}

test('the line has the keyboard after a click on a strip only, and keeps it through chips and other people\'s changes', async ({ browser }) => {
  const { page, line, said, errors } = await controller(browser, ['CD'], 'line-cd');
  const id = await makeFlight(page, 'CD', 'VIPER11');
  await expect(line).not.toBeFocused();
  await strip(page, 'VIPER11', 'CD').locator('.strip-tab').click();
  await expect(line).toBeFocused();
  await expect(page.locator('.strips-target')).toHaveText('VIPER11 CD'); // Delivery covers OPS too, so the line names the hat
  await line.pressSequentially('c');
  const chips = page.locator('.strips-chip');
  await expect(chips.first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('chips.png') });
  const [box, input] = [await page.locator('.strips-chips').boundingBox(), await line.boundingBox()];
  expect(box.y + box.height).toBeLessThanOrEqual(input.y);
  await page.keyboard.press('Tab');
  await expect(page.locator('.strips-chip.is-on')).toHaveCount(1);
  await expect(line).toBeFocused();
  await page.evaluate(([i]) => crc.flightWs.sendView('CD', i, { remarks: 'CHANGED' }), [id]);
  await expect(strip(page, 'VIPER11', 'CD')).toContainText('CHANGED');
  await expect(line).toHaveValue('c');
  await expect(page.locator('.strips-chip.is-on')).toHaveCount(1);
  await line.fill('CTO 05');
  await page.keyboard.press('Enter');
  await expect(said).toContainText('VIPER11 CTO 05: ');
  await expect(line).toHaveValue('CTO 05');
  await page.keyboard.press('Escape');
  await expect(said).toHaveText('');
  expect(errors()).toEqual([]);
});

test('clearance, handoff and check-in by keyboard between two controllers', async ({ browser }) => {
  const cd = await controller(browser, ['CD'], 'line-cd2');
  const gc = await controller(browser, ['GC'], 'line-gc2');
  await makeFlight(cd.page, 'CD', 'COLT21');
  await cd.line.focus();
  await cd.line.pressSequentially('c21 caf');
  await cd.page.keyboard.press('Enter');
  await expect(strip(cd.page, 'COLT21', 'CD').locator('[data-fact="clearance"]')).toContainText('CAF');
  await expect(cd.line).toHaveValue('');
  await cd.line.pressSequentially('fc gc');
  await cd.page.keyboard.press('Enter');
  const at = strip(gc.page, 'COLT21', 'GC');
  await expect(at.locator('.strip-request')).toBeVisible();
  await gc.line.focus();
  await gc.page.keyboard.press('Space');
  await expect(at).toHaveAttribute('data-selected', 'true');
  await gc.page.keyboard.press('Space');
  await expect(at.locator('.strip-request')).toHaveCount(0);
  await expect(at.locator('.strip-checkin')).toBeVisible();
  await gc.page.keyboard.press('Space');
  await expect(at.locator('.strip-checkin')).toHaveCount(0);
  await expect(at.locator('.strip-bar')).toHaveClass(/is-mine/);
  expect([...cd.errors(), ...gc.errors()]).toEqual([]);
});
