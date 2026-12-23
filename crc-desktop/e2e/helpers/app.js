'use strict';

const { installAppModules } = require('./modules');

/**
 * A bearer token the panel will send and crc-sync will accept.
 *
 * crc-sync's `decodeJWT` base64-decodes the payload and never verifies the
 * signature, so any well-formed three-part token authenticates. That is what
 * makes this harness possible without a Casdoor round trip — and it is worth
 * knowing as a property of the service rather than a trick of the tests. If
 * signature verification is ever added, this helper is the one place to fix.
 */
function fakeToken(name = 'e2e-controller', seconds = 3600) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    sub: name, name, exp: Math.floor(Date.now() / 1000) + seconds,
  })}.e2e`;
}

/**
 * Opens the panel, authenticated and connected, with the given Positions held, and one map of the type `map` in place of the ones the
 * Positions brought (docs/adr/0201); `map: null` leaves those.
 *
 * The token is seeded through addInitScript so it is present BEFORE any script
 * on the page runs — set it afterwards and the first connection attempt has
 * already gone out unauthenticated, which fails in a way that looks like a
 * server problem.
 */
async function openPanel(page, { signedOn = ['OPS'], facilityId = 'INCIRLIK', controller = 'e2e-controller', map = 'TACTICAL' } = {}) {
  const consoleErrors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));

  await page.addInitScript(([key, token]) => {
    try { localStorage.setItem(key, token); } catch (_) { /* private mode */ }
  }, ['crc-desktop-sync-token', fakeToken(controller)]);

  await page.goto('/');
  // The page's modules are imported once boot has run (helpers/modules.js). `dock` is only set when app.js runs
  // initDock(), a moment later (the first-test race, S-L1b finding), so wait for the dockview instance too.
  await installAppModules(page);
  await page.waitForFunction(() => crc.dock.dock !== null);
  await page.waitForFunction(() => typeof crc.ws.sendEfspSetPositions === 'function');
  await page.evaluate(([f, h]) => crc.ws.sendEfspSetPositions(f, h), [facilityId, signedOn]);
  // The SERVER's ack (getAckedPositions), not the client's own optimistic claim, is what makes the Positions held
  // server-side; until it lands every op is refused as NOT_HOLDING_POSITION and a spec fails for a reason that has
  // nothing to do with what it is testing.
  await page.waitForFunction(
    ([f, h]) => { const a = crc.ws.getAckedPositions ? crc.ws.getAckedPositions(f) : []; return a.length === h.length && h.every(p => a.includes(p)); },
    [facilityId, signedOn],
  );
  if (map) {
    await page.waitForFunction(() => crc.topology.hasTopology() && crc.dock.openMaps().maps.length > 0);
    await page.evaluate((type) => { const old = crc.dock.openMaps().maps; old.forEach(m => crc.dock.closeMap(m.id)); crc.dock.addMap({ type }); }, map);
  }
  return { consoleErrors };
}

module.exports = { fakeToken, openPanel };
