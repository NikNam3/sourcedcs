// A clearance limit short of the route's end (src/flight/clearance-limit.js; 4-6-1, 4-6-2; AIM 5-3-8): the aircraft holds there
// until it is cleared on. Flown over the Centers of helpers/centers-kit.mjs, the route all on 35 N.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { flyingKit } from './helpers/centers-kit.mjs';

const require = createRequire(import.meta.url);
const { shortLimitOf, limitHold } = require('../src/flight/clearance-limit.js');
const { onwardFixes } = require('../src/flight/cleared-path.js');
const { haversineM } = require('../src/geo.js');

const WEST = 'CTR_WEST', MID = 'CTR_MID';
const ROUTE = ['WESTA', 'WESTB', 'MIDAA', 'MIDBB'];
const MINUTE = 60;

function limited(limit = 'MIDAA') {
  const k = flyingKit();
  k.signOn(WEST, MID);
  const id = k.fly({ pos: WEST, route: ROUTE, at: { lat: 35, lon: 27.9 } });
  k.run(2);
  if (limit) assert.equal(k.type(WEST, id, `C ${limit}`).ok, true);
  const nm = (name) => { const [a, p] = [k.acOf(id), k.pointOf(name)]; return haversineM(a.lat, a.lon, p.lat, p.lon) / 1852; };
  return { ...k, id, nm, facts: () => k.record(id).facts };
}

test('a limit is short with known route after it', () => {
  const k = limited();
  assert.equal(shortLimitOf(k.facts(), k.pointOf), 'MIDAA');
  assert.deepEqual(limitHold(ROUTE, 'MIDAA', k.pointOf), { fix: 'MIDAA', dir: 'W', legNm: null, legMin: null, turns: 'R', efc: null, noDelay: false, via: null });
  assert.equal(limitHold(ROUTE, 'WESTA', k.pointOf).dir, null);
  for (const text of ['C MIDBB', 'C LTAG']) {
    k.type(WEST, k.id, text);
    assert.equal(shortLimitOf(k.facts(), k.pointOf), null, text);
  }
  assert.equal(shortLimitOf(null, k.pointOf), null);
});

test('it holds at the limit, right turns on the course it came, until cleared on', () => {
  for (const onward of ['cleared', 'undone']) {
    const k = limited();
    let over = 0; let away = true; let east = 0;
    k.run(45 * MINUTE, () => {
      if (k.nm('MIDAA') < 1.5 && away) { over += 1; away = false; } else if (k.nm('MIDAA') > 5) away = true;
      if (over) east = Math.max(east, k.nm('MIDAA'));
      assert.ok(!k.acOf(k.id).flown.behind.includes('MIDAA'));
      return false;
    });
    assert.ok(over >= 2 && east < 15, `${over} times over it, ${east} NM away`);
    assert.deepEqual(onwardFixes(k.facts(), k.acOf(k.id).flown, k.pointOf), ['MIDAA', 'MIDBB'], 'who looks ahead sees the way on');
    if (onward === 'cleared') assert.equal(k.type(WEST, k.id, 'C MIDBB').ok, true);
    else assert.equal(k.flight.commands.undo({ hat: WEST, sessionHats: [WEST], subjectId: k.id }).ok, true);
    assert.ok(k.run(20 * MINUTE, () => k.nm('MIDBB') < 2), onward);
  }
});

test('it slows for the hold 3 minutes before the limit, not sooner (AIM 5-3-8)', () => {
  const k = limited(); // 200 NM ahead
  k.run(9 * MINUTE);
  assert.ok(k.nm('MIDAA') > 80 && k.acOf(k.id).kt === 480, `${k.nm('MIDAA')} NM ${k.acOf(k.id).kt} kt`);
  assert.ok(k.run(30 * MINUTE, () => k.nm('MIDAA') < 1.5));
  assert.ok(k.acOf(k.id).kt < 440, `${k.acOf(k.id).kt} kt over the fix`);
});

test('a limit behind it: back to it, and undone straight on', () => {
  const k = limited(null);
  k.run(15 * MINUTE);
  assert.ok(k.acOf(k.id).flown.behind.includes('WESTB'));
  k.type(WEST, k.id, 'C WESTB');
  assert.ok(k.run(15 * MINUTE, () => k.nm('WESTB') < 2));
  k.flight.commands.undo({ hat: WEST, sessionHats: [WEST], subjectId: k.id });
  assert.ok(k.run(25 * MINUTE, () => k.nm('MIDAA') < 2));
});

test('an automatic Center clears it on to the end of its route, a human does not have it done for them', () => {
  const k = limited();
  k.run(5 * MINUTE);
  assert.deepEqual(k.acts, []);
  k.signOff(WEST);
  assert.ok(k.run(2 * MINUTE, () => k.acts.length > 0));
  assert.deepEqual(k.acts[0], [WEST, 'C MIDBB']);
  k.run(MINUTE);
  assert.equal(k.acts.filter(([, what]) => what.startsWith('C ')).length, 1);
  assert.deepEqual(k.refusals(), []);
});
