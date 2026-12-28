// Where a jet is, seen from the ship (src/ship/measured/frame.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DECK, shipAt, deckJet, finalJet, offset, onFinal } from './helpers/ship-sea.mjs';

const { frameOf } = createRequire(import.meta.url)('../src/ship/measured/frame.js');
const near = (got, want, by, what) => assert.ok(Math.abs(got - want) <= by, `${what}: ${got}, not ${want}`);

test('her own axes turn with her', () => {
  for (const headingDeg of [0, 90, 233]) {
    const ship = shipAt({ headingDeg });
    const p = frameOf(ship, DECK).placeOf(deckJet(ship, 100, 20));
    near(p.aheadM, 100, 0.5, 'ahead');
    near(p.rightM, 20, 0.5, 'right');
    assert.deepEqual([p.isInHull, p.isAtDeck, p.isInLandingArea], [true, true, false]);
    near(p.relKt, 0, 0.01, 'moves with her');
  }
});

test('a jet on catapult 3 stands in the landing area, one on the bow does not (measured: the S-3B)', () => {
  const ship = shipAt({ headingDeg: 88 });
  assert.equal(frameOf(ship, DECK).placeOf(deckJet(ship, -38, -20)).isInLandingArea, true);
  assert.equal(frameOf(ship, DECK).placeOf(deckJet(ship, 90, 18)).isInLandingArea, false);
});

test('on the final: how far out, how far off, and against the deck', () => {
  const ship = shipAt({ headingDeg: 200, kt: 25 });
  const p = frameOf(ship, DECK).placeOf(finalJet(ship, 2));
  near(p.behindNm, 2, 0.01, 'behind');
  near(p.acrossM, 0, 3, 'across');
  near(p.offDeg, 0, 0.01, 'course');
  near(p.relKt, 110, 2, 'closing');
  assert.equal(p.isInHull, false);
  near(frameOf(ship, DECK).placeOf({ ...finalJet(ship, 2), courseDeg: 11 }).offDeg, 180, 0.01, 'opposite');
});

test('over the deck is in the hull but not at the deck; off the bow is neither', () => {
  const ship = shipAt();
  const over = frameOf(ship, DECK).placeOf({ ...finalJet(ship, 0), altM: 40 });
  assert.deepEqual([over.isInHull, over.isInLandingArea, over.isAtDeck], [true, true, false]);
  assert.equal(frameOf(ship, DECK).placeOf({ ...deckJet(ship, 0, 0), ...offset(ship, 260, 0) }).isInHull, false);
  assert.ok(frameOf(ship, DECK).placeOf({ ...finalJet(ship, 0), ...onFinal(ship, -200) }).alongM > 190);
});

test('a jet with no course has no speed against her', () => {
  const ship = shipAt();
  const p = frameOf(ship, DECK).placeOf(deckJet(ship, 0, 0, { courseDeg: null, kt: null }));
  assert.deepEqual([p.relKt, p.offDeg, p.isAtDeck], [null, null, true]);
});

test('one that stands on deck stands still, however far apart DCS looked at the two', () => {
  const ship = { ...shipAt({ headingDeg: 34, kt: 19 }), sampledAt: 1000 }, sailedM = 19 * 0.514444;
  for (const late of [-0.2, 0, 0.66, 1.1, 4]) {
    const then = { ...ship, ...offset(ship, sailedM * late, 0) }; // where she was when it was looked at
    const p = frameOf(ship, DECK).placeOf({ ...deckJet(then, -11, 33.5), sampledAt: 1000 + late });
    near(p.aheadM, -11, 0.1, `ahead after ${late} s`);
    near(p.rightM, 33.5, 0.1, `right after ${late} s`);
  }
  const after = { ...deckJet(ship, -11, 33.5), sampledAt: 90 }; // DCS was started again between
  near(frameOf(ship, DECK).placeOf(after).aheadM, -11, 0.1, 'no guess');
});
