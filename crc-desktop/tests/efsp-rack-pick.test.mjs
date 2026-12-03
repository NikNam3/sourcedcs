// The Rack a client CreateStrip / MoveStrip / TransferStrip names (human ruling 2026-12-03): one the target Bay has, read
// from the snapshot's Bay descriptors. The Bay's only Rack; of several, the one the UI gives (the Rack dropped on); never
// the first of several with nothing to say which. Since slice 6 the server refuses a Rack the Bay lacks.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './helpers/client-env.mjs';
import { shippedBays, shippedPositionIds } from './helpers/server-config.mjs';
import { shippedTopology } from './helpers/topology-fixture.mjs';

const { pickRack, tabDropRack } = await import('../app/public/js/panels/efsp/rack-pick.js');
const { setFacilityTopology } = await import('../app/public/js/panels/efsp/facility-topology.js');
setFacilityTopology(shippedTopology());
const { createStripOriginsFor } = await import('../app/public/js/panels/efsp/panel/create-strip-origins.js');
const { finalHandoffOp } = await import('../app/public/js/panels/efsp/sfa-state.js');
const { applyEfspSnapshot } = await import('../app/public/js/panels/efsp/efsp-state.js');
const { _tabDropRackFor, _handBackBayFor } = await import('../app/public/js/panels/efsp/bay/dispatch.js');

const RUNWAY_QUEUE = { bayId: 'q', rackIds: ['rwy-05', 'rwy-23'] };

test('pickRack: the Rack the UI names when the Bay has it, else the only Rack, else a refusal naming the Racks', () => {
  assert.deepEqual(pickRack({ bayId: 'b', rackIds: ['main'] }), { rackId: 'main' });
  assert.deepEqual(pickRack({ bayId: 'b', rackIds: ['x'] }, 'gone'), { rackId: 'x' }, 'a stale context falls back to the only Rack');
  assert.deepEqual(pickRack(RUNWAY_QUEUE, 'rwy-23'), { rackId: 'rwy-23' });
  const several = pickRack(RUNWAY_QUEUE);
  assert.equal(several.rackId, undefined, 'never the first of several');
  assert.deepEqual(several.choices, ['rwy-05', 'rwy-23']);
  assert.match(several.refused, /q has Racks rwy-05, rwy-23/);
  assert.equal(pickRack(RUNWAY_QUEUE, 'rwy-99').rackId, undefined, 'a context the Bay lacks is no pick');
  assert.match(pickRack({ bayId: 'b', rackIds: [] }).refused, /b has no Rack/);
  assert.match(pickRack(null).refused, /no Rack/);
});

test('every shipped create origin names its Bay\'s own Rack (main, as before), and no origin is lost', () => {
  const bays = shippedBays();
  let n = 0;
  for (const positionId of shippedPositionIds()) {
    for (const o of createStripOriginsFor(positionId, bays)) {
      const bay = bays.find(b => b.bayId === o.bayId);
      assert.deepEqual(bay.rackIds, [o.rackId], `${positionId} ${o.label}`);
      assert.equal(o.rackId, 'main', `${positionId} ${o.label}: the shipped files keep every create origin on Rack main`);
      n++;
    }
  }
  assert.ok(n >= 10, `the shipped origins were read (${n})`);
});

test('an origin Bay of several Racks is not offered: a create has no Rack to drop on', () => {
  const bays = shippedBays().map(b => (b.bayId === 'ops-proposed' ? { ...b, rackIds: ['a', 'b'] } : b));
  assert.deepEqual(createStripOriginsFor('OPS', bays), []);
  assert.equal(createStripOriginsFor('OPS', shippedBays()).length, 1);
});

test('Hand off to PAR: the final Bay\'s only Rack; a final Bay of several Racks is not offered', () => {
  const bays = shippedBays();
  assert.equal(finalHandoffOp(bays, 'INCIRLIK').rackId, 'main');
  const split = bays.map(b => (b.bayId === 'par-final' ? { ...b, rackIds: ['l', 'r'] } : b));
  assert.equal(finalHandoffOp(split, 'INCIRLIK'), null);
});

const RUNWAYS = { facilityId: 'INCIRLIK', activeRunway: '23', runways: [{ runwayId: '05/23', ends: ['05', '23'], rackIds: { '05': 'rwy-05', '23': 'rwy-23' } }] };

