'use strict';

/* The ADR 0132 holding walk's two-tower rows in the running UI (DES-ROLES §7, ROLES-PLAN-S7 P5): KONYA, a second field
 * from a facility file only (e2e/fixtures/facilities/efsp-facility-konya.json: Incirlik's layout at LTAN, its own frequency
 * owner, two GC with `receivers`, KONYA_AP's hat CTR's), beside the shipped Incirlik. The server half of each row is
 * crc-sync/tests/efsp-holding-walk.test.mjs.
 *
 * Run with the fixtures: E2E_FACILITY_FIXTURES=e2e/fixtures/facilities npx playwright test two-towers.spec.js
 * Without the variable the file is skipped (the default run has the shipped Facilities only); with it and no KONYA in
 * the snapshot it FAILS: a run that asked for the fixtures never passes without them.
 *
 * The harness SOT imports Incirlik's frequencies only (helpers/sync-supervisor.js), so KONYA's FREQUENCIES section has no
 * rows and offers its ADD line.
 */

const { test, expect } = require('./helpers/test');
const { openPanel, seedStrip, stripByCallsign, lapseNlaGuard, frames } = require('./helpers/app');

test.describe.configure({ timeout: 120000 });
test.skip(!process.env.E2E_FACILITY_FIXTURES, 'needs E2E_FACILITY_FIXTURES=e2e/fixtures/facilities (KONYA)');

const KONYA_GROUND = ['KONYA_OPS', 'KONYA_CD', 'KONYA_GC1', 'KONYA_GC2', 'KONYA_LC'];
const FLIGHT_DATA = { route: 'DCT', requestedAltitude: 'FL250', departureAirport: 'LTAN', destinationAirport: 'LTAG' };

const info = (page, cs) => page.evaluate((cs) => {
  const s = crc.state.getAllEfspStrips().find((x) => crc.state.getEfspFlightData(x.flightDataId).identity.callsign === cs);
  return s && { owner: s.ownerPositionId, bay: s.bayId, state: s.state, facilityId: s.facilityId };
}, cs);

/** `n` NLA presses through the page's own _invokeNla (setup; the step under test is a real press). */
async function advance(page, cs, n) {
  for (let i = 0; i < n; i++) {
    const before = (await info(page, cs)).state;
    await page.evaluate((cs) => crc.dispatch._invokeNla(crc.state.getAllEfspStrips().find((x) => crc.state.getEfspFlightData(x.flightDataId).identity.callsign === cs)), cs);
    await expect.poll(async () => (await info(page, cs)).state, {
      timeout: 10000, message: `setup: ${cs} stuck at ${before}: ${await page.locator('#efsp-mutation-error').textContent()}`,
    }).not.toBe(before);
    await lapseNlaGuard(page);
  }
}

/** Shows the Strip's own Position and Bay. */
async function show(page, cs) {
  const { owner, bay } = await info(page, cs);
  await page.locator(`#efsp-position-tabs .efsp-position-tab[data-position-id="${owner}"]`).click();
  await page.locator(`#efsp-bay-tabs .efsp-bay-tab[data-bay-id="${bay}"]`).click();
  await frames(page);
}

/** Signs on at `positions` of `facilityId` beside what the page holds, and waits for the server's ack. */
async function alsoHold(page, facilityId, positions) {
  await page.evaluate(([f, p]) => crc.ws.sendEfspSetPositions(f, p), [facilityId, positions]);
  await page.waitForFunction(([f, p]) => { const a = crc.ws.getAckedPositions(f); return p.every(x => a.includes(x)); }, [facilityId, positions]);
}

/**
 * A controller holding Konya's ground and tower Positions plus `other` (`{ facilityId, positions }`). Fails, never skips,
 * when the snapshot has no KONYA: the variable was set, so the fixtures must be there.
 */
async function konyaTower(page, controller, other) {
  await openPanel(page, { signedOn: other.positions, facilityId: other.facilityId, controller });
  await expect.poll(() => page.evaluate(() => crc.topology.allFacilityIds()), {
    message: `E2E_FACILITY_FIXTURES=${process.env.E2E_FACILITY_FIXTURES} is set but the snapshot has no KONYA`,
  }).toContain('KONYA');
  await alsoHold(page, 'KONYA', KONYA_GROUND);
}

/** A Konya departure walked to CLEARED, then the CD's press and the GC pick (nothing preselected): it ends READY at KONYA_GC2. */
async function walkKonyaDeparture(page, cs) {
  await page.locator('#efsp-position-tabs .efsp-position-tab[data-position-id="KONYA_OPS"]').click();
  await seedStrip(page, { callsign: cs, stripType: 'DEPARTURE', flightData: FLIGHT_DATA, facilityId: 'KONYA', actingPositionId: 'KONYA_OPS', bayId: 'konya-ops-proposed' });
  expect((await info(page, cs)).facilityId).toBe('KONYA');
  await advance(page, cs, 2);
  expect(await info(page, cs)).toMatchObject({ state: 'CLEARED', owner: 'KONYA_CD' });

  // KONYA_CD's CLEARED: two GC, so the press asks which, nothing preselected, and sends nothing until one is picked.
  await show(page, cs);
  await stripByCallsign(page, cs).locator('.efsp-nla-btn').click();
  const pick = page.locator('[data-testid="nla-receiver-pick"]');
  await expect(pick).toBeVisible();
  const receiver = pick.locator('[data-testid="nla-receiver"]');
  await expect(receiver).toBeVisible();
  await expect(receiver).toHaveValue('');
  expect(await receiver.locator('option:not([disabled])').allTextContents()).toEqual(['KONYA_GC1', 'KONYA_GC2']);
  const send = pick.locator('.efsp-coordinate-send-btn');
  await expect(send).toBeDisabled();
  expect((await info(page, cs)).owner).toBe('KONYA_CD');
  await receiver.selectOption('KONYA_GC2');
  await expect(send).toHaveText('Hand to KONYA_GC2');
  await send.click();
  await expect.poll(async () => (await info(page, cs)).owner).toBe('KONYA_GC2');
  await lapseNlaGuard(page);
}

