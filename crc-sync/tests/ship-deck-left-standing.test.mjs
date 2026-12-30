// Players who do nothing where they have to move (src/flight-runtime/ships/deck/left-standing.js, docs/adr/0239), over a fake DCS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { deckKit } from './helpers/deck-kit.mjs';
import { SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { warnLua, removeLua } = require('../src/flight-runtime/ships/deck/left-standing.js');

/** One player stands at `place`; what DCS is told of him, by the minute. */
async function stands(place, { more = {}, staffed = [], minutes = 17, at = {} } = {}) {
  const k = deckKit({ airWing: WING.slice(0, 2), teams: { tugs: 5 } }), told = [], ask = k.deck.evalLua;
  k.deck.evalLua = (lua) => { const [, what] = /^-- deck (warn|remove)\n/.exec(lua) ?? []; if (!what) return ask(lua); told.push([Math.floor(second / 60), what, /in (\d+) minute/.exec(lua)?.[1] ?? null].filter(x => x !== null).join(' ')); return { ok: true }; };
  let second = 0;
  for (const pos of staffed) k.staffed.add(pos);
  const each = k.onSecond;
  k.onSecond = () => { each(); at[second]?.(k); k.leftStanding.tick(); second += 1; };
  k.pilots.set(50, [...place, more]);
  k.start();
  await k.min(minutes);
  return told;
}

test('one who stands in the landing area is warned twice, then removed', async () => {
  const told = await stands([-60, -5]);
  assert.deepEqual(told.slice(0, 3), ['10 warn 5', '14 warn 1', '15 remove']);
});

test('not while somebody works HANDLER', async () => assert.deepEqual(await stands([-60, -5], { staffed: ['CV_HANDLER'] }), []));
test('nor on a parking spot, where nobody told him to go', async () => assert.deepEqual(await stands([-11, 34]), []));

test('one HANDLER wants gone is warned at once and goes a minute later, wherever he stands; not one HANDLER keeps after all', async () => {
  const say = (kind) => (k) => { const { id, side } = k.recordOf(50); assert.equal(k.store.apply({ source: 'controller', hat: 'CV_HANDLER', sessionHats: ['CV_HANDLER'], subjectId: SHIP, fact: 'deckFirst', kind, args: { side: side ?? id }, basedOnVersion: k.fact('deckFirst').version }).refusal, undefined); };
  assert.deepEqual((await stands([-11, 34], { staffed: ['CV_HANDLER'], at: { 60: say('remove') }, minutes: 4 })).slice(0, 2), ['1 warn 1', '2 remove']);
  assert.deepEqual(await stands([-11, 34], { staffed: ['CV_HANDLER'], at: { 60: say('remove'), 90: say('keep') }, minutes: 4 }), ['1 warn 1']);
});

test('DCS removes only a player that stands on the ship', () => {
  const lua = removeLua('a "b"', 'Carrier');
  for (const need of ['getPlayerName', 'inAir', 'getVelocity', 'a \\"b\\"']) assert.ok(lua.includes(need), need);
  assert.ok(lua.indexOf('inAir') < lua.indexOf('destroy') && lua.indexOf('ROLLS') < lua.indexOf('destroy'));
  assert.ok(!warnLua('x', 1).includes('destroy') && warnLua('x', 1).includes('1 minute.'));
});
