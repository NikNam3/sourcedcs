'use strict';

/* The strip popups in a real browser (STATE-MODEL-PLAN-S3 Task 10): they stand inside the window over everything, an
   outside click acts on nothing under it, and a strip can be made, edited, marked, dragged and dropped with the mouse. */

const { test, expect } = require('./helpers/test');
const { stripsController, makeFlight, strip } = require('./helpers/flights');

test.describe.configure({ mode: 'serial', timeout: 90000 });
test.use({ resetScope: 'file' });

const _contexts = [];
test.afterEach(async () => { while (_contexts.length) await _contexts.pop().close().catch(() => {}); });
async function controller(browser, signedOn, name) {
  const c = await stripsController(browser, test.info().project.use.baseURL, signedOn, name, { width: 480 });
  _contexts.push(c.context);
  return { ...c, popup: c.page.locator('.strips-popup'), line: c.page.locator('.strips-input').first() };
}
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const field = (page, callsign, hat, fact) => strip(page, callsign, hat).locator(`[data-fact="${fact}"]`);

async function insideWindow(page, popup) {
  const box = await popup.boundingBox();
  const { width, height } = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  // really on top: what is at its middle belongs to it
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.strips-popup'), [box.x + box.width / 2, box.y + 6])).toBe(true);
}

test('a strip is made with +, edited by field, marked, and dropped', async ({ browser }) => {
  const { page, popup, errors } = await controller(browser, ['CD'], 'popup-cd');
  await page.locator('.strips-add').click();
  await expect(popup).toBeVisible();
  await insideWindow(page, popup);
  await shot(page, 'new-strip');
  await page.keyboard.type('viper11 f16');
  await popup.getByRole('button', { name: 'IFR' }).click();
  await page.keyboard.press('Enter');
  await expect(popup).toHaveCount(0);
  const own = strip(page, 'VIPER11', 'CD');
  await expect(own).toHaveAttribute('data-selected', 'true');

  await field(page, 'VIPER11', 'CD', 'clearance').click();
  await expect(popup.locator('.strips-chip', { hasText: 'CAF' })).toBeVisible();
  await insideWindow(page, popup);
  await shot(page, 'clearance');
  await popup.locator('.strips-chip', { hasText: 'CAF' }).click();
  await expect(popup).toHaveCount(0);
  await expect(field(page, 'VIPER11', 'CD', 'clearance')).toHaveText('CAF');

  await field(page, 'VIPER11', 'CD', 'vertical').click();
  await page.keyboard.type('nonsense');
  await page.keyboard.press('Enter');
  await expect(popup.locator('.strips-refusal')).not.toBeEmpty();
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(page.locator('.strips-command .strips-input')).toBeFocused();

  await field(page, 'VIPER11', 'CD', 'lateral').click();
  await shot(page, 'route');
  await page.keyboard.press('Escape');

  await own.locator('.strip-menu').click();
  await insideWindow(page, popup);
  await shot(page, 'menu');
  await popup.locator('.strips-colour').first().click();
  await expect(own.locator('.strip-bar')).toHaveCSS('background-color', 'rgb(201, 162, 39)');
  await own.locator('.strip-menu').click();
  await popup.getByRole('button', { name: 'Drop strip' }).click();
  await expect(own).toHaveCount(0);
  expect(errors()).toEqual([]);
});

test('an outside click closes it and presses nothing under it; a drag reorders', async ({ browser }) => {
  const { page, popup, errors } = await controller(browser, ['CD'], 'popup-cd2');
  await makeFlight(page, 'CD', 'VIPER11');
  await makeFlight(page, 'CD', 'COLT21');
  await makeFlight(page, 'CD', 'DUDE31');
  await strip(page, 'VIPER11', 'CD').locator('.strip-menu').click();
  await expect(popup).toBeVisible();
  const under = await strip(page, 'DUDE31', 'CD').locator('.strip-tab').boundingBox();
  await page.mouse.click(under.x + 5, under.y + 5);
  await expect(popup).toHaveCount(0);
  await expect(strip(page, 'VIPER11', 'CD')).toHaveAttribute('data-selected', 'true');
  const order = () => page.locator('.strip-tab b').allTextContents();
  expect(await order()).toEqual(['VIPER11', 'COLT21', 'DUDE31']);
  await strip(page, 'DUDE31', 'CD').locator('.strip-tab').dragTo(strip(page, 'VIPER11', 'CD').locator('.strip-tab'));
  await expect.poll(order).toEqual(['DUDE31', 'VIPER11', 'COLT21']);
  expect(errors()).toEqual([]);
});

test('a runway chip', async ({ browser }) => {
  const { page, popup, errors } = await controller(browser, ['AP', 'LC'], 'popup-rwy');
  const chip = page.locator('[data-runway-end="LTAG/05"]');
  await chip.click();
  await expect(popup.locator('.strips-choice')).not.toHaveCount(0);
  await insideWindow(page, popup);
  await shot(page, 'runway');
  await popup.locator('.strips-choice', { hasText: '05 RQD' }).click();
  await expect(chip).toHaveText('05 REL RQD');
  await chip.click();
  await popup.locator('.strips-choice', { hasText: '05 AUTO' }).click();
  await expect(chip).toHaveText('05');
  expect(errors()).toEqual([]);
});
