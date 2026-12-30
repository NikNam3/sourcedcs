// HANDLER has the crew begin anew with a pilot, or wants him gone (src/flight/facts/place/deck-first.js, docs/adr/0239).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { deckInputs } = require('../src/flight/ship/deck-due.js'), { createDeckUnits } = require('../src/flight-runtime/ships/deck/units.js');
const { needsOf } = require('../src/flight/ship/deck/crew/needs.js'), { deckOf } = require('../src/flight/ship/deck/room.js');

function deck() {
  const units = new Map(), k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 8), teams: { tugs: 5 } })] });
  k.lookups.deckUnits = () => ({ here: [...units.values()], left: [], towed: {}, lost: [] });
  const second = () => { k.at(k.now() + 1000); for (let m = 0; m < 60; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; assert.equal(k.apply(due).refusal, undefined); } };
  second();
  return { k, second, units, jobs: () => Object.values(k.fact(SHIP, 'deckTeams').values.jobs), people: () => k.fact(SHIP, 'deckTeams').values.people };
}

test('the crew lets go of a pilot and begins anew; a word about nobody is refused', () => {
  const { k, second, units, jobs } = deck(), say = (kind, side) => k.as('CV_HANDLER', SHIP, 'deckFirst', kind, { side }), first = () => k.fact(SHIP, 'deckFirst').values;
  for (const kind of ['remove', 'keep', 'again']) assert.equal(say(kind, '999').refusal, 'BAD_TRANSITION');
  const { jets } = k.fact(SHIP, 'deckJets').values, side = Object.keys(jets).find(s => jets[s].type === 'FA18' && jets[s].state === 'STANDING');
  units.set(7, { unit: 7, type: 'FA-18C_hornet', ...jets[side].at, isLanded: true });
  k.jet({ unit: 7, type: 'FA-18C_hornet', side });
  for (let i = 0; i < 5; i += 1) second();
  assert.equal(say('remove', side).refusal, undefined);
  assert.deepEqual(Object.keys(first().remove), ['7']);
  assert.equal(say('remove', side).refusal, 'BAD_TRANSITION');
  assert.equal(say('keep', side).refusal, undefined);
  assert.deepEqual(first().remove, {});
  assert.equal(say('remove', side).refusal, undefined);
  units.delete(7);
  for (let i = 0; i < 5; i += 1) second();
  assert.deepEqual(first().remove, {}, 'forgotten once DCS has taken it away');
});

test('AGAIN: the jobs at that pilot end at once and are looked at anew', () => {
  const { k, second, units, jobs } = deck(), taken = Object.entries(k.fact(SHIP, 'deckJets').values.jets).find(([, j]) => j.type === 'FA18' && j.state === 'STANDING')[0];
  units.set(7, { unit: 7, type: 'FA-18C_hornet', f: 20, r: 0, h: 0, isLanded: true });
  k.jet({ unit: 7, type: 'FA-18C_hornet', side: taken });
  for (let i = 0; i < 20; i += 1) second();
  const led = jobs().find(j => j.kind === 'G' && j.about === taken);
  assert.ok(led, 'somebody leads him');
  k.at(k.now() + 60_000);
  assert.equal(k.as('CV_HANDLER', SHIP, 'deckFirst', 'again', { side: taken }).refusal, undefined);
  for (let i = 0; i < 20; i += 1) second();
  const now = jobs().find(j => j.kind === 'G' && j.about === taken);
  assert.ok(now && now.since > led.since + 60_000, 'a new job');
  assert.deepEqual(k.fact(SHIP, 'deckFirst').values.again, []);
});
