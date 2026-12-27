// The wind over the deck and the course into it (docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md §5; ADR 0228).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { deckWind, isWindRight, coursesIntoWind } = require('../src/ship/wind-course.js');
const DECK = { deckDeg: 9, minWindKt: 22 };
const near = (a, b, by = 0.6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const rightOf = (course, from) => ((course - from) % 360 + 540) % 360 - 180;

test('the design\'s examples', () => {
  const [best] = coursesIntoWind({ fromDeg: 250, kt: 10, gustKt: 0 }, DECK);
  near(best.courseDeg, 275); near(best.kt, 18);
  for (const [kt, deg] of [[7, 37], [10, 25], [15, 16], [20, 12]]) near(rightOf(coursesIntoWind({ fromDeg: 90, kt, gustKt: 0 }, DECK)[0].courseDeg, 90), deg);
});

test('it is always a headwind, from every direction and in a gust, down the landing area and little across it', () => {
  for (let fromDeg = 0; fromDeg < 360; fromDeg += 15) for (let kt = 0; kt <= 40; kt += 2) for (const gustKt of [0, 6, 12]) for (const minWindKt of [15, 22, 28]) {
    const wind = { fromDeg, kt, gustKt };
    const all = coursesIntoWind(wind, { deckDeg: 9, minWindKt });
    assert.ok(all.length, `no course for ${JSON.stringify(wind)}`);
    for (const c of all) {
      assert.ok(c.kt >= 5 && c.kt <= 30);
      for (const gust of [0, gustKt]) {
        const over = deckWind(c, wind, 9, gust);
        assert.ok(over.alongKt >= minWindKt - 0.11 && Math.abs(over.crossKt) <= 7.11, JSON.stringify({ wind, c, over }));
        assert.ok(Math.cos(over.relDeg * Math.PI / 180) > 0.8, 'the wind comes over the bow');
      }
    }
    assert.ok(all.every((c, i) => i === 0 || c.cost >= all[i - 1].cost));
  }
});

test('light wind is taken straight ahead, strong wind at steerage way, a gust lowers the target', () => {
  const [light] = coursesIntoWind({ fromDeg: 40, kt: 4, gustKt: 0 }, DECK);
  near(rightOf(light.courseDeg, 40), 0, 0.01); near(light.crossKt, 4.2);
  const [strong] = coursesIntoWind({ fromDeg: 40, kt: 32, gustKt: 0 }, DECK);
  assert.equal(strong.kt, 5); assert.ok(strong.alongKt > 30);
  const [gusty] = coursesIntoWind({ fromDeg: 40, kt: 12, gustKt: 12 }, DECK);
  near(gusty.alongKt, 22, 0.1);
});

test('a ship with a straight deck steers straight into it', () => near(rightOf(coursesIntoWind({ fromDeg: 300, kt: 12, gustKt: 0 }, { deckDeg: 0, minWindKt: 22 })[0].courseDeg, 300), 0, 0.01));

test('what cannot be is empty, what is unknown is null', () => {
  assert.deepEqual(coursesIntoWind({ fromDeg: 0, kt: 0, gustKt: 0 }, { deckDeg: 9, minWindKt: 30 }), []);
  assert.equal(coursesIntoWind(null, DECK), null);
  assert.equal(deckWind({ courseDeg: 0, kt: 5 }, null, 9), null);
  assert.equal(isWindRight(null, 22), null);
});

test('a tailwind is not right', () => {
  const over = deckWind({ courseDeg: 180, kt: 10 }, { fromDeg: 0, kt: 30, gustKt: 0 }, 9);
  assert.ok(over.alongKt < 0);
  assert.equal(isWindRight(over, 22), false);
});
