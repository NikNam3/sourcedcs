import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { airspaceFile } from './helpers/airspace-file.mjs';

// Stereo-route sorties (§9.10, docs/adr/0050) — a squadron jet filed by
// short name, walked from the phone call to the handoff. The standing-release
// envelope these once fed is gone (docs/adr/0174: the per-runway release switch
// is the standing release).

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'efsp-stereo-scn-'));
for (const [k, v] of Object.entries({
  CRCSYNC_EFSP_FACILITY_DIR: 'facilities',
  CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH: 'board.json',
  CRCSYNC_EFSP_MUTATION_LOG_PATH: 'mutations.jsonl',
  CRCSYNC_EFSP_AIRSPACES_PATH: 'airspaces.json',
  CRCSYNC_EFSP_STEREO_ROUTES_PATH: 'stereo-routes.json',
})) process.env[k] = path.join(tmpDir, v);
fs.writeFileSync(process.env.CRCSYNC_EFSP_AIRSPACES_PATH, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));

// This fixture doubles as the worked example of the config shape, the same
// way efsp-airspaces.json's own fixture does — the shipped table is empty
// (see stereo-routes.js's header for why), so a reader looking for "what
// does one of these look like" ends up here or in the usage guide.
const PACK_1_ROUTE = 'LTAG DCT ADANA DCT TOROS DCT LTAG';
const PACK_2_ROUTE = 'LTAG DCT KONYA DCT LTAG';
fs.writeFileSync(process.env.CRCSYNC_EFSP_STEREO_ROUTES_PATH, JSON.stringify([
  {
    name: 'PACK 1',
    description: 'north MOA and recover',
    departureAirport: 'LTAG',
    destinationAirport: 'LTAG',
    route: PACK_1_ROUTE,
    requestedAltitude: '250',
  },
  {
    name: 'PACK 2',
    description: 'south range',
    departureAirport: 'LTAG',
    destinationAirport: 'LTAG',
    route: PACK_2_ROUTE,
    requestedAltitude: '180',
  },
  { name: 'PACK 9', route: 'LTAG DCT RETIRED', active: false },
]));

const facilityConfig = (await import('../src/efsp/facility-config.js')).createFacilityConfig();
const stereoRoutes = (await import('../src/efsp/stereo-routes.js')).createStereoRoutes();

const { createEfsp } = await import('../src/efsp/index.js');
const { crew, mustAct, act, jumpTo, advance } = await import('./helpers/efsp-scenario.mjs');

const ATC = { OPS: 'INCIRLIK', CD: 'INCIRLIK', GC: 'INCIRLIK', LC: 'INCIRLIK', AP: 'INCIRLIK' };

function fileStereo(efsp, c, callsign, stereoRouteName) {
  return act(efsp, c.OPS, 'OPS', null, {
    kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { callsign, stereoRouteName },
  });
}

function flightDataOf(efsp, strip) { return efsp.flightDataStore.getFlightData(strip.flightDataId); }

// ── 1. the acceptance criterion, walked ──────────────────────────────────

test('SCENARIO a squadron jet files PACK 1 by phone and flies it', async () => {
  // WP6's acceptance criterion, verbatim: "A stereo route filed by short
  // name produces a complete flight data." OPS is given a callsign and four
  // characters of route name and nothing else — which is exactly §9.10's
  // "a filing path that does not require a full flight-plan form."
  const efsp = createEfsp({ facilityConfig, stereoRoutes });
  const c = crew(efsp, ATC);

  const ack = fileStereo(efsp, c, 'PACK11', 'PACK1');
  assert.equal(ack.ok, true, JSON.stringify(ack));
  let strip = ack.strip;

  const flightData = flightDataOf(efsp, strip);
  assert.equal(flightData.filed.route, PACK_1_ROUTE);
  assert.equal(flightData.filed.requestedAltitude, '250');
  assert.equal(flightData.filed.departureAirport, 'LTAG');
  assert.equal(flightData.filed.destinationAirport, 'LTAG');
  assert.equal(flightData.filed.remarks, '', 'a stereo route sets no remarks (H138 U4)');
  // The canonical spelling, not the `PACK1` that was typed.
  assert.equal(flightData.filed.stereoRouteName, 'PACK 1');

  // And then it is an entirely ordinary Strip: nothing downstream knows or
  // cares that the flight data came out of a table rather than off a form.
  strip = await advance(efsp, c.OPS, 'OPS', strip);      // -> PENDING_CLEARANCE at CD
  assert.equal(strip.state, 'PENDING_CLEARANCE');
  strip = await advance(efsp, c.CD, 'CD', strip);        // -> CLEARED
  assert.equal(strip.state, 'CLEARED');
  strip = await advance(efsp, c.CD, 'CD', strip);        // -> READY at GC
  assert.equal(strip.state, 'READY');
  assert.equal(strip.ownerPositionId, 'GC');
  // The stereo name survives the whole walk — it is filed intent, and filed
  // intent does not change because a flight taxied.
  assert.equal(flightDataOf(efsp, strip).filed.stereoRouteName, 'PACK 1');
});

