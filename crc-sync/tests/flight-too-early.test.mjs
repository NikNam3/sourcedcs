// The radio on a strip, over the real store and lookups with invented Centers (helpers/centers-kit.mjs): a pilot is not sent to the next Center
// before it can be offered the flight, and CI takes a call nobody sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flyingKit } from './helpers/centers-kit.mjs';

const [WEST, MID, NORTH] = ['CTR_WEST', 'CTR_MID', 'CTR_NORTH'];
const ROUTE = ['WESTA', 'WESTB', 'MIDAA', 'MIDBB', 'EASTA', 'OUTER'];

function flying(lon) {
  const k = flyingKit();
  k.signOn(WEST);
  const id = k.fly({ pos: WEST, route: ROUTE, at: { lat: 35, lon } });
  k.run(5);
  return { k, id, type: (text, hat = WEST) => k.type(hat, id, text), frequency: () => k.record(id).facts.frequency };
}

test('the next Center is too far ahead still: neither offered nor is the pilot sent, and both say how far', () => {
  const f = flying(28);
  const before = structuredClone(f.frequency());
  for (const text of [`HO ${MID}`, `FC ${MID}`, MID, `MON ${MID}`]) {
    const got = f.type(text);
    assert.deepEqual([got.ok, got.refusal?.refusal], [false, 'TOO_FAR_AHEAD'], text);
    assert.match(got.refusal.detail, /^CTR_MID is \d+ NM ahead, offered from 60 NM$/);
  }
  assert.deepEqual(f.frequency(), before);
});

test('a Center that is not next has no route: the frequency alone, as ever (H212)', () => {
  const f = flying(28);
  assert.equal(f.type(`FC ${NORTH}`).ok, true);
  assert.deepEqual([f.frequency().state, f.frequency().values.position], ['SENT', NORTH]);
});

test('CI of a flight nobody sent here: on this frequency; only for who holds it', () => {
  const f = flying(28);
  for (const facts of [{ state: 'NONE', values: { position: null, outside: null, mode: null, at: null } },
    { state: 'ON_FREQUENCY', values: { position: MID, outside: null, mode: 'CONTACT', at: null } }]) {
    Object.assign(f.k.record(f.id).facts.frequency, facts);
    assert.equal(f.type('CI', NORTH).ok, false, 'not theirs');
    assert.equal(f.type('CI').ok, true);
    assert.deepEqual([f.frequency().state, f.frequency().values.position], ['ON_FREQUENCY', WEST]);
  }
  assert.equal(f.type('CI').ok, false, 'here already');
});
