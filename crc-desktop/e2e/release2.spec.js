'use strict';

/* DES-RELEASE-2 (crc-sync docs/adr/0174): departure releases on request, end to end against the real crc-sync.
 *
 *  1. Tower split from departure, runways ON REQ: the request goes by itself when LC takes the Strip, departure
 *     answers on the card (a HOLD first, then RELEASED with a heading), the tower's Strip shows it and CTO goes.
 *     Screenshots of the mockup's scenes (1-5).
 *  2. One controller holding the whole stack, runways ON REQ: no switch row, no request, no card, RELEASE hidden,
 *     CTO at once (§3.7 row 1).
 *
 * The switches are server state shared by the whole run: every test puts them back to AUTO when it ends. Callsigns are
 * unique per test (the Board lives for the run). */

const { test, expect } = require('./helpers/test');
const { openPanel, seedStrip, stripByCallsign, lapseNlaGuard, ensureActiveRunway } = require('./helpers/app');

test.describe.configure({ timeout: 120000 });

const ENDS = ['05', '23'];
const FILED = { route: 'DCT', requestedAltitude: 'FL250', departureAirport: 'LTAG', destinationAirport: 'LTAF' };

const stripOf = (page, cs) => page.evaluate((c) => {
  const s = crc.state.getAllEfspStrips().find(x => x.state !== 'DROPPED' && crc.state.getEfspFlightData(x.flightDataId).identity.callsign === c);
  return s ? { state: s.state, owner: s.ownerPositionId, flightDataId: s.flightDataId, release: s.release || null } : null;
}, cs);

/** Presses the NLA (the main one, as a controller would) until the Strip is in `state`. */
async function walkTo(page, cs, state) {
  for (let i = 0; i < 8; i++) {
    const s = await stripOf(page, cs);
    if (s && s.state === state) return;
    await page.evaluate((c) => crc.dispatch._invokeNla(crc.state.getAllEfspStrips().find(x => crc.state.getEfspFlightData(x.flightDataId).identity.callsign === c)), cs);
    await lapseNlaGuard(page);
    await expect.poll(() => page.evaluate(() => crc.state.getPendingMutations().length)).toBe(0);
  }
  expect((await stripOf(page, cs)).state).toBe(state);
}

/** Sets every runway end of LTAG to `mode`, as `positionId` (a release Position of the field). */
async function setModes(page, positionId, mode) {
  for (const end of ENDS) {
    await page.evaluate(([p, e, m]) => crc.releaseSend.sendEfspReleaseMutation(p, { kind: 'SetReleaseMode', airportIcao: 'LTAG', runwayEnd: e, mode: m }), [positionId, end, mode]);
  }
  await expect.poll(() => page.evaluate(() => {
    const a = crc.releaseStore.getReleaseAirfield('INCIRLIK');
    return a ? Object.values(a.modes).join(',') : '';
  })).toBe(ENDS.map(() => mode).join(','));
}

async function goBay(page, positionId, bayId) {
  await page.locator(`#efsp-position-tabs .efsp-position-tab[data-position-id="${positionId}"]`).click();
  await page.locator(`#efsp-bay-tabs .efsp-bay-tab[data-bay-id="${bayId}"]`).click();
}