// ── 2. a made-up name never reaches the Board ─────────────────────────────

test('SCENARIO a stereo name a client made up is refused server-side', () => {
  const efsp = createEfsp({ facilityConfig, stereoRoutes });
  const c = crew(efsp, ATC);
  // The name is resolved server-side against the table.
  const forged = fileStereo(efsp, c, 'PACK24', 'PACK 1 BUT NOT REALLY');
  assert.equal(forged.ok, false);
  assert.equal(forged.reason, 'VALIDATION_ERROR');
  assert.match(forged.detail, /is not a configured stereo route/);
});

// ── 3. refusals cost nothing ─────────────────────────────────────────────

test('SCENARIO a mistyped stereo name creates no Strip and burns no beacon code', () => {
  const efsp = createEfsp({ facilityConfig, stereoRoutes });
  const c = crew(efsp, ATC);
  const before = efsp.boardStoreFor('INCIRLIK').getAll().length;

  const typo = fileStereo(efsp, c, 'PACK31', 'PACK99');
  assert.equal(typo.ok, false);
  assert.match(typo.detail, /PACK99 is not a configured stereo route/);

  const retired = fileStereo(efsp, c, 'PACK32', 'pack 9');
  assert.equal(retired.ok, false);
  // Its own message — a retired route is a different mistake from a typo,
  // and telling a controller "no such route" about one the squadron used
  // last month would send them hunting for a spelling error.
  assert.match(retired.detail, /PACK 9 is not an active stereo route/);

  assert.equal(efsp.boardStoreFor('INCIRLIK').getAll().length, before, 'no Strip was created');

  // The code pool is untouched: the next real filing gets the code it would
  // have got with no refusals in between.
  const ok = fileStereo(efsp, c, 'PACK33', 'PACK1');
  assert.equal(ok.ok, true);
  assert.ok(flightDataOf(efsp, ok.strip).identity.beaconAssigned);
});

// ── 4. deactivation is not retroactive ───────────────────────────────────

test('SCENARIO retiring a stereo route stops new filings and leaves the flight already on it alone', async () => {
  const efsp = createEfsp({ facilityConfig, stereoRoutes });
  const c = crew(efsp, ATC);

  let airborne = fileStereo(efsp, c, 'PACK41', 'PACK1').strip;
  airborne = await advance(efsp, c.OPS, 'OPS', airborne);

  // The squadron retires PACK 1 mid-session (a file edit plus a restart in
  // production; setStereoRoutes here is the same code path).
  const table = stereoRoutes.getStereoRoutes().map(r => (r.name === 'PACK 1' ? { ...r, active: false } : r));
  assert.deepEqual(stereoRoutes.setStereoRoutes(table), { ok: true });

  try {
    // The flight already on it is untouched — it is still flying the route it
    // was cleared for, and rewriting history under a taxiing aircraft would
    // be the defect, not the fix.
    const flightData = flightDataOf(efsp, airborne);
    assert.equal(flightData.filed.stereoRouteName, 'PACK 1');
    assert.equal(flightData.filed.route, PACK_1_ROUTE);

    // A new filing is refused.
    const late = fileStereo(efsp, c, 'PACK42', 'PACK1');
    assert.equal(late.ok, false);
    assert.match(late.detail, /is not an active stereo route/);
  } finally {
    // Shared module state — hand it back however this test exits, or every
    // test after it in this file is running against a retired PACK 1.
    stereoRoutes.setStereoRoutes(stereoRoutes.getStereoRoutes().map(r => (r.name === 'PACK 1' ? { ...r, active: true } : r)));
  }
});

// ── 5. a local name never crosses the boundary ───────────────────────────

test('SCENARIO a stereo name is local symbology and never leaves as the route (§8.3 rule 5)', async () => {
  // Guide §8.3 rule 5: "Local symbology defined in configuration MUST be
  // marked local-only and MUST NOT appear in any inter-facility message."
  // Expansion happens once, at filing, so what CENTER receives is the route
  // — trivially true given one flight data serves both Facilities, and asserted
  // anyway because it is the kind of property that stops being true the
  // moment somebody decides to "save bandwidth" by sending the short name.
  const efsp = createEfsp({ facilityConfig, stereoRoutes });
  const c = crew(efsp, { ...ATC, CTR: 'CENTER' });

  let strip = fileStereo(efsp, c, 'PACK51', 'PACK1').strip;
  strip = jumpTo(efsp, c.OPS, 'OPS', strip, 'HANDED_OFF');
  strip = mustAct(efsp, c.OPS, 'OPS', strip, {
    kind: 'TransferStrip', toPositionId: 'AP', bayId: 'ap-departures', rackId: 'main',
  });
  const appStrip = mustAct(efsp, c.AP, 'AP', strip, {
    kind: 'HANDOFF', action: 'PROPOSE', toFacilityId: 'CENTER', toPositionId: 'CTR',
  });
  const replica = efsp.boardStoreFor('CENTER').getStrip(appStrip.coordination.peerStripId);
  const accepted = mustAct(efsp, c.CTR, 'CTR', replica, { kind: 'HANDOFF', action: 'ACCEPT' });

  const centerFlightData = efsp.flightDataStore.getFlightData(accepted.flightDataId);
  assert.equal(centerFlightData.filed.route, PACK_1_ROUTE, 'CENTER sees the expanded route');
  // CENTER's Block Map has no 9F at all, so the name is not renderable
  // there even though it rides along on the shared flight data.
  const blockMap = await import('../src/efsp/block-map.js');
  assert.equal(blockMap.resolveBlockTarget('ARRIVAL', '9F'), null);
});

