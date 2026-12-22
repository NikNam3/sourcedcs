'use strict';

/* Does the rig work at all?
 *
 * Deliberately the first spec and deliberately dull: it proves the page loads,
 * authenticates, connects to crc-sync and signs on to a Position (the server's ack).
 * Every other spec assumes all four, so when one of them fails this is the one
 * that says which.
 */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');

test('the page loads, connects, and signs on', async ({ page }) => {
  const { consoleErrors } = await openPanel(page, { signedOn: ['OPS'] });
  await expect(page.locator('#dock-root')).toBeVisible();

  // Not a strict gate yet — this prints what the page complains about on a
  // clean run, which is worth knowing before any spec starts asserting on it.
  if (consoleErrors.length) console.log('console errors on a clean load:\n  ' + consoleErrors.join('\n  '));
});
