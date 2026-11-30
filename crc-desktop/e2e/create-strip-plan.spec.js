'use strict';

/* CreateStrip's flight-plan pre-fill from a filed DD1801 (guide §10.1). crc-sync reads the plans only from the SOT
 * (`flight-plans.dd1801`, docs/wip/DES-SSOT-P04.md §5.3), so the plan is sent to the harness SOT as sourcedcs-web files
 * one (helpers/sot.js) and deleted again after the test. With no plan the Strip is created blank (u-strip.spec.js U4).
 */

const { test, expect } = require('./helpers/test');
const { openPanel } = require('./helpers/app');
const { seedSot } = require('./helpers/sot');

const CALLSIGN = `FPL${Date.now() % 10000}`;

/** The live Strip for a callsign and its flight data, from the page's own state. */
const stripOf = (page, callsign) => page.evaluate((cs) => {
  const s = crc.state.getAllEfspStrips().find(x => x.state !== 'DROPPED' && (crc.state.getEfspFlightData(x.flightDataId) || { identity: {} }).identity.callsign === cs);
  return s ? { stripType: s.stripType, fd: crc.state.getEfspFlightData(s.flightDataId) } : null;
}, callsign);

test('CreateStrip fills a DEPARTURE from the DD1801 filed in the SOT', async ({ page }) => {
  const { id } = await seedSot('flight-plans', 'dd1801', { op: 'file', plan: {
    aircraftId: CALLSIGN, aircraftType: 'F16', wtc: 'M', depAerodrome: 'LTAG', destAerodrome: 'LTAF',
    route: 'DCT KEMER DCT', levelValue: '250', otherInfo: 'TRAINING', submittedBy: { sub: 'e2e-pilot', name: 'Pilot' },
  } });
  try {
    await openPanel(page, { signedOn: ['OPS'] });
    await page.locator('#efsp-new-strip-callsign').fill(CALLSIGN);
    await page.locator('#efsp-create-strip-btn').click();
    // The Strip can land before its flight data does: wait for the filed route itself.
    await expect.poll(async () => (await stripOf(page, CALLSIGN))?.fd?.filed?.route ?? null, { timeout: 15000 }).toBe('DCT KEMER DCT');
    const { stripType, fd } = await stripOf(page, CALLSIGN);
    expect(stripType).toBe('DEPARTURE');
    expect(fd.identity.aircraftType).toBe('F16');
    expect(fd.filed).toMatchObject({
      departureAirport: 'LTAG', destinationAirport: 'LTAF', route: 'DCT KEMER DCT', requestedAltitude: '250', remarks: 'TRAINING',
    });
  } finally {
    await seedSot('flight-plans', 'dd1801', { op: 'delete', id }).catch(() => {});
  }
});