test('a drop on a tab lands in the Bay\'s only Rack; into a runway queue or the SFA frequencies the server places it', () => {
  applyEfspSnapshot({ strips: [], flightDataList: [], positions: [], bays: shippedBays(), runwayStatuses: [RUNWAYS] });
  assert.deepEqual(_tabDropRackFor('ops-proposed'), { rackId: 'main' });
  assert.deepEqual(_tabDropRackFor(shippedBays().find(b => b.bayId === 'gc-taxi-out')), { rackId: 'main' });
  // Human ruling 2026-12-03, option b: no Rack named, the server's rule (crc-sync board/rule-rack.js) places it or refuses.
  assert.deepEqual(_tabDropRackFor('lc-runway-queue'), { byRule: true });
  assert.deepEqual(_tabDropRackFor('ap-sfa'), { byRule: true });
  assert.equal(_tabDropRackFor('no-such-bay').rackId, undefined, 'an unknown Bay names no Rack');
  assert.equal(_tabDropRackFor('no-such-bay').byRule, undefined, 'and is not the server\'s to place');
});

test('a tab drop into a Bay of several Racks with no rule is still refused here, naming the Racks', () => {
  const bays = shippedBays().map(b => (b.bayId === 'ops-proposed' ? { ...b, rackIds: ['a', 'b'] } : b));
  applyEfspSnapshot({ strips: [], flightDataList: [], positions: [], bays, runwayStatuses: [RUNWAYS] });
  const got = _tabDropRackFor('ops-proposed');
  assert.equal(got.byRule, undefined);
  assert.deepEqual(got.choices, ['a', 'b']);
  // A runway queue whose Facility has no runway status on the client has no rule to name either.
  applyEfspSnapshot({ strips: [], flightDataList: [], positions: [], bays: shippedBays(), runwayStatuses: [] });
  assert.deepEqual(_tabDropRackFor('lc-runway-queue').choices, ['rwy-05', 'rwy-23']);
});

test('tabDropRack: the only Rack, the server\'s rule on an SFA Bay or a Bay of runway Racks, else pickRack\'s refusal', () => {
  assert.deepEqual(tabDropRack({ bayId: 'b', rackIds: ['main'] }, new Set()), { rackId: 'main' });
  assert.deepEqual(tabDropRack({ bayId: 's', rackIds: ['f1', 'f2'], view: 'sfa-freqs' }, new Set()), { byRule: true });
  assert.deepEqual(tabDropRack(RUNWAY_QUEUE, new Set(['rwy-05', 'rwy-23'])), { byRule: true });
  assert.match(tabDropRack(RUNWAY_QUEUE, new Set()).refused, /q has Racks rwy-05, rwy-23/);
  assert.match(tabDropRack(null, new Set()).refused, /no Rack/);
});

test('a hand-back names the receiving Bay\'s only Rack, and offers none into a Bay of several', () => {
  const strip = { stripId: 's', facilityId: 'TACTICAL', state: 'TASKED', ownerPositionId: 'AIC' };
  applyEfspSnapshot({ strips: [], flightDataList: [], positions: [], bays: shippedBays() });
  assert.deepEqual(_handBackBayFor(strip, 'TAC_C2'), { bayId: 'tac-c2-tasked', rackId: 'main' });
  applyEfspSnapshot({ strips: [], flightDataList: [], positions: [],
    bays: shippedBays().map(b => (b.bayId === 'tac-c2-tasked' ? { ...b, rackIds: ['a', 'b'] } : b)) });
  assert.equal(_handBackBayFor(strip, 'TAC_C2'), null);
});

// Code lines only: a comment may still say what a shipped Bay's Rack is called.
const EFSP = path.join(path.dirname(fileURLToPath(import.meta.url)), '../app/public/js/panels/efsp');
const jsUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? jsUnder(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));

test('no Rack id is written into the client: no quoted main in panels/efsp/**', () => {
  const hits = [];
  for (const file of jsUnder(EFSP)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      const code = line.replace(/\s\/\/.*$/, '');
      if (/(['"`])main\1/.test(code)) hits.push(`${path.relative(EFSP, file)}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(hits, [], 'name a Rack the Bay has (rack-pick.js), never a literal');
});
