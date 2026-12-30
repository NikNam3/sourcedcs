// What a session on every Position of the test's ship is sent, from the real store, steering, tanker and measuring over a fake DCS: the
// flight snapshot's tables and the ship picture. The client's tests draw its panels from it (crc-desktop/tests/fixtures/ship.json).
//   node --import ./tests/helpers/isolate-state.mjs tests/helpers/ship-fixture.mjs     in crc-sync/: writes that file anew
//   shipSession() -> { now, snapshot, picture, decks }     tests/ship-fixture.test.mjs asks whether the file still has the shape
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { tankerKit, SHIP } from './tanker-kit.mjs';
import { shipMembers, STEERING } from './ship-kit.mjs';
import { fixtureLookups } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { sessionView } = require('../../src/flight-runtime/wire/session-view.js');
const { wireTopology } = require('../../src/facility/wire-topology.js');
const { createShipPicture } = require('../../src/flight-runtime/ships/picture.js');
const { createCameBack } = require('../../src/flight-runtime/ships/came-back.js');
const { deckAir } = require('../../src/ship/measured/deck-air.js');

export const FILE = path.join(import.meta.dirname, '../../../crc-desktop/tests/fixtures/ship.json');
const HATS = ['CV_BRIDGE', 'CV_DEP', 'CV_HANDLER', 'CV_MARSHAL', 'CV_PRIFLY', 'CV_STRIKE', 'CV_APP_A', 'CV_APP_B'];
const FIELDS = { LTAG: { lat: 37.002, lon: 35.426 }, LCRA: { lat: 34.59, lon: 32.988 } };
const EAST = 5; // the variation of this sea

/** An event under way: 405 coming down, 406 up and waiting, 407 and 410 on the launch list for the next launch, the tanker up. */
async function scene() {
  const k = tankerKit({ deckPlan: {} }).start();
  for (const [i, name] of Object.values(STEERING.escorts).entries()) k.dcs.add(name, { ...k.her(), lat: k.her().lat + 0.05 * (i + 1) });
  k.cameBack = createCameBack({ store: k.store, clock: { now: () => k.t.now } });
  await k.sec(5); // the escorts have taken the nearest stations; the scene is of the file's
  k.bridge('shipOrder', 'form', { name: Object.keys(STEERING.formations)[0] });
  await k.up({ inMin: 40 });
  k.bridge('airPlan', 'add', { kind: 'LAUNCH', startAt: k.t.now + 90 * 60_000, event: 2 });
  await k.min(22);
  const jets = Object.fromEntries(['405', '406'].map(side => [side, k.jet(side)]));
  k.commence(jets['405'], 14);
  jets['406'].isFar = true;
  k.ok({ source: 'world', subjectId: jets['406'].id, fact: 'launch', kind: 'off', args: {} });
  await k.sec(5);
  k.as('CV_MARSHAL', jets['406'].id, 'recovery', 'checkIn', { fuelLb: 5800 });
  jets['400'] = k.jet('400'); // its pilot sits in it on spot 5
  jets['400'].stand = [-11, 34];
  for (const side of ['407', '410']) { // not in the picture: nobody has spawned yet
    const id = k.ok({ source: 'world', shipAircraft: { ship: SHIP, side, type: 'FA-18C_hornet' } }).cause.subjectId;
    k.as('CV_HANDLER', id, 'launch', 'list');
  }
  const home = k.ok({ source: 'world', shipAircraft: { ship: SHIP, side: '401', type: 'FA-18C_hornet' } }).cause.subjectId;
  k.ok({ source: 'world', end: { subjectId: home, reason: 'ABOARD' } });
  for (const field of Object.keys(FIELDS)) k.as('CV_MARSHAL', SHIP, 'shipNumbers', 'divert', { field, on: true });
  k.bridge('shipOrder', 'stations', { stations: { DDG2: [200, 9] } }); // one on its way
  await k.sec(8);
  const up = k.fact('deckJets').values.jets, [towed] = Object.keys(up).filter(q => up[q].state === 'STANDING' && up[q].queue === null && up[q].type === 'FA18').sort((a, b) => up[b].at.f - up[a].at.f); // nobody stands before it
  k.as('CV_HANDLER', SHIP, 'deckJets', 'tow', { side: towed, to: { f: 66, r: 33, h: -90 } });
  for (let s = 0; s < 20 && k.fact('deckJets').values.jets[towed].state !== 'TOWED'; s += 1) await k.sec(1); // it waits until 204 is past
  return k;
}

export async function shipSession() {
  const k = await scene();
  const toMagnetic = (deg) => deg - EAST;
  const lookups = fixtureLookups({ ...shipMembers(k.directory, () => null), shipMotion: k.ships.motionOf, shipPosition: k.ships.positionOf, finalBearing: k.ships.finalBearingOf,
    shipSteering: k.steering.viewOf, shipTankers: k.tankers.viewOf });
  const [facility] = wireTopology(k.directory);
  const hats = HATS.filter(k.directory.isPosition);
  const view = sessionView({ world: k.store.world(), hats, marks: {}, directory: k.directory, planLink: { filedOf: () => null, planNoteOf: () => null }, now: k.t.now, lookups });
  const list = (table) => [...table.values()].map(e => e.obj);
  const plain = (v) => (v instanceof Map ? Object.fromEntries([...v].map(([id, x]) => [id, plain(x)])) : v?.obj ?? (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([id, x]) => [id, x?.obj ?? x])) : v));
  const picture = createShipPicture({ ships: k.ships, store: k.store, directory: k.directory, toMagnetic, windNow: () => deckAir(k.weather), orderedNow: k.steering.orderedNow,
    windowsNow: k.steering.windowsNow, layoutNow: k.steering.layoutNow, cameBackTo: k.cameBack.of,
    lookupsFor: k.lookupsFor, fieldAt: (id) => FIELDS[id] ?? null, clock: { now: () => k.t.now } }).pictureOf(SHIP);
  return { now: k.t.now, picture, decks: facility.decks, snapshot: { flightSeq: 1, flightEpoch: 'e', hats: view.hats, records: list(view.records), ways: list(view.ways), relations: list(view.relations), requests: list(view.requests),
    places: list(view.places), shipAircraft: list(view.shipAircraft), views: {}, sections: {}, options: plain(view.options), items: [] } };
}

if (process.argv[1] === import.meta.filename) {
  fs.writeFileSync(FILE, `${JSON.stringify(await shipSession(), null, 1)}\n`);
  process.exit(0);
}
