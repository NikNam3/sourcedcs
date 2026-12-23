// What the overflights are drawn from (src/traffic/draw-route.js, draw-flight.js) and where they appear (spawner.js), over the
// invented Centers and points of helpers/traffic-kit.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { centerAt } from './helpers/centers-kit.mjs';
import { INSIDE, TRAFFIC_POINTS, ownersAt, seeded, trafficKit } from './helpers/traffic-kit.mjs';

const require = createRequire(import.meta.url);
const { drawRoute } = require('../src/traffic/draw-route.js');
const { drawFlight } = require('../src/traffic/draw-flight.js');
const { loadTrafficSettings } = require('../src/traffic/settings.js');
const { bearingDeg, haversineM, projectPos } = require('../src/geo.js');

const NM = 1852;
const HOUR = 3600;
const POINT = new Map(TRAFFIC_POINTS.map(p => [p.name, p]));
const SETTINGS = loadTrafficSettings({ env: {}, facilityIds: [] });
const nm = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / NM;
const course = (a, b) => bearingDeg(a.lat, a.lon, b.lat, b.lon);
const turn = (a, b) => Math.abs(((b - a + 540) % 360) - 180);
const agrees = (rule, level) => rule === 'ANY' || (rule === 'ODD') === ((level / 10) % 2 === 1);
const draw = (random, points = TRAFFIC_POINTS) => drawRoute({ random, points, ownersAt, through: INSIDE });

test('1000 drawn routes each cross two Centers, enter and leave where the rules allow, on the right levels', () => {
  const random = seeded(1);
  for (let i = 0; i < 1000; i++) {
    const route = draw(random);
    assert.ok(route, `route ${i}`);
    const what = JSON.stringify(route);
    const crossed = route.centers.map(c => c.facilityId);
    assert.ok(crossed.length >= 2 && new Set(crossed).size === crossed.length && crossed.includes(INSIDE), what);
    const fixes = route.fixes.map(n => POINT.get(n));
    const [entry, exit, ...more] = fixes.filter(p => p.boundary);
    assert.deepEqual(more, [], what);
    assert.ok(nm(entry, exit) >= 150, what);
    const { level, type } = drawFlight({ random, settings: SETTINGS, route, taken: () => false });
    assert.ok(agrees(entry.entry, level) && agrees(exit.exit, level), `FL${level} ${what}`);
    const limits = [...SETTINGS.civilTypes, ...SETTINGS.militaryTypes].find(t => t.type === type);
    assert.ok(level >= limits.minFl && level <= limits.maxFl, `${type} FL${level}`);
    fixes.forEach((p, j) => { if (j > 0 && j < fixes.length - 1) assert.ok(turn(course(fixes[j - 1], p), course(p, fixes[j + 1])) < 60, what); });
    const [lat, lon] = projectPos(route.start.lat, route.start.lon, (route.startHdg + 180) % 360, 5 * NM);
    assert.ok(centerAt(route.start) !== null && centerAt({ lat, lon }) === null, `starts at the outer edge: ${what}`);
  }
});

test('an airline flies only a type it has, in its own paint', () => {
  const random = seeded(5);
  const types = [...SETTINGS.civilTypes, ...SETTINGS.militaryTypes];
  const flown = new Set();
  for (let i = 0; i < 2000; i++) {
    const f = drawFlight({ random, settings: SETTINGS, route: { level: 'ANY' }, taken: () => false });
    const type = types.find(t => t.type === f.type);
    assert.deepEqual([f.dcsType, f.fuelKg, f.paint], [type.dcsType, type.fuelKg, type.paints[f.callsign.slice(0, 3)]], f.callsign);
    flown.add(f.type);
  }
  assert.equal(flown.size, types.length, 'every type flies');
});

test('settings that name an airline without a type, a paint without an airline or a bad DCS name stop start-up', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'traffic-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const load = (layer) => {
    fs.writeFileSync(path.join(dir, 'traffic.json'), JSON.stringify(layer));
    return loadTrafficSettings({ env: { CRCSYNC_STATE_DIR: dir }, facilityIds: [] });
  };
  assert.equal(SETTINGS.dcsGroups, null, 'as shipped DCS flies none');
  assert.equal(load({ dcsGroups: 'CRC' }).dcsGroups, 'CRC');
  assert.throws(() => load({ dcsGroups: 'CRC-1' }), /dcsGroups must be/);
  assert.throws(() => load({ airlines: [...SETTINGS.airlines, 'XYZ'] }), /no type has a paint for XYZ/);
  assert.throws(() => load({ airlines: SETTINGS.airlines.slice(1) }), /a paint for THY/);
  const [first, ...rest] = SETTINGS.civilTypes;
  assert.throws(() => load({ civilTypes: [{ ...first, dcsType: 'A"320' }, ...rest] }), /civilTypes must be/);
});

