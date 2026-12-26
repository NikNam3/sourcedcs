// The aircraft at a ship, a record beside the flight record (docs/adr/0220): made, tied to a flight, ended, undone, saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { shipKit, shipMembers, twoShips, SHIP } from './helpers/ship-kit.mjs';
import { storeKit, directoryOf } from './helpers/flight-store-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { newFlight, writeRecord, readRecord } = require('../src/flight/record.js');
const { undo } = require('../src/flight/engine/undo.js');
const { shipAircraftOf, shipAircraftOfFlight, flightOfShipAircraft } = require('../src/flight/ship-aircraft/reads.js');

const HANDLER = 'CV_HANDLER';
const by = (hat, rest) => ({ source: 'controller', hat, sessionHats: [hat], ...rest });
const make = (k, spec, hat = HANDLER) => k.apply(by(hat, { shipAircraft: { ship: SHIP, ...spec } }));
const link = (k, subjectId, changes, hat = HANDLER) => k.apply(by(hat, { link: { subjectId, ...changes } }));
const end = (k, subjectId, reason, source = 'world') => k.apply(source === 'world' ? { source, end: { subjectId, reason } } : by(HANDLER, { end: { subjectId, reason } }));
const idOf = (out) => { assert.ok(out.item, JSON.stringify(out)); return out.item.cause.subjectId; };

/** Puts flights into the kit's world: `{ f901: airborne? }`. */
function fly(k, flights) {
  const made = Object.entries(flights).map(([id, airborne], i) => [id, newFlight({ id, callsign: `DAGGER${i + 1}1`, rules: 'IFR', init: { surface: { airborne } } })]);
  k.setWorld({ ...k.world(), flights: { ...k.world().flights, ...Object.fromEntries(made) } });
}

test('made with what is known, written and read back', () => {
  const k = shipKit();
  const id = idOf(make(k, { side: '405', type: 'FA-18C_hornet' }));
  const record = k.world().shipAircraft[id];
  assert.deepEqual({ ...record, facts: {} }, { kind: 'shipAircraft', id, ship: SHIP, side: '405', type: 'FA-18C_hornet', unit: null, flightId: null,
    life: { state: 'ACTIVE' }, facts: {} });
  assert.deepEqual(readRecord(JSON.parse(JSON.stringify(writeRecord(record)))), record);
  assert.match(readRecord({ ...writeRecord(record), callsign: 'X' }).error, /callsign/);
  assert.match(readRecord({ ...writeRecord(record), unit: '7' }).error, /unit/);
});

test('refused: no such ship, no such flight, a wrong value, a Position that does not work her', () => {
  const k = shipKit({ files: twoShips() });
  const code = (out) => out.refusal;
  assert.equal(code(make(k, { ship: 'CVN99' })), 'UNKNOWN_SUBJECT');
  assert.equal(code(make(k, { flightId: 'f9' })), 'UNKNOWN_SUBJECT');
  assert.equal(code(make(k, { flightId: SHIP })), 'UNKNOWN_SUBJECT');
  assert.equal(code(make(k, { side: 405 })), 'BAD_ARGS');
  assert.equal(code(make(k, { callsign: 'X' })), 'BAD_ARGS');
  assert.equal(code(make(k, {}, 'CV_DEP')), 'NOT_WRITER');
  const other = make(k, {}, 'CV_HANDLER_71');
  assert.equal(other.refusal, 'NOT_WRITER');
  assert.ok(other.candidates.includes(HANDLER) && other.candidates.every(p => !p.endsWith('_71')));
  assert.equal(code(k.apply({ source: 'pilot', shipAircraft: { ship: SHIP } })), 'BAD_ARGS');
});

test('one for each DCS unit, one for each side number at a ship', () => {
  const k = shipKit({ files: twoShips() });
  const first = idOf(make(k, { side: '405', unit: 12 }));
  assert.deepEqual([make(k, { side: '405' }).refusal, make(k, { unit: 12 }).heldBy], ['SHIP_AIRCRAFT_EXISTS', first]);
  idOf(make(k, { ship: 'CVN71', side: '405' }, 'CV_HANDLER_71'));
  const second = idOf(make(k, { side: '406' }));
  assert.equal(link(k, second, { side: '405' }).refusal, 'SHIP_AIRCRAFT_EXISTS');
  idOf(end(k, first, 'GONE'));
  idOf(link(k, second, { side: '405', unit: 12 }));
  assert.deepEqual(shipAircraftOf(k.world(), SHIP).map(a => a.id), [second]);
});