test('tower split, ON REQ: the request goes by itself, departure holds then releases on the card, CTO goes', async ({ browser, page }) => {
  // The tower (OPS, CD, GC, LC). It holds AP for a moment only to make the active runway (one controller self-coordinates it).
  await openPanel(page, { signedOn: ['OPS', 'CD', 'GC', 'LC', 'AP'], controller: 'rel2-tower' });
  await ensureActiveRunway(page, '05');
  await page.evaluate(() => crc.ws.sendEfspSetPositions('INCIRLIK', ['OPS', 'CD', 'GC', 'LC']));
  await expect.poll(() => page.evaluate(() => crc.ws.getAckedPositions('INCIRLIK').sort().join())).toBe('CD,GC,LC,OPS');

  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1600, height: 1200 } });
  const dep = await ctx.newPage();
  try {
    await openPanel(dep, { signedOn: ['AP'], controller: 'rel2-departure' });
    await goBay(dep, 'AP', 'ap-departures');
    // Scene 1: the switch row, AUTO by default; departure sets ON REQ.
    const row = dep.locator('.efsp-release-modes[data-release-airfield="LTAG"]');
    await expect(row).toBeVisible();
    for (const end of ENDS) await expect(row.locator(`[data-runway-end="${end}"] button[data-mode="AUTO"]`)).toHaveClass(/on/);
    for (const end of ENDS) {
      await row.locator(`[data-runway-end="${end}"] button[data-mode="ON_REQ"]`).click();
      await expect(row.locator(`[data-runway-end="${end}"] button[data-mode="ON_REQ"]`)).toHaveClass(/on/);
    }
    await dep.screenshot({ path: test.info().outputPath('scene1-switch-row.png') });

    // Tower and CD are told once, grey.
    await expect(page.locator('#efsp-release-notice .efsp-release-notice-line[data-release-notice="LTAG/23"]')).toHaveText('LTAG RWY 23 releases on request');

    // The tower walks a departure to the runway queue: nothing asks LC to click.
    await seedStrip(page, { callsign: 'REL201', stripType: 'DEPARTURE', flightData: FILED });
    await walkTo(page, 'REL201', 'RUNWAY_QUEUE');
    expect((await stripOf(page, 'REL201')).owner).toBe('LC');
    await expect.poll(async () => ((await stripOf(page, 'REL201')).release || {}).requested).toBe(true);
    await goBay(page, 'LC', 'lc-runway-queue');
    const strip = stripByCallsign(page, 'REL201');
    await expect(strip.locator('.efsp-block-14A')).toHaveText('HOLD');
    await expect(strip.locator('.efsp-release-cto')).toBeDisabled();
    await expect(strip.locator('.efsp-release-req')).toHaveCount(0); // asked already: by itself
    await expect(strip.locator('.efsp-release-reason')).toHaveText('release requested, no answer yet');

    // Scene 2: departure's card, the tab count.
    const card = dep.locator('.efsp-release-card[data-release-card]', { hasText: 'REL201' });
    await expect(card).toBeVisible();
    await expect(card).toHaveClass(/efsp-release-waiting/);
    await expect(dep.locator('.efsp-bay-tab[data-bay-id="ap-departures"] .efsp-tab-release')).toHaveText('1');
    await dep.screenshot({ path: test.info().outputPath('scene2-request.png') });

    // Scene 4: HOLD, expect 10 min. The card stays, grey; the tower's Strip says why CTO is refused.
    await card.locator('.efsp-release-hold').click();
    await card.locator('input[data-release-input="delay"]').fill('10');
    await card.getByRole('button', { name: 'SEND HOLD' }).click();
    await expect(card).toHaveAttribute('data-release-state', 'HOLD');
    await expect(card).not.toHaveClass(/efsp-release-waiting/);
    await expect(card).toContainText('HOLD · EXPECT DELAY 10 MIN');
    await expect(dep.locator('.efsp-bay-tab[data-bay-id="ap-departures"] .efsp-tab-release')).toHaveCount(0);
    await expect(strip.locator('.efsp-block-14A')).toHaveText('HOLD +10');
    await expect(strip.locator('.efsp-release-reason')).toHaveText('held for release by AP, expect 10 min');
    await dep.screenshot({ path: test.info().outputPath('scene4-hold.png') });
    await page.screenshot({ path: test.info().outputPath('scene5-tower-hold.png') });

    // Scene 3: released with a heading, one tap; the card becomes a line.
    await card.locator('.efsp-release-released').first().click();
    await expect(card).toHaveCount(0);
    const line = dep.locator('.efsp-release-line[data-release-line]', { hasText: 'REL201' });
    await expect(line).toBeVisible();
    await expect(line).toContainText('no void');
    await dep.screenshot({ path: test.info().outputPath('scene3-released.png') });

    // Scene 5: the tower's Strip, released; LUAW and CTO side by side; CTO goes.
    await expect(strip.locator('.efsp-block-14A')).toHaveText('RELL');
    await expect(strip.locator('.efsp-release-cto')).toBeEnabled();
    await expect(strip.locator('.efsp-nla-two .efsp-nla-btn')).toHaveCount(2);
    await page.screenshot({ path: test.info().outputPath('scene5-tower-released.png') });
    await lapseNlaGuard(page);
    await strip.locator('.efsp-release-cto').click();
    await expect.poll(async () => (await stripOf(page, 'REL201')).state).toBe('DEPARTED');
    // The flight is airborne: its line goes by itself.
    await expect(line).toHaveCount(0);
  } finally {
    await setModes(dep, 'AP', 'AUTO').catch(() => {});
    await ctx.close().catch(() => {});
  }
});

test('one controller with the whole stack, ON REQ: no row, no request, RELEASE hidden, CTO at once', async ({ page }) => {
  await openPanel(page, { signedOn: ['OPS', 'CD', 'GC', 'LC', 'AP'], controller: 'rel2-stack' });
  await ensureActiveRunway(page, '05');
  try {
    await setModes(page, 'AP', 'ON_REQ');
    await seedStrip(page, { callsign: 'REL202', stripType: 'DEPARTURE', flightData: FILED });
    await walkTo(page, 'REL202', 'RUNWAY_QUEUE');
    await goBay(page, 'AP', 'ap-departures');
    await expect(page.locator('.efsp-release-modes')).toHaveCount(0);
    const s = await stripOf(page, 'REL202');
    expect(s.release.source).toBe('SELF');
    expect(await page.evaluate((id) => crc.releaseStore.getReleaseRequest(id), s.flightDataId)).toBe(null);
    await expect(page.locator('.efsp-release-card')).toHaveCount(0);
    await goBay(page, 'LC', 'lc-runway-queue');
    const strip = stripByCallsign(page, 'REL202');
    await expect(strip.locator('.efsp-block-14A')).toHaveCount(0);
    await expect(strip.locator('.efsp-release-req')).toHaveCount(0);
    await expect(strip.locator('.efsp-release-cto')).toBeEnabled();
    await page.screenshot({ path: test.info().outputPath('whole-stack.png') });
    await lapseNlaGuard(page);
    await strip.locator('.efsp-release-cto').click();
    await expect.poll(async () => (await stripOf(page, 'REL202')).state).toBe('DEPARTED');
  } finally {
    await setModes(page, 'AP', 'AUTO').catch(() => {});
  }
});