test('no entry point, or no made-up point: null', () => {
  assert.equal(draw(seeded(1), TRAFFIC_POINTS.map(p => ({ ...p, entry: null }))), null);
  assert.equal(draw(seeded(1), TRAFFIC_POINTS.filter(p => p.boundary || centerAt(p) === 'CTR_MID')), null);
  assert.equal(draw(seeded(1), []), null);
});

test('about one in five is military; a callsign in use is never drawn', () => {
  const random = seeded(2);
  const used = new Set();
  let military = 0;
  for (let i = 0; i < 5000; i++) {
    const flight = drawFlight({ random, settings: SETTINGS, route: { level: 'ODD' }, taken: (c) => used.has(c) });
    assert.ok(!used.has(flight.callsign), flight.callsign);
    used.add(flight.callsign);
    if (used.size === 1000) used.clear();
    if (flight.military) military += 1;
  }
  assert.ok(military > 5000 * 0.17 && military < 5000 * 0.23, String(military));
  assert.equal(drawFlight({ random, settings: SETTINGS, route: { level: 'ODD' }, taken: () => true }), null);
});

test('a flight appears only in an automatic Center, never within 15 NM of another at its level', () => {
  const holders = [];
  const k = trafficKit({ flights: 10, made: (id) => holders.push(k.record(id).facts.control.values.holder) });
  k.signOn('CTR_WEST');
  k.run(HOUR);
  assert.ok(holders.length >= 5, String(holders.length));
  assert.ok(!holders.includes('CTR_WEST'), holders.join(' '));

  const crowded = trafficKit({ flights: 10, made: (id) => {
    const others = crowded.trackStore.getAll();
    crowded.traffic.tickers[0].tick(); // the fleet shows its target, no time passed
    const own = crowded.trackStore.get(`sim:${id}`);
    for (const t of others) assert.ok(nm(own, t) >= 14.9 || Math.abs(t.alt - own.alt) / 0.3048 > 900, `${id} beside ${t.id}`);
  } });
  crowded.run(HOUR);
  assert.ok(crowded.active().length >= 10, String(crowded.active().length));
});

test('none starts whose route leads into a Center that flights hold for', () => {
  const made = [];
  const k = trafficKit({ flights: 10, made: (id) => made.push(k.record(id).facts.clearance.values.route) });
  k.signOn('CTR_EAST'); // and never answers
  const holdsForEast = () => k.active().some(f => f.facts.lateral.state === 'HOLDING' && f.facts.control.values.holder !== 'CTR_EAST');
  assert.ok(k.run(4 * HOUR, holdsForEast));
  made.length = 0;
  k.run(HOUR / 2);
  assert.ok(holdsForEast());
  for (const fixes of made) assert.ok(fixes.every(n => centerAt(POINT.get(n)) !== 'CTR_EAST'), fixes.join(' '));
});

test('a callsign drawn that a player already has: another is drawn, the player\'s strip is untouched', () => {
  let first = null;
  const k = trafficKit({ seed: 7, made: (id) => { first ??= k.record(id).callsign; } });
  assert.ok(k.run(HOUR, () => first !== null));

  let other = null;
  const again = trafficKit({ seed: 7, made: (id) => { other = id; } }); // the player's own is told first
  const player = again.flight.commands.create({ hat: 'CTR_NORTH', sessionHats: ['CTR_NORTH'], callsign: first, rules: 'IFR', airborne: true });
  const before = structuredClone(again.record(player.flightId));
  assert.ok(again.run(HOUR, () => other !== null && other !== player.flightId));
  assert.notEqual(again.record(other).callsign, first);
  assert.deepEqual(again.record(player.flightId), before);
});

test('made-up points: names of five letters, source MADE-UP, no level rules', () => {
  const file = JSON.parse(fs.readFileSync(new URL('../../sot/tools/points/made-up.json', import.meta.url), 'utf8'));
  assert.equal(file.source, 'MADE-UP');
  assert.ok(Object.keys(file.points).length >= 18);
  for (const [name, p] of Object.entries(file.points)) {
    assert.match(name, /^[A-Z]{5}$/);
    assert.deepEqual([p.boundary, p.entry, p.exit], [false, null, null], name);
  }
});
