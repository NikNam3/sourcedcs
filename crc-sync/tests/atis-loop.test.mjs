// The ATIS loop (V26-PLAN-4A step 6, ADR 0189): each tick, every field's ATIS on or off the air (on-air.js); on the
// air, a new broadcast (letter.js, text.js) into the field's atis fact whenever its content changes, and the transmitter
// kept playing it; off the air, the fact OFF_AIR and the transmitter stopped. The reasons a field is off are its view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createAtisLoop } = require('../src/atis/loop.js');
const { createOfficialObservations } = require('../src/atis/official-observations.js');
const { newPlace } = require('../src/flight/record.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const atisFact = require('../src/flight/facts/place/atis.js');

const H = 3600_000;
const OBS = {
  wind: { calm: false, fromTrue: 230, fromMagnetic: 225, speedKt: 12, gustKt: null }, visibility: { sm: 10, less: false },
  presentWeather: [], sky: { state: 'OK', clear: true, obscured: false, layers: [], ceilingFt: null },
  temperatureC: 20, altimeterInHg: 29.92, qnhHpa: 1013, qfeHpa: 1006,
};

function kit() {
  const w = emptyWorld();
  w.places.LTAG = newPlace({ id: 'LTAG', placeKind: 'field', facts: ['atis'] });
  for (const end of ['LTAG/05', 'LTAG/23']) w.places[end] = newPlace({ id: end, placeKind: 'runwayEnd', facts: ['releaseSwitch', 'runwayUse'] });
  w.places['LTAG/23'].facts.runwayUse.state = 'BOTH';
  w.places['LTAG/05-23'] = newPlace({ id: 'LTAG/05-23', placeKind: 'runway', values: { ends: ['LTAG/05', 'LTAG/23'] }, facts: ['runwayStatus'] });
  const s = { mhz: { uhf: 251.1, vhf: null }, obs: OBS, zulu: Date.UTC(2016, 5, 21, 10, 5), source: 'MISSION', wall: 0, plays: [], stops: [], applied: [] };
  const store = {
    world: () => w,
    apply(input) {
      const fact = w.places[input.subjectId].facts[input.fact];
      const out = atisFact.transitions[input.kind](fact, input.args, {});
      if (out.refusal) return { ok: false, refusal: out };
      Object.assign(fact, { state: out.state, values: out.values, version: fact.version + 1 });
      s.applied.push(`${input.kind} ${out.values.letter}`);
      return { ok: true, item: {} };
    },
  };
  const directory = {
    fieldIds: () => ['LTAG'], facilityIds: () => ['INCIRLIK'], fieldsOfFacility: () => ['LTAG'], positionsOf: () => ['LC', 'GC'],
    endsOfField: () => ['LTAG/05', 'LTAG/23'], atisObservationMin: () => 60,
  };
  const observations = { of: () => s.obs, airportOf: () => ({ name: 'Incirlik', icao: 'LTAG', lat: 37, lon: 35.4, elev: 60 }) };
  const clock = { now: () => s.zulu, get source() { return s.source; } };
  // What a crc-sync start builds; the world outlives it.
  const newLoop = () => createAtisLoop({
    directory, store, observations,
    official: createOfficialObservations({ observations, directory, missionId: () => 'm1', clock }),
    frequencies: { mhzOf: () => s.mhz },
    weatherReason: () => 'OK',
    transmitter: { keep: (field, play) => s.plays.push({ field, ...play }), stop: (field) => s.stops.push(field) },
    clock, wallClock: { now: () => s.wall }, log: { warn() {} },
  });
  return { s, w, loop: newLoop(), newLoop };
}

test('on the air with nobody signed on: broadcast ALFA once and keep playing it; a new observation hour is BRAVO', () => {
  const { s, w, loop } = kit();
  loop.tick();
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A']);
  assert.equal(s.plays.length, 2);
  assert.match(s.plays[0].text, /^INCIRLIK INFORMATION ALFA\.\nONE ZERO ZERO FIVE ZULU\./);
  assert.deepEqual(s.plays[0].hz, [251100000]);
  assert.deepEqual(s.plays[0].position, { lat: 37, lon: 35.4, alt: 60 });
  assert.equal(w.places.LTAG.facts.atis.values.observedAt, Date.UTC(2016, 5, 21, 10, 5));
  s.zulu += H;
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B']);
  assert.deepEqual(loop.view(), {});
});

test('the mission time gone (the clock on wall time): off the air, never wall time said as Zulu; back with nothing new, the same letter', () => {
  const { s, w, loop } = kit();
  loop.tick();
  const mission = s.zulu;
  s.source = 'WALL'; s.zulu = Date.UTC(2026, 11, 22, 20, 0);
  loop.tick();
  assert.deepEqual(loop.view(), { LTAG: 'NO_MISSION_TIME' });
  assert.equal(w.places.LTAG.facts.atis.state, 'OFF_AIR');
  assert.deepEqual(s.stops, ['LTAG']);
  s.source = 'MISSION_HELD'; s.zulu = mission;
  loop.tick();
  assert.deepEqual(loop.view(), {});
  assert.equal(s.applied.at(-1), 'broadcast A');
});

test('a runway closure is a new letter and is said; open again, the next letter (2-9-2, 2-9-3)', () => {
  const { s, w, loop } = kit();
  loop.tick();
  w.places['LTAG/05-23'].facts.runwayStatus.state = 'SUSPENDED_INSPECTION';
  loop.tick();
  assert.match(s.plays.at(-1).text, /\nRUNWAY ZERO FIVE TWO THREE CLOSED FOR INSPECTION\.\n/);
  w.places['LTAG/05-23'].facts.runwayStatus.state = 'OPEN';
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B', 'broadcast C']);
  assert.doesNotMatch(s.plays.at(-1).text, /CLOSED/);
});

test('a runway change is a new letter', () => {
  const { s, w, loop } = kit();
  loop.tick();
  w.places['LTAG/23'].facts.runwayUse.values.approach = 'ILS';
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B']);
  assert.match(s.plays.at(-1).text, /I L S RUNWAY TWO THREE APPROACH IN USE/);
});

test('off the air: OFF_AIR with the wall time, the transmitter stopped, the reason in the view; back within 12 h, same letter', () => {
  const { s, w, loop } = kit();
  loop.tick();
  s.mhz = { uhf: null, vhf: null }; s.wall = 1000;
  loop.tick();
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'offAir A']);
  assert.equal(w.places.LTAG.facts.atis.values.offAirAt, 1000);
  assert.deepEqual(s.stops, ['LTAG', 'LTAG']);
  assert.deepEqual(loop.view(), { LTAG: 'NO_FREQUENCY' });
  s.mhz = { uhf: 251.1, vhf: null }; s.wall = 2000;
  loop.tick();
  assert.deepEqual(s.applied.at(-1), 'broadcast A');
  assert.deepEqual(loop.view(), {});
});