test('its flight is over: gone in the air, without a flight on deck; and the flight goes on when it is over', () => {
  const k = shipKit();
  fly(k, { f901: true, f902: false, f903: true });
  const [up, deck, down] = [['f901', '401'], ['f902', '402'], ['f903', '403']].map(([flightId, side]) => idOf(make(k, { flightId, side })));
  for (const f of ['f901', 'f902']) idOf(end(k, f, 'NO_PARTY'));
  assert.deepEqual(k.world().shipAircraft[up].life, { state: 'ENDED', reason: 'GONE' });
  assert.deepEqual([k.world().shipAircraft[deck].life.state, k.world().shipAircraft[deck].flightId], ['ACTIVE', null]);
  idOf(end(k, down, 'GONE'));
  assert.equal(k.world().flights.f903.life.state, 'ACTIVE');
  assert.equal(link(k, down, { side: '9' }).refusal, 'SUBJECT_ENDED');
  assert.equal(end(k, deck, 'ABOARD', 'controller').refusal, 'BAD_ARGS');
});

test('a formation: every one flies as the lead, and after a split as its own flight again', () => {
  const k = shipKit();
  fly(k, { f901: true, f902: true });
  const lead = idOf(make(k, { flightId: 'f901', side: '401' }));
  const wing = idOf(make(k, { flightId: 'f902', side: '402' }));
  const world = k.world();
  k.setWorld({ ...world, flights: { ...world.flights, f902: { ...world.flights.f902, life: { state: 'ENDED', reason: 'JOINED', lead: 'f901' } } } });
  assert.equal(flightOfShipAircraft(k.world(), wing).id, 'f901');
  assert.deepEqual(shipAircraftOfFlight(k.world(), 'f901').map(a => a.id), [lead, wing]);
  idOf(link(k, wing, { side: '412' }));   // its number is corrected while it flies as the lead
  const { runDerived } = require('../src/flight/engine/derive.js');
  const { draftOf } = require('../src/flight/engine/world.js');
  const f = k.world().flights.f902;
  const member = { flightId: 'f902', callsign: f.callsign, aircraft: f.aircraft, beacon: f.beacon, bindings: f.bindings };
  const ctx = { ...k.ctx(), nextId: () => 'f903' };
  const out = runDerived(draftOf(k.world()), [{ row: '20', create: { from: 'f901', members: [member] } }], { ctx, top: { source: 'world' }, effectsOf: () => [] }, 0);
  assert.equal(flightOfShipAircraft(out.world, wing).id, 'f903');
  assert.equal(flightOfShipAircraft(out.world, lead).id, 'f901');
});

test('undo: the making takes it away, the tie goes back, and not over what came since', () => {
  const k = shipKit();
  fly(k, { f901: false });
  const back = (item, hat = HANDLER) => { const out = undo(k.world(), item, hat, k.ctx()); if (out.world) k.setWorld(out.world); return out.refusal ?? 'ok'; };
  const made = make(k, { side: '405' });
  const id = idOf(made);
  const tied = link(k, id, { flightId: 'f901' });
  assert.equal(back(made.item), 'UNDO_SUPERSEDED');
  assert.equal(back(tied.item), 'ok');
  assert.equal(k.world().shipAircraft[id].flightId, null);
  const dropped = end(k, id, 'DROPPED', 'controller');
  const again = idOf(make(k, { side: '405' }));
  assert.equal(back(dropped.item), 'UNDO_SUPERSEDED');
  idOf(end(k, again, 'GONE'));
  assert.equal(back(dropped.item), 'ok');
  assert.equal(k.world().shipAircraft[id].life.state, 'ACTIVE');
});

