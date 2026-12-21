// The ATIS loop (V26-PLAN-4A step 6, ADR 0187): each tick, every field's ATIS on or off the air (on-air.js); on the
// air, a new broadcast (letter.js, text.js) into the field's atis fact whenever its content changes, and the transmitter
// kept playing it; off the air, the fact OFF_AIR and the transmitter stopped. The reasons a field is off are its view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createAtisLoop } = require('../src/atis/loop.js');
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
  const s = { staffed: true, mhz: { uhf: 251.1, vhf: null }, obs: OBS, zulu: Date.UTC(2016, 5, 21, 10, 5), wall: 0, plays: [], stops: [], applied: [] };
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
  const loop = createAtisLoop({
    directory, store, staffing: { staffed: (p) => s.staffed && p === 'GC' },
    frequencies: { mhzOf: () => s.mhz },
    observations: { of: () => s.obs, airportOf: () => ({ name: 'Incirlik', icao: 'LTAG', lat: 37, lon: 35.4, elev: 60 }) },
    weatherReason: () => 'OK',
    transmitter: { keep: (field, play) => s.plays.push({ field, ...play }), stop: (field) => s.stops.push(field) },
    clock: { now: () => s.zulu }, wallClock: { now: () => s.wall }, log: { warn() {} },
  });
  return { s, w, loop };
}

test('on the air: broadcast ALFA once and keep playing it; a new observation hour is BRAVO', () => {
  const { s, w, loop } = kit();
  loop.tick();
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A']);
  assert.equal(s.plays.length, 2);
  assert.match(s.plays[0].text, /^INCIRLIK INFORMATION ALFA\.\nONE ZERO ZERO ZERO ZULU\./);
  assert.deepEqual(s.plays[0].hz, [251100000]);
  assert.deepEqual(s.plays[0].position, { lat: 37, lon: 35.4, alt: 60 });
  assert.equal(w.places.LTAG.facts.atis.values.observedAt, Date.UTC(2016, 5, 21, 10, 0));
  s.zulu += H;
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'broadcast B']);
  assert.deepEqual(loop.view(), {});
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
  const changes = [];
  loop.onChange(() => changes.push(loop.view()));
  loop.tick();
  s.staffed = false; s.wall = 1000;
  loop.tick();
  loop.tick();
  assert.deepEqual(s.applied, ['broadcast A', 'offAir A']);
  assert.equal(w.places.LTAG.facts.atis.values.offAirAt, 1000);
  assert.deepEqual(s.stops, ['LTAG', 'LTAG']);
  assert.deepEqual(loop.view(), { LTAG: 'NOT_STAFFED' });
  assert.deepEqual(changes, [{ LTAG: 'NOT_STAFFED' }]);
  s.staffed = true; s.wall = 2000;
  loop.tick();
  assert.deepEqual(s.applied.at(-1), 'broadcast A');
  assert.deepEqual(changes.at(-1), {});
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
