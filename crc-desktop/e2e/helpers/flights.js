'use strict';

/* Strips for the strip specs (STATE-MODEL-PLAN-S3): a controller with the STRIPS panel open, and flights made and worked
   over the real wire without the panel, for what a spec does not test itself. */

const { openPanel } = require('./app');
const { expect } = require('./test');

/** A controller signed on at `signedOn` in a window of its own, the STRIPS panel open at `width`. */
async function stripsController(browser, baseURL, signedOn, name, { facilityId = 'INCIRLIK', width = null, viewport = { width: 1600, height: 1000 } } = {}) {
  const context = await browser.newContext({ baseURL, viewport });
  const page = await context.newPage();
  const { consoleErrors } = await openPanel(page, { signedOn, controller: name, facilityId });
  await page.evaluate(() => crc.dock.toggleDockPanel('strips', true));
  await expect(page.locator('#strips-panel')).toBeVisible();
  if (width) await setPanelWidth(page, width);
  await page.waitForFunction((hats) => hats.every(h => crc.flights.flightHats().includes(h)), signedOn);
  return { context, page, errors: () => consoleErrors.filter(t => !/^Failed to load resource/.test(t)) };
}

const setPanelWidth = (page, width) => page.evaluate((w) => crc.dock.dock.api.getPanel('strips').api.setSize({ width: w }), width);

/** A flight made by `hat` over the wire. @returns {Promise<string>} its id */
async function makeFlight(page, hat, callsign, { rules = 'IFR', airborne = false, type = null } = {}) {
  const ack = await page.evaluate(([h, spec]) => crc.flightWs.sendCreate(h, spec),
    [hat, { callsign, rules, airborne, ...(type ? { aircraft: { type } } : {}) }]);
  if (!ack.ok) throw new Error(`create ${callsign}: ${JSON.stringify(ack.refusal)}`);
  const id = () => page.evaluate((c) => crc.flights.flightRecords().find(r => r.callsign === c)?.id ?? null, callsign);
  await expect.poll(id).not.toBeNull();
  return id();
}

/** A typed line over the wire, on the flight as it is now. */
async function enter(page, hat, id, text) {
  const ack = await page.evaluate(([h, i, t]) => crc.stripActions.sendTyped(h, i, t), [hat, id, text]);
  if (!ack.ok) throw new Error(`${hat} ${text}: ${JSON.stringify(ack.refusal)}`);
}

/** Ends every flight the page still shows, so the next test starts without strips. */
async function endFlights(page) {
  await page.evaluate(async () => {
    for (const r of crc.flights.flightRecords()) await crc.flightWs.sendEnd(r.facts.control.values.holder ?? crc.flights.flightHats()[0], r.id);
  });
}

// A Center's sectors share a bay, whose key is `<facility>/<role>/…` (strip-bays.js).
const strip = (page, callsign, hat) => page.locator(/^[A-Z]{4}\d/.test(hat) ? '.strip[data-strip*="/"]' : `.strip[data-strip$="@${hat}"]`, { has: page.locator('.strip-tab b', { hasText: new RegExp(`^${callsign}$`) }) });

module.exports = { stripsController, setPanelWidth, makeFlight, enter, endFlights, strip };