test('KONYA_LC + LC: two tower tabs, both fields in RUNWAY STATUS, KONYA\'s frequencies empty with an ADD line, a Konya NLA acts as KONYA_LC', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1400 });
  const sent = [];
  page.on('websocket', (ws) => ws.on('framesent', (f) => { try { const m = JSON.parse(f.payload); if (m.type === 'efsp-mutation') sent.push(m); } catch (_) { /* not JSON */ } }));
  await konyaTower(page, 'two-towers-lc', { facilityId: 'INCIRLIK', positions: ['LC'] });

  // Two tower tabs, each named by its id.
  await expect(page.locator('#efsp-position-tabs .efsp-position-tab[data-position-id="LC"]')).toHaveCount(1);
  await expect(page.locator('#efsp-position-tabs .efsp-position-tab[data-position-id="KONYA_LC"]')).toHaveCount(1);

  // A Konya departure to KONYA_LC; its press acts as KONYA_LC, never as Incirlik's LC.
  await walkKonyaDeparture(page, 'KON101');
  await advance(page, 'KON101', 2);
  expect(await info(page, 'KON101')).toMatchObject({ owner: 'KONYA_LC', facilityId: 'KONYA' });
  const before = (await info(page, 'KON101')).state;
  await show(page, 'KON101');
  sent.length = 0;
  await stripByCallsign(page, 'KON101').locator('.efsp-nla-btn:not([data-nla-also])').click(); // LUAW (CTO stands beside it)
  await expect.poll(async () => (await info(page, 'KON101')).state).not.toBe(before);
  const nla = sent.filter(m => m.op && m.op.kind === 'InvokeNla');
  expect(nla.map(m => m.actingPositionId)).toEqual(['KONYA_LC']);

  // RUNWAY STATUS: a section per field.
  if (!(await page.evaluate(() => crc.dock.isDockPanelOpen('runwayStatus')))) {
    if (!(await page.evaluate(() => crc.dock.isDockPanelOpen('radars')))) await page.locator('#btn-radars').click();
    await page.evaluate(() => crc.dock.dock.api.getPanel('radars').api.setActive());
    await page.locator('#panel-controls .panel-ctrl-label', { hasText: /^RUNWAY STATUS/ }).click();
  }
  await expect(page.locator('#runway-status-panel [data-facility-id="INCIRLIK"]')).toBeVisible();
  await expect(page.locator('#runway-status-panel [data-facility-id="KONYA"]')).toBeVisible();

  // FREQUENCIES: KONYA's section, no rows (the harness SOT has Incirlik's only), and its ADD line.
  await page.evaluate(() => crc.dock.dock.api.getPanel('radars').api.setActive());
  await page.locator('#panel-controls .panel-ctrl-label', { hasText: /^FREQUENCIES/ }).click();
  const konyaFreq = page.locator('#frequency-panel .freq-facility[data-facility-id="KONYA"]');
  await expect(konyaFreq).toBeVisible();
  await expect(konyaFreq.locator('.freq-row')).toHaveCount(0);
  await konyaFreq.locator('.freq-add').click();
  await expect(konyaFreq.locator('.freq-add-line')).toBeVisible();
});

test('KONYA_LC + AP: a Konya departure is never offered to Incirlik\'s AP; DEPARTED reads "Hand Off to KONYA_AP"', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1400 });
  await konyaTower(page, 'two-towers-ap', { facilityId: 'INCIRLIK', positions: ['AP'] });
  await walkKonyaDeparture(page, 'KON201');
  await advance(page, 'KON201', 4);
  expect(await info(page, 'KON201')).toMatchObject({ state: 'DEPARTED', owner: 'KONYA_LC' });
  await show(page, 'KON201');
  // KONYA_AP is unstaffed and nobody holds its hat (CTR is not held): the press is grey, and names whom it would go to.
  const btn = stripByCallsign(page, 'KON201').locator('.efsp-nla-btn');
  await expect(btn).toHaveText('Hand Off to KONYA_AP');
  await expect(btn).not.toHaveText(/to AP$/);
});

test('KONYA_LC + CTR: KONYA_AP\'s hat is CTR\'s; the handed departure waits at KONYA_AP and CTR is offered it', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1400 });
  await konyaTower(page, 'two-towers-ctr', { facilityId: 'CENTER', positions: ['CTR'] });
  await walkKonyaDeparture(page, 'KON301');
  await advance(page, 'KON301', 4);
  expect(await info(page, 'KON301')).toMatchObject({ state: 'DEPARTED', owner: 'KONYA_LC' });
  await show(page, 'KON301');
  const btn = stripByCallsign(page, 'KON301').locator('.efsp-nla-btn');
  await expect(btn).toHaveText('Hand Off to KONYA_AP');
  await btn.click();
  await expect.poll(async () => (await info(page, 'KON301')).owner).toBe('KONYA_AP');
  expect((await info(page, 'KON301')).facilityId).toBe('KONYA');
  const offer = page.locator('#efsp-combination .efsp-position-offer[data-offer-for="KONYA_AP"]');
  await expect(offer).toContainText('KONYA_AP is unstaffed with 1 Strip');
  await expect(offer).toContainText('KON301');
});
