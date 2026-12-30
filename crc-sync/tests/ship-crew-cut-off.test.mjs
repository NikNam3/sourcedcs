// An aircraft that comes to stand on somebody's way after he set out, as a player's does (src/flight/ship/deck/foot-way.js isCutOff).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isCutOff } = require('../src/flight/ship/deck/foot-way.js');

const deck = (...units) => ({ jets: {}, units }), hornet = (f, r) => ({ unit: 3, type: 'FA-18C_hornet', f, r, h: 0 });
const walks = (from, to) => ({ role: 'HANDLER', at: from, way: [from, to], since: 0 });

test('a jet on his next metres cuts him off, one beside his way or far ahead does not', () => {
  const his = walks({ f: 0, r: 0 }, { f: 100, r: 0 });
  assert.equal(isCutOff(deck(), his, 0), false);
  assert.equal(isCutOff(deck(hornet(22, 0)), his, 0), true);
  assert.equal(isCutOff(deck(hornet(22, 20)), his, 0), false);
  assert.equal(isCutOff(deck(hornet(80, 0)), his, 0), false, 'still far');
  assert.equal(isCutOff(deck(hornet(80, 0)), his, 45_000), true, 'when he comes near it');
});

test('one it came down upon walks out of it', () => {
  assert.equal(isCutOff(deck(hornet(0, 0)), walks({ f: 0, r: 5 }, { f: 0, r: 30 }), 0), false);
  assert.equal(isCutOff(deck(hornet(0, 0)), walks({ f: 0, r: 5 }, { f: 0, r: -30 }), 0), true, 'not through the middle of it');
});

test('one it came down upon gets out, also where he is shut in between it and the edge', async () => {
  const { shipKit, deckFile, SHIP, WING } = await import('./helpers/ship-kit.mjs');
  const R = require('../src/flight/ship/deck/room.js'), { roadFor } = require('../src/flight/ship/deck/foot-way.js'), { awayFrom } = require('../src/flight/ship/deck/crew-near.js'), { deckInputs } = require('../src/flight/ship/deck-due.js');
  const k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 2), teams: { tugs: 5 } })] });
  for (let m = 0; m < 60; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; k.apply(due); }
  const deck = R.deckOf(k.world(), SHIP, k.lookups), cat = { unit: 3, type: 'F14', f: -90, r: 34, h: -90 }, use = { isLandingAreaReady: false, launching: [] };
  for (const at of [{ f: -90, r: 39 }, { f: -88, r: 34 }, { f: -95, r: 37 }]) {
    const him = { role: 'HANDLER', at, way: null, since: null }, d = { ...deck, units: [cat] }, road = roadFor(d, him, p => awayFrom(cat, p) >= 6, use, k.now());
    assert.ok(road, `no way out from ${at.f}/${at.r}`);
    assert.ok(awayFrom(cat, road.way.at(-1)) >= 6);
  }
});
