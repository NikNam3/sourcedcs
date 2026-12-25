// What the pilot of a flight made for a field accepts, and what is missing (src/flight/pilot-word.js, facts/lateral.js pilotRefusal; docs/adr/0217).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx } from './helpers/flight-engine-world.mjs';

const { foldLine } = createRequire(import.meta.url)('../src/flight/line/fold.js');
const CHARTS = { TAC: { starts: [{ name: 'HI', fix: 'TARSU' }, { name: 'LO', fix: 'KEMER' }] }, ILS: { starts: [{ name: 'LO', fix: 'KEMER' }] } };

function refusalOf(text, { landsAt = 'LTAG', airborne = true, facts = {}, simulated = true } = {}) {
  const world = engineWorld({ f1: { surface: ['AIRBORNE'], clearance: ['CLEARED', { asFiled: true, limit: 'LTAG', destination: 'LTAG' }],
    lateral: ['ROUTE', { route: ['MANAZ'] }], vertical: ['ASSIGNED', { alt: 80 }], control: ['HELD', { holder: 'AP' }], ...facts } });
  const ctx = { ...engineCtx({ aircraft: () => ({ simulated, landsAt, airborne }), procedure: (type) => CHARTS[type] ?? null }, 0), world };
  const { refusal } = foldLine(world, { hat: 'AP', sessionHats: ['AP', 'LC'], subjectId: 'f1', text, basedOn: null, anyHat: true }, ctx);
  return refusal ? [refusal.refusal, refusal.detail] : null;
}

test('an approach needs its start said, unless the way shows it', () => {
  assert.deepEqual(refusalOf('TAC 23'), ['SAY_HI_OR_LO', 'TAC 23']);
  assert.equal(refusalOf('LO TAC 23'), null);
  assert.equal(refusalOf('ILS 23'), null, 'a chart with one start');
  assert.equal(refusalOf('TAC 23', { facts: { lateral: ['ROUTE', { route: ['MANAZ', 'KEMER'] }] } }), null, 'one of them on its route');
  assert.equal(refusalOf('TAC 23', { facts: { lateral: ['VECTORED', { route: [], heading: 200 }] } }), null, 'a vector to final');
});

test('no chart, no approach; the ones without a chart it cannot fly at all', () => {
  assert.deepEqual(refusalOf('RNAV 23'), ['NO_CHART', 'RNAV 23']);
  for (const text of ['VA 23', 'CT 23', 'PA 23', 'SA 23']) assert.equal(refusalOf(text)?.[0], 'PILOT_UNABLE', text);
  assert.equal(refusalOf('RNAV 23', { simulated: false }), null, 'a player has charts of their own');
});

test('only for its own field, only in the air', () => {
  const onFinal = { lateral: ['APPROACH_CLEARED', { route: [], approach: { type: 'ILS', start: null, runwayEnd: 'LTAG/23', straightIn: false, circling: false, sidestep: false,
    maintainUntilEstablished: null, joins: null } }] };
  for (const text of ['LO TAC 23', 'X ILS', 'MA', 'GA']) {
    const facts = text.startsWith('LO') ? {} : onFinal;
    assert.equal(refusalOf(text, { facts }), null, text);
    for (const landsAt of [null, ...(text === 'LO TAC 23' ? ['LTAN'] : [])]) assert.equal(refusalOf(text, { facts, landsAt })?.[0], 'PILOT_UNABLE', `${text} at ${landsAt}`);
    assert.equal(refusalOf(text, { facts, airborne: false })?.[0], 'PILOT_UNABLE', `${text} on the ground`);
  }
});