test('back after more than 12 h off: ALFA again; each reason in turn', () => {
  const { s, loop } = kit();
  loop.tick(); s.zulu += H; loop.tick();
  s.mhz = { uhf: null, vhf: null }; s.wall = 1000;
  loop.tick();
  assert.deepEqual(loop.view(), { LTAG: 'NO_FREQUENCY' });
  s.mhz = { uhf: 251.1, vhf: null }; s.wall = 1000 + 12 * H + 1; s.zulu += H;
  loop.tick();
  assert.equal(s.applied.at(-1), 'broadcast A');
  s.obs = null;
  loop.tick();
  assert.deepEqual(loop.view(), { LTAG: 'NOT_IN_MISSION' });
});

const MIN = 60_000;
const vis = (sm) => ({ ...OBS, visibility: { sm, less: false } });

test('visibility sliding between limits keeps the letter and the text; through 3 SM it is a new one, with its own time', () => {
  const { s, loop } = kit();
  loop.tick();
  s.zulu += 10 * MIN; s.obs = vis(4); loop.tick();
  assert.deepEqual(s.applied, ['broadcast A']);
  assert.match(s.plays.at(-1).text, /VISIBILITY ONE ZERO\./);
  s.zulu += 5 * MIN; s.obs = vis(2.75); loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B']);
  assert.match(s.plays.at(-1).text, /\nONE ZERO TWO ZERO ZULU\.\n/);
  assert.match(s.plays.at(-1).text, /VISIBILITY TWO AND THREE QUARTERS\./);
});

test('a runway change between observations is a new letter with the same observation and time', () => {
  const { s, w, loop } = kit();
  loop.tick();
  s.zulu += 10 * MIN; s.obs = vis(4);
  w.places['LTAG/23'].facts.runwayUse.values.approach = 'ILS';
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B']);
  assert.match(s.plays.at(-1).text, /\nONE ZERO ZERO FIVE ZULU\.\n[^]*VISIBILITY ONE ZERO\./);
});

test('after a crc-sync restart the ATIS goes on with the next letter and an observation of now', () => {
  const { s, loop, newLoop } = kit();
  loop.tick();
  s.zulu += 10 * MIN; s.obs = vis(4);
  newLoop().tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B']);
  assert.match(s.plays.at(-1).text, /\nONE ZERO ONE FIVE ZULU\.\n[^]*VISIBILITY FOUR\./);
});