// ── 6. switching and cancelling on a live Strip ──────────────────────────

test('SCENARIO "request change to PACK 2" on a taxiing flight keeps its squawk and its Strip', async () => {
  // The case that sent Block 9F from read-only to writable. Both of the old
  // remedies were bad: hand-editing the route dropped the label, left PACK 1's
  // altitude behind; dropping
  // and re-filing minted a new beacon code for an aircraft already squawking.
  const efsp = createEfsp({ facilityConfig, stereoRoutes });
  const c = crew(efsp, ATC);

  let strip = fileStereo(efsp, c, 'PACK61', 'PACK1').strip;
  const squawk = flightDataOf(efsp, strip).identity.beaconAssigned;
  const cid = strip.cid;
  strip = await advance(efsp, c.OPS, 'OPS', strip);        // -> PENDING_CLEARANCE at CD
  mustAct(efsp, c.CD, 'CD', strip, { kind: 'SetBlock', blockId: '9E', value: 'PPR 1420' });
  strip = efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId);

  mustAct(efsp, c.CD, 'CD', strip, { kind: 'SetBlock', blockId: '9F', value: 'pack2' });

  const flightData = flightDataOf(efsp, strip);
  assert.equal(flightData.filed.stereoRouteName, 'PACK 2');
  assert.equal(flightData.filed.route, PACK_2_ROUTE);
  assert.equal(flightData.filed.requestedAltitude, '180', 'the new route\'s altitude came with it');
  assert.equal(flightData.identity.beaconAssigned, squawk, 'the pilot keeps the squawk they were given');
  assert.equal(efsp.boardStoreFor('INCIRLIK').getStrip(strip.stripId).cid, cid);
  assert.equal(flightData.filed.remarks, 'PPR 1420', 'controller free text survives a re-file');
});

test('SCENARIO "request PACK 1" from a flight that filed a plain route the normal way', async () => {
  // The other direction, and probably the more common one: the Strip already
  // exists from a DD1801 or a hand entry, and the pilot asks for the standard
  // route on first contact. Before 9F was writable there was no way to record
  // that at all.
  const efsp = createEfsp({ facilityConfig, stereoRoutes });
  const c = crew(efsp, ATC);

  let strip = mustAct(efsp, c.OPS, 'OPS', null, {
    kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { callsign: 'PACK63', route: 'LTAG DCT WHATEVER', requestedAltitude: '100', departureAirport: 'LTAG' },
  });
  assert.equal(flightDataOf(efsp, strip).filed.stereoRouteName, '');

  // Still OPS-owned at PROPOSED — §4.4 rule 2 makes every op owner-only.
  mustAct(efsp, c.OPS, 'OPS', strip, { kind: 'SetBlock', blockId: '9F', value: 'PACK1' });
  const flightData = flightDataOf(efsp, strip);
  assert.equal(flightData.filed.stereoRouteName, 'PACK 1');
  assert.equal(flightData.filed.route, PACK_1_ROUTE);
  assert.equal(flightData.filed.requestedAltitude, '250');
});

test('SCENARIO cancelling a stereo un-labels the flight but leaves it a route to fly', async () => {
  const efsp = createEfsp({ facilityConfig, stereoRoutes });
  const c = crew(efsp, ATC);
  const strip = fileStereo(efsp, c, 'PACK64', 'PACK1').strip;

  mustAct(efsp, c.OPS, 'OPS', strip, { kind: 'SetBlock', blockId: '9F', value: '' });
  const flightData = flightDataOf(efsp, strip);
  assert.equal(flightData.filed.stereoRouteName, '');
  assert.equal(flightData.filed.route, PACK_1_ROUTE, 'un-labelling must never blank a route mid-taxi');
});

test('SCENARIO a mistyped re-file on a live Strip changes nothing at all', () => {
  const efsp = createEfsp({ facilityConfig, stereoRoutes });
  const c = crew(efsp, ATC);
  const strip = fileStereo(efsp, c, 'PACK65', 'PACK1').strip;
  const before = JSON.stringify(flightDataOf(efsp, strip));

  const refused = act(efsp, c.OPS, 'OPS', strip, { kind: 'SetBlock', blockId: '9F', value: 'PACK77' });
  assert.equal(refused.ok, false);
  assert.match(refused.detail, /PACK77 is not a configured stereo route/);
  assert.equal(JSON.stringify(flightDataOf(efsp, strip)), before);
});
