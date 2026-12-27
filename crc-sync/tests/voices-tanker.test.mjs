// What the recovery tanker's pilot says (src/voices/tanker-calls.js, ADR 0225), over the real records and the real pilot in a fake DCS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tankerKit, SHIP } from './helpers/tanker-kit.mjs';

const require = createRequire(import.meta.url);
const { createPilots } = require('../src/voices/pilots.js');
const { createSaying } = require('../src/voices/saying.js');
const { createTankerCalls } = require('../src/voices/tanker-calls.js');
const { createCalls } = require('../src/voices/calls.js');

/** The tanker's voice on DEPARTURE's 315.5; `said` what went on the air. */
function voice(k, { who = 'HUMAN' } = {}) {
  const settings = { military: { band: 'UHF' }, civil: { band: 'VHF' }, telephony: {}, facilities: {}, readbackS: [1, 1], giveUpS: 60 };
  const said = [];
  const log = { warn: (...a) => said.push(a) };
  const pilots = createPilots({ store: k.store, lookupsFor: () => ({ aircraft: () => null }), directory: k.directory, whoWorks: () => who, positionFrequencies: () => ({ CV_DEP: [{ mhz: 315.5 }] }),
    transitionAltFt: () => 10_000, airportName: () => null, pointOf: () => null, settings });
  Object.assign(pilots, { inbound: { of: () => null, landedOn: () => null }, outbound: { of: () => null } }); // it lands at no field
  const saying = createSaying({ pilots, settings, wallClock: { now: () => k.t.wall }, random: () => 0, log });
  const calls = createTankerCalls({ store: k.store, pilots, saying, settings });
  const readbacks = createCalls({ pilots, saying, settings, reportedFix: () => null, log });
  k.store.onChange(({ items }) => items.forEach(i => { calls.note(i); readbacks.note(i); }));
  const before = k.onSecond;
  k.onSecond = () => { before(); for (const from of [calls, readbacks]) for (const c of from.waiting()) if (c.dueAt <= k.t.wall) { said.push([c.channel, c.text]); from.over(c.id, { isSaid: true }); } };
  return said;
}

test('sweet, hawking, receiving, complete and going home, on DEPARTURE\'s frequency; an altitude is read back', async () => {
  const k = tankerKit().start();
  const said = voice(k);
  await k.up({ inMin: 40 });
  await k.sec(10);
  assert.equal(said.length, 1);
  assert.equal(said[0][0], '315500:AM');
  assert.match(said[0][1], /^Mauler six one, sweet, \w+ point \w+ to give\.$/);
  k.type('CV_DEP', k.flight().id, '040');
  await k.sec(10);
  assert.match(said[1][1], /four thousand, mauler six one\.$/i);
  await k.min(24);
  const jet = k.jet('405');
  k.commence(jet, 34);
  await k.sec(3);
  k.type('CV_DEP', k.flightOf(jet), 'HAWK MAULER61');
  const relation = k.rel().id;
  await k.sec(5);
  assert.equal(said[2][1], 'Mauler six one, hawking dagger four zero five.');
  k.ok({ source: 'world', subjectId: k.flightOf(jet), relation: 'tanking', relationId: relation, kind: 'contact', args: {} });
  await k.sec(5);
  assert.equal(said[3][1], 'Mauler six one, dagger four zero five plugged and receiving.');
  k.ok({ source: 'world', subjectId: k.flightOf(jet), relation: 'tanking', relationId: relation, kind: 'off', args: { gaveLb: 2200 } });
  await k.sec(5);
  assert.match(said[4][1], /^Mauler six one, dagger four zero five complete, received two point two, \w+ point \w+ to give\.$/);
  k.tk().fuelKg = 3900 / 2.20462;
  await k.min(2);
  assert.equal(said[5][1], 'Mauler six one, going home.');
  assert.equal(said.length, 6);
  assert.ok(k.its().facts.recovery.state === 'COMMENCED' && SHIP);
});

test('nobody at DEPARTURE: he is silent', async () => {
  const k = tankerKit().start();
  const said = voice(k, { who: 'AUTOMATIC' });
  await k.up({ inMin: 90 });
  await k.sec(10);
  assert.deepEqual(said, []);
});
