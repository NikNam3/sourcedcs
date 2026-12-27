/* The way of a jet on a tow bar (src/flight/ship/deck/way.js), on the plan NIMITZ. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const plan = require('../src/flight/ship/deck/plans/nimitz.js');
const G = require('../src/flight/ship/deck/geometry.js');
const W = require('../src/flight/ship/deck/way.js');

const at = (name, type = 'FA18') => ({ ...G.placeAt(plan, name), type });
const turned = (a, b) => Math.abs(((b.h - a.h) % 360 + 540) % 360 - 180);
const nose = (p, m) => ({ f: p.f + m * Math.cos(p.h * Math.PI / 180), r: p.r + m * Math.sin(p.h * Math.PI / 180) });
const find = (from, to, others = [], more = {}) => W.findWay({ plan, from, to, type: from.type, others, isShut: () => false, ...more });

/** What holds for every way: it begins and ends where it should, goes along its own nose, turns no tighter than it can, its wheels on the deck. */
function assertTowed(legs, from, to, label) {
  assert.ok(legs, `${label}: a way`);
  assert.ok(G.gap(legs[0][0], from) < 0.05 && turned(legs[0][0], from) < 0.1, `${label}: from there`);
  assert.ok(G.gap(legs.at(-1).at(-1), to) < 0.05 && turned(legs.at(-1).at(-1), to) < 0.1, `${label}: to there`);
  for (const [n, leg] of legs.entries()) {
    if (n > 0) assert.deepEqual(leg[0], legs[n - 1].at(-1), `${label}: no jump between legs`);
    for (let i = 1; i < leg.length; i += 1) {
      const [a, b] = [leg[i - 1], leg[i]], m = G.gap(a, b);
      assert.ok(m < 2.6, `${label}: no jump of ${m} m`);
      if (m < 0.3) continue;
      assert.ok(turned(a, b) / m < 13, `${label}: turns ${turned(a, b) / m} degrees a metre`);
      const course = { h: Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI }, side = Math.min(turned(course, a), turned(course, { h: a.h + 180 }));
      assert.ok(side < 20, `${label}: goes sideways, ${side} degrees`);
      for (const [m, side] of [[5, 0], [-2, 1.6], [-2, -1.6]]) { const w = nose(b, m), x = nose({ ...b, h: b.h + 90, f: w.f, r: w.r }, side); assert.ok(G.isOnDeck(plan, x), `${label}: a wheel over the edge at ${x.f.toFixed(1)} ${x.r.toFixed(1)}`); }
    }
  }
}

test('a whole respot, there and back: every jet gets a way clear of the others, and it ends parked as the place says', () => {
  const types = ['F14', 'FA18', 'F14', 'FA18', 'FA18', 'F14', 'FA18', 'FA18', 'FA18', 'FA18', 'S3', 'FA18', 'E2'];
  for (const [before, after] of [['LAUNCH', 'RECOVERY'], ['RECOVERY', 'LAUNCH']]) {
    const deck = types.map((type, i) => at(plan.order[before][i], type)), goals = plan.order[after].slice(0, types.length);
    const next = types.map((_, i) => i).sort((a, b) => (after === 'LAUNCH' ? deck[a].f - deck[b].f : deck[b].f - deck[a].f));
    for (const [n, i] of next.entries()) {
      const to = at(goals[n]), others = deck.filter((_, j) => j !== i), legs = find(deck[i], to, others);
      assertTowed(legs, deck[i], to, `${before} ${plan.order[before][i]} to ${goals[n]}`);
      deck[i] = { ...to, type: types[i] };
    }
  }
});

test('it goes round what stands on its way, and round what is shut; walled in it gets none', () => {
  const from = at('12'), to = at('14'), plain = find(from, to);
  const [mid] = [W.along(plain, W.lengthOf(plain) / 2)], jet = { ...mid, type: 'FA18' };
  const round = find(from, to, [jet]);
  assertTowed(round, from, to, 'round a jet');
  assert.ok(round.flat().every(p => G.gap(p, jet) > 8.4), 'not through it');
  const shut = find(from, to, [], { isShut: (p) => G.gap(p, mid) < 12 });
  assertTowed(shut, from, to, 'round a hole');
  assert.ok(shut.flat().every(p => G.gap(p, mid) > 11.9));
  assert.equal(find(from, to, [{ ...to, r: to.r + 3, type: 'FA18' }]), null, 'somebody stands there');
  assert.equal(find(from, to, [], { isShut: (p) => p.r < 22 && p.r > 8 }), null);
});

test('so far along it, and how long it takes', () => {
  const legs = [[{ f: 0, r: 0, h: 350 }, { f: 10, r: 0, h: 10 }], [{ f: 10, r: 0, h: 10 }, { f: 4, r: 0, h: 10 }]];
  assert.equal(W.lengthOf(legs), 16);
  assert.deepEqual(W.along(legs, 5), { f: 5, r: 0, h: 0 });
  assert.deepEqual(W.along(legs, 12), { f: 8, r: 0, h: 10 });
  assert.deepEqual(W.along(legs, 99), { f: 4, r: 0, h: 10 });
  assert.equal(W.towedMs(legs), 8000 + 2 * 5000);
});
