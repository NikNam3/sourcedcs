'use strict';

/* Forwarding obligations are state, not events (docs/adr/0067).
 *
 * Against the real crc-sync: a void-expired departure raises VOID_TIME_EXPIRED; departure giving it a fresh void time
 * clears the badge with no reload, and a reload shows only what is still due. The badge arrives through ws-hub.js's
 * post-Mutation hook, not the 15 s sweep.
 *
 * Since crc-sync docs/adr/0174 the void time is an attribute of departure's release answer (AnswerRelease), not a
 * Block CD sets on a HELD Strip: the tower (OPS, CD, GC, LC) walks the departure to the runway queue on an ON REQ
 * runway, the request opens by itself, and departure (AP, a second controller: one controller holding both would
 * release it SELF) answers RELEASED with a void time. The switches are server state for the whole run: every test
 * puts them back to AUTO. Callsigns are unique per test: the Board lives for the whole run.
 */

const { test, expect } = require('./helpers/test');
const { openPanel, seedStrip, stripByCallsign, lapseNlaGuard, ensureActiveRunway } = require('./helpers/app');

test.describe.configure({ timeout: 90000 });

const MINUTE = 60 * 1000;
const ENDS = ['05', '23'];
const FLIGHT_DATA = { departureAirport: 'LTAG', destinationAirport: 'LTAG', route: 'DCT', requestedAltitude: '250' };
const TOWER = ['OPS', 'CD', 'GC', 'LC'];

const stripOf = (page, cs) => page.evaluate((c) => {
  const s = crc.state.getAllEfspStrips().find((x) => crc.state.getEfspFlightData(x.flightDataId).identity.callsign === c && x.state !== 'DROPPED');
  return s ? { stripId: s.stripId, rev: s.rev, state: s.state, bayId: s.bayId, ownerPositionId: s.ownerPositionId, flightDataId: s.flightDataId } : null;
}, cs);

/** Presses the NLA until the Strip is in `state` (release2.spec.js's walk). */
async function walkTo(page, cs, state) {
  for (let i = 0; i < 8; i++) {
    const s = await stripOf(page, cs);
    if (s && s.state === state) return;
    await page.evaluate((c) => crc.dispatch._invokeNla(crc.state.getAllEfspStrips().find(x => x.state !== 'DROPPED' && crc.state.getEfspFlightData(x.flightDataId).identity.callsign === c)), cs);
    await lapseNlaGuard(page);
    await expect.poll(() => page.evaluate(() => crc.state.getPendingMutations().length)).toBe(0);
  }
  expect((await stripOf(page, cs)).state).toBe(state);
}

async function setModes(page, mode) {
  for (const end of ENDS) {
    await page.evaluate(([e, m]) => crc.releaseSend.sendEfspReleaseMutation('AP', { kind: 'SetReleaseMode', airportIcao: 'LTAG', runwayEnd: e, mode: m }), [end, mode]);
  }
  await expect.poll(() => page.evaluate(() => {
    const a = crc.releaseStore.getReleaseAirfield('INCIRLIK');
    return a ? Object.values(a.modes).join(',') : '';
  })).toBe(ENDS.map(() => mode).join(','));
}

/** Departure answers the flight's open request RELEASED with a void time `offsetMin` from now, and the answer lands. */
async function release(dep, flightDataId, offsetMin) {
  await expect.poll(() => dep.evaluate((id) => !!crc.releaseStore.getReleaseRequest(id), flightDataId), { message: 'the request reached departure' }).toBe(true);
  const before = await dep.evaluate((id) => crc.releaseStore.getReleaseRequest(id).rev, flightDataId);
  await dep.evaluate(([id, m]) => {
    const r = crc.releaseStore.getReleaseRequest(id);
    crc.releaseSend.sendEfspReleaseMutation('AP', { kind: 'AnswerRelease', flightDataId: id, answer: 'RELEASED', voidTimeUtc: Date.now() + m * 60000 }, { baseRev: r.rev });
  }, [flightDataId, offsetMin]);
  await expect.poll(() => dep.evaluate((id) => crc.releaseStore.getReleaseRequest(id).rev, flightDataId), { message: 'AnswerRelease landed' }).toBeGreaterThan(before);
}