test('undo: never back to a flight that is over', () => {
  const k = shipKit();
  const back = (item) => { const out = undo(k.world(), item, item.hat, k.ctx()); if (out.world) k.setWorld(out.world); return out.refusal ?? 'ok'; };
  const f = k.fly('DAGGER11', {});
  const id = k.jet({});
  k.type(HANDLER, id, 'LINK DAGGER11');
  const untied = k.type('CV_PRIFLY', id, 'X LINK');
  const { [f]: gone, ...flights } = k.world().flights;
  k.setWorld({ ...k.world(), flights });
  assert.equal(back(untied.item), 'UNDO_SUPERSEDED', 'it left the world: the file would not be read again');
  k.setWorld({ ...k.world(), flights: { ...flights, [f]: gone } });
  assert.equal(back(untied.item), 'ok');
  k.event(id, 'recovery', 'seen');
  const away = k.type('CV_PRIFLY', id, 'BINGO');
  k.apply({ source: 'world', end: { subjectId: f, reason: 'NO_PARTY' } });
  assert.equal(back(away.item), 'UNDO_SUPERSEDED');
});

test('on the store: kept over a restart, undone, gone with the mission, and in its archive', () => {
  const directory = directoryOf(['carrier']);
  const s = storeKit({ directory, now: 0 });
  const boot = () => s.make({ lookupsFor: () => fixtureLookups(shipMembers(directory, () => 'STEADY')) });
  let store = boot();
  const out = store.apply(by(HANDLER, { shipAircraft: { ship: SHIP, side: '405' } }));
  assert.ok(out.ok, JSON.stringify(out));
  const id = out.item.cause.subjectId;
  const kept = store.world().shipAircraft;
  store = boot();
  assert.deepEqual(store.world().shipAircraft, kept);
  assert.ok(store.apply(by(HANDLER, { link: { subjectId: id, side: '406' } })).ok);
  assert.ok(store.undo(HANDLER, [HANDLER], id).ok);
  assert.equal(store.world().shipAircraft[id].side, '405');
  store.resetForMission('M2');
  assert.deepEqual(store.world().shipAircraft, {});
  assert.deepEqual(s.logs, []);
  const [archive] = fs.readdirSync(path.join(s.dir, 'flight-archive')).filter(f => f.endsWith('.json'));
  const { records } = JSON.parse(fs.readFileSync(path.join(path.join(s.dir, 'flight-archive'), archive), 'utf8'));
  assert.deepEqual(records.map(r => [r.id, r.life.reason]), [[id, 'MISSION_RESET']]);
});

test('on the store: one that is over leaves the world after its undo; a file that does not fit stops the start', () => {
  const directory = directoryOf(['carrier']);
  const s = storeKit({ directory, now: 0 });
  const boot = () => s.make({ lookupsFor: () => fixtureLookups(shipMembers(directory, () => 'STEADY')) });
  const store = boot();
  const add = (side) => store.apply(by(HANDLER, { shipAircraft: { ship: SHIP, side } })).item.cause.subjectId;
  const [gone, stays] = [add('1'), add('2')];
  assert.ok(store.apply({ source: 'world', end: { subjectId: gone, reason: 'ABOARD' } }).ok);
  s.t.wall += 16 * 60_000;
  assert.ok(store.apply(by(HANDLER, { link: { subjectId: stays, side: '3' } })).ok);
  assert.deepEqual(Object.keys(store.world().shipAircraft), [stays]);
  const file = path.join(s.dir, 'flight-world.json');
  const good = JSON.parse(fs.readFileSync(file, 'utf8'));
  const broken = (patch) => fs.writeFileSync(file, JSON.stringify({ ...good, records: good.records.map(r => (r.id === stays ? { ...r, ...patch } : r)) }));
  for (const [patch, reason] of [[{ ship: 'CVN99' }, /CVN99/], [{ flightId: 'f77' }, /f77/], [{ id: 'x1' }, /sa<n>/], [{ extra: 1 }, /extra/]]) {
    broken(patch);
    assert.throws(boot, reason);
  }
  fs.writeFileSync(file, JSON.stringify({ ...good, items: [], undoFloors: {}, records: good.records.filter(r => r.kind !== 'shipAircraft') }));
  assert.deepEqual(boot().world().shipAircraft, {});
});
