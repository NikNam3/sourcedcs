/* Which final the PAR panel's header shows with nobody on it (DES-ROLES §8b, ROLES-PLAN-S6 C6): the one final, else the one the
   controller picked; several and none picked is a pick, never the first. A pick names its Facility when the finals span two. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { finalChoice, finalKey, finalPickName } from '../app/public/js/panels/efsp/par-finals.js';

const fin = (facilityId, id, runwayEnd, airportIcao) => ({ facilityId, approach: { id, runwayEnd, airportIcao, label: `PAR RWY ${runwayEnd}` } });
const inc05 = fin('INCIRLIK', 'LTAG-05', '05', 'LTAG');
const inc23 = fin('INCIRLIK', 'LTAG-23', '23', 'LTAG');
const tf05 = fin('TESTFIELD', 'TF-05', '05', null);

test('one final is it; none is null', () => {
  assert.equal(finalChoice([inc05], null), inc05);
  assert.equal(finalChoice([], null), null);
  assert.equal(finalChoice(undefined, null), null);
});

test('several finals: the picked one, else null (never the first)', () => {
  assert.equal(finalChoice([inc05, inc23], null), null);
  assert.equal(finalChoice([inc05, inc23], finalKey(inc23)), inc23);
  assert.equal(finalChoice([inc05, inc23], 'INCIRLIK:GONE'), null, 'a pick no longer offered is no pick');
});

test('a pick names the Facility only when the finals span two', () => {
  assert.equal(finalPickName(inc05, [inc05, inc23]), 'RWY 05 · LTAG');
  assert.equal(finalPickName(inc05, [inc05, tf05]), 'RWY 05 · LTAG · INCIRLIK');
  assert.equal(finalPickName(tf05, [inc05, tf05]), 'RWY 05 · TESTFIELD');
});
