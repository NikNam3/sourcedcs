'use strict';

/* A controller who works the strips by keyboard only (STATE-MODEL-PLAN-S3 Task 12): typed lines and Space on an empty
   line. What a key did is read off the page. */

const { expect } = require('./test');
const { stripsController, strip } = require('./flights');

/** Signed on at `hats`, the keyboard in the command line. */
async function walker(browser, baseURL, hats, name, opts = {}) {
  const c = await stripsController(browser, baseURL, hats, name, { width: 480, ...opts });
  const line = c.page.locator('.strips-input');
  const said = c.page.locator('.strips-line');
  await line.focus();
  const enter = async (text) => { await line.pressSequentially(text); await c.page.keyboard.press('Enter'); };
  return {
    ...c, line, said, enter,
    /** A line the server takes: it is used up and nothing is said. */
    async type(text) {
      await enter(text);
      await expect.poll(async () => `${await line.inputValue()}|${await said.textContent()}`, text).toBe('|');
    },
    /** A line the server refuses with these words: it stays to be corrected; Esc gives it up. */
    async refused(text, why) {
      await enter(text);
      await expect(said).toContainText(why);
      await expect(line).toHaveValue(text);
      await c.page.keyboard.press('Escape');
    },
    space: () => c.page.keyboard.press('Space'),
    strip: (callsign, hat = hats[0]) => strip(c.page, callsign, hat),
    /** Goes to the strip that waits, accepts it, and takes the call-in: Space three times. */
    async take(callsign, hat = hats[0]) {
      const at = strip(c.page, callsign, hat);
      await expect(at.locator('.strip-request')).toBeVisible();
      if (await at.getAttribute('data-selected') !== 'true') await c.page.keyboard.press('Space');
      await expect(at).toHaveAttribute('data-selected', 'true');
      await c.page.keyboard.press('Space');
      await expect(at.locator('.strip-request')).toHaveCount(0);
      await expect(at.locator('.strip-checkin')).toBeVisible();
      await c.page.keyboard.press('Space');
      await expect(at.locator('.strip-checkin')).toHaveCount(0);
    },
    field: (callsign, fact, hat = hats[0]) => strip(c.page, callsign, hat).locator(`[data-fact="${fact}"]`),
  };
}

module.exports = { walker };
