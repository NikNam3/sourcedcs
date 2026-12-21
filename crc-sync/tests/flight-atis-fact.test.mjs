// atis, a place fact of each field (V26-PLAN-4A, ADR 0187; 7110.65 2-9-1, 2-9-2): what the field's ATIS broadcasts
// (letter, text, the content key the letter follows, the observation time) and when it went off the air (wall time, for
// the 12-hour restart of the letters). Only the world writes it: crc-sync's ATIS loop (src/atis/loop.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { factTable } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { PLACE_FACTS } = require('../src/flight/facts/index.js');
const { newPlace } = require('../src/flight/record.js');
const { emptyWorld } = require('../src/flight/engine/world.js');
const { atisOf } = require('../src/flight/world-reads.js');
const atis = require('../src/flight/facts/place/atis.js');

const CITE = '2-9-1; 2-9-2';
const ON = { letter: 'C', key: 'k', observedAt: 1000, text: 'INCIRLIK INFORMATION CHARLIE.' };
const ctx = { world: emptyWorld(), subjectId: 'LTAG' };

test('atis: broadcast and offAir', (t) => factTable(t, atis, [
  [CITE, ['OFF_AIR'], 'broadcast', ON, ['ON_AIR', { ...ON, offAirAt: null }], ctx],
  [CITE, ['ON_AIR', { ...ON, offAirAt: null }], 'offAir', { at: 5000 }, ['OFF_AIR', { ...ON, offAirAt: 5000 }], ctx],
  [CITE, ['OFF_AIR'], 'broadcast', { ...ON, letter: 'c' }, 'BAD_ARGS', ctx],
  [CITE, ['OFF_AIR'], 'broadcast', { ...ON, text: '' }, 'BAD_ARGS', ctx],
  [CITE, ['OFF_AIR'], 'broadcast', { letter: 'C' }, 'BAD_ARGS', ctx],
  [CITE, ['OFF_AIR'], 'offAir', { at: 'now' }, 'BAD_ARGS', ctx],
]));

test('atis: the world writes it, on fields only, registered; atisOf reads it', () => {
  assert.deepEqual(atis.writers, { broadcast: { by: 'world' }, offAir: { by: 'world' } });
  assert.deepEqual(atis.placeKinds, ['field']);
  assert.equal(PLACE_FACTS.atis, atis);
  const w = emptyWorld();
  w.places.LTAG = newPlace({ id: 'LTAG', placeKind: 'field', facts: ['atis'] });
  assert.deepEqual(atisOf(w, 'LTAG'), { state: 'OFF_AIR', letter: null, key: null, observedAt: null, text: null, offAirAt: null });
  assert.equal(atisOf(w, 'LTAN'), null);
});