async function showStrip(page, cs) {
  const s = await stripOf(page, cs);
  await page.locator(`#efsp-position-tabs .efsp-position-tab[data-position-id="${s.ownerPositionId}"]`).click();
  await page.locator(`#efsp-bay-tabs .efsp-bay-tab[data-bay-id="${s.bayId}"]`).click();
  return stripByCallsign(page, cs);
}

const obligationOnPage = (page, cs) => page.evaluate((c) => {
  const s = crc.state.getAllEfspStrips().find((x) => crc.state.getEfspFlightData(x.flightDataId).identity.callsign === c && x.state !== 'DROPPED');
  const o = s && crc.state.getEfspObligation(s.stripId);
  return o ? o.obligationType : null;
}, cs);

/** The tower and departure, split; a departure in LC's runway queue that departure released on a void time that expired 31 minutes ago. */
async function voidExpired(browser, page, cs) {
  await openPanel(page, { signedOn: [...TOWER, 'AP'], controller: 'obr-tower' });
  await ensureActiveRunway(page, '05');
  await page.evaluate((t) => crc.ws.sendEfspSetPositions('INCIRLIK', t), TOWER);
  await expect.poll(() => page.evaluate(() => crc.ws.getAckedPositions('INCIRLIK').sort().join())).toBe([...TOWER].sort().join());
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const dep = await ctx.newPage();
  await openPanel(dep, { signedOn: ['AP'], controller: 'obr-departure' });
  await setModes(dep, 'ON_REQ');
  await seedStrip(page, { callsign: cs, stripType: 'DEPARTURE', flightData: FLIGHT_DATA });
  await walkTo(page, cs, 'RUNWAY_QUEUE');
  await release(dep, (await stripOf(page, cs)).flightDataId, -31);
  return { ctx, dep };
}

async function cleanUp(page, split, cs) {
  if (split) await setModes(split.dep, 'AUTO').catch(() => {});
  const s = await stripOf(page, cs).catch(() => null);
  if (s) await page.evaluate((id) => {
    const x = crc.state.getAllEfspStrips().find(y => y.stripId === id);
    crc.ws.sendEfspMutation(x.ownerPositionId, x, { kind: 'DropStrip', reason: 'e2e cleanup' });
  }, s.stripId).catch(() => {});
  if (split) await split.ctx.close().catch(() => {});
}

test('a void-expired Strip re-released by departure loses its badge without a reload, and a reload does not bring it back', async ({ browser, page }) => {
  let split = null;
  try {
    split = await voidExpired(browser, page, 'OBR1');
    await expect.poll(() => obligationOnPage(page, 'OBR1'), { timeout: 5000 }).toBe('VOID_TIME_EXPIRED');
    const strip = await showStrip(page, 'OBR1');
    await expect(strip.locator('.efsp-obligation-badge')).toHaveCount(1);

    await release(split.dep, (await stripOf(page, 'OBR1')).flightDataId, 10);
    await expect(strip.locator('.efsp-obligation-badge')).toHaveCount(0, { timeout: 5000 });
    expect(await obligationOnPage(page, 'OBR1')).toBe(null);

    await page.reload();
    await openPanel(page, { signedOn: TOWER, controller: 'obr-tower' });
    await expect.poll(() => stripOf(page, 'OBR1')).not.toBe(null);
    const again = await showStrip(page, 'OBR1');
    await expect(again).toHaveCount(1);
    await expect(again.locator('.efsp-obligation-badge')).toHaveCount(0);
  } finally {
    await cleanUp(page, split, 'OBR1');
  }
});

test('a reload shows an obligation that is still due', async ({ browser, page }) => {
  let split = null;
  try {
    split = await voidExpired(browser, page, 'OBR2');
    await expect.poll(() => obligationOnPage(page, 'OBR2'), { timeout: 5000 }).toBe('VOID_TIME_EXPIRED');

    await page.reload();
    await openPanel(page, { signedOn: TOWER, controller: 'obr-tower' });
    await expect.poll(() => obligationOnPage(page, 'OBR2'), { timeout: 5000 }).toBe('VOID_TIME_EXPIRED');
    const strip = await showStrip(page, 'OBR2');
    await expect(strip.locator('.efsp-obligation-badge')).toHaveCount(1);
  } finally {
    await cleanUp(page, split, 'OBR2');
  }
});
