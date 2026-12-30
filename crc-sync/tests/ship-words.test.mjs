// The typed words of a ship and her catapults (carrier backend 1, Task 9), and what is offered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, cat, SHIP } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { parseEntry } = require('../src/flight/grammar/index.js');
const { suggestFor } = require('../src/flight/suggest/index.js');
const { optionsFor } = require('../src/flight/options.js');
const { newFlight } = require('../src/flight/record.js');

const MIN = 60_000;
const T = (h, m) => (h * 60 + m) * MIN;
const k = shipKit({ now: T(13, 30) });
const parse = (text, subjectId = SHIP, kit = k) => parseEntry(text, { ...kit.ctx(), world: kit.world(), subjectId, hat: 'CV_PRIFLY' });

const ROWS = [
  ['win launch', 'airPlan', 'add', { kind: 'LAUNCH' }],
  ['WIN RECOVERY 1420 20M E3', 'airPlan', 'add', { kind: 'RECOVERY', startAt: T(14, 20), minutes: 20, event: 3 }],
  ['WIN BOTH E3 30M', 'airPlan', 'add', { kind: 'BOTH', minutes: 30, event: 3 }],
  ['CHG W2 1430', 'airPlan', 'change', { window: 'W2', startAt: T(14, 30) }],
  ['CHG W2 25M', 'airPlan', 'change', { window: 'W2', minutes: 25 }],
  ['CLOSE W1', 'airPlan', 'close', { window: 'W1' }],
  ['X WIN W2', 'airPlan', 'cancel', { window: 'W2' }],
  ['PREP', 'landingArea', 'prepare', {}],
  ['RDY', 'landingArea', 'ready', {}],
  ['FOUL 5', 'landingArea', 'foul', { minutes: 5 }],
  ['MINWIND 25', 'landingArea', 'minWind', { kt: 25 }],
  ['CASE 3', 'flyingCase', 'recovery', { case: 3 }],
  ['LCASE 1', 'flyingCase', 'launch', { case: 1 }],
  ['DELTA 6', 'delta', 'give', { minutes: 6 }],
];
for (const [text, fact, kind, args] of ROWS) test(text, () => assert.deepEqual(parse(text), { fact, kind, args }));

test('LCH and SEC on a catapult', () => {
  assert.deepEqual(parse('LCH', cat(3)), { fact: 'catapult', kind: 'launch', args: {} });
  assert.deepEqual(parse('SEC', cat(3)), { fact: 'catapult', kind: 'secure', args: {} });
});

test('words that are not understood', () => {
  for (const text of ['WIN', 'WIN PARTY', 'WIN LAUNCH 0140', 'CHG W1 0140', 'WIN LAUNCH 2560', 'WIN LAUNCH 1400 1500', 'WIN LAUNCH SOON', 'CHG W1', 'CHG', 'CHG W1 E3', 'CLOSE', 'CLOSE W1 W2', 'FOUL', 'FOUL SOON', 'PREP NOW', 'CASE', 'CASE III', 'DELTA', 'DELTA 6 8']) {
    assert.equal(parse(text).refusal, 'BAD_ARGS', text);
  }
});

test('a ship\'s word on a flight is not known', () => {
  const kit = shipKit();
  kit.setWorld({ ...kit.world(), flights: { f1: newFlight({ id: 'f1', callsign: 'DAGGER1', rules: 'IFR', init: { surface: { airborne: false } } }) } });
  for (const text of ['LCH', 'RDY', 'WIN LAUNCH', 'CASE 1']) assert.equal(parse(text, 'f1', kit).refusal, 'UNKNOWN_TOKEN', text);
});

const offered = (kit, id, hat) => suggestFor(kit.world(), id, hat, [hat], kit.ctx()).map(s => s.text);

test('a catapult is offered LCH only when it may launch', () => {
  const kit = shipKit({ now: T(14, 0) });
  assert.deepEqual(offered(kit, cat(3), 'CV_PRIFLY'), []);
  kit.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind: 'BOTH' });
  kit.event(SHIP, 'airPlan', 'open', { window: 'W1' });
  assert.deepEqual(offered(kit, cat(3), 'CV_PRIFLY'), ['LCH']);
  assert.deepEqual(offered(kit, cat(3), 'CV_BRIDGE'), []);
  kit.as('CV_PRIFLY', SHIP, 'landingArea', 'prepare');
  assert.deepEqual([offered(kit, cat(1), 'CV_PRIFLY'), offered(kit, cat(3), 'CV_PRIFLY')], [['LCH'], []]);
});

test('each Position is offered its own words on the ship', () => {
  const kit = shipKit({ now: T(14, 0) });
  kit.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind: 'RECOVERY', startAt: T(14, 10) });
  assert.deepEqual(offered(kit, SHIP, 'CV_BRIDGE'), ['CHG W1 ', 'X WIN W1', 'WIN LAUNCH', 'WIN LAUNCH ', 'WIN RECOVERY', 'WIN RECOVERY ', 'WIN BOTH', 'WIN BOTH ']);
  assert.deepEqual(offered(kit, SHIP, 'CV_PRIFLY'), ['PREP', 'MINWIND ', 'CASE 2', 'CASE 3', 'LCASE 1', 'LCASE 2', 'DELTA ']);
  assert.deepEqual(offered(kit, SHIP, 'CV_MARSHAL'), ['MRAD ', 'DELTA ']);
  assert.deepEqual(offered(kit, SHIP, 'CV_DEP'), ['DRAD ']);
});

test('who may write is said with each field', () => {
  const kit = shipKit();
  const may = (id, hat) => Object.entries(optionsFor(kit.world(), id, hat, [hat], kit.ctx())).filter(([, d]) => d?.writable).map(([n]) => n).sort();
  assert.deepEqual(may(SHIP, 'CV_BRIDGE'), ['airPlan', 'ownFormations', 'shipOrder']);
  assert.deepEqual(may(SHIP, 'CV_PRIFLY'), ['airPlan', 'deckLights', 'delta', 'flyingCase', 'landingArea']);
  assert.deepEqual(may(SHIP, 'CV_DEP'), ['shipNumbers']);
  assert.deepEqual(may(cat(1), 'CV_PRIFLY'), ['catapult']);
});

test('the Delta is PRIFLY\'s to write in Case I only', () => {
  const k = shipKit();
  const isWritable = () => optionsFor(k.world(), SHIP, 'CV_PRIFLY', ['CV_PRIFLY'], k.ctx()).delta.writable;
  assert.equal(isWritable(), true);
  assert.equal(k.type('CV_PRIFLY', SHIP, 'CASE 3').refusal, undefined);
  assert.equal(isWritable(), false);
});
