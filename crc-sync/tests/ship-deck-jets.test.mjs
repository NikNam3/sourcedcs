/* The cold jets on a ship's deck (facts deckJets and deckCrew, flight/ship/deck-due.js; state page J, B, E; ADR 0227). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING, cat } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { deckInputs } = require('../src/flight/ship/deck-due.js');
const { deckOf, inLandingArea, onCatapult, nextSpot } = require('../src/flight/ship/deck/room.js');
const { underWay, minutesFor } = require('../src/flight/ship/deck/tows.js');
const { layoutFor, isInWay } = require('../src/flight/ship/deck/layout.js');
const { gapOf } = require('../src/flight/ship/deck/outline.js');
const { gap, placeAt } = require('../src/flight/ship/deck/geometry.js');
const { findWay } = require('../src/flight/ship/deck/way.js');
const { areWheelsOn } = require('../src/flight/ship/deck/way-room.js');
const { deckView } = require('../src/flight/ship/deck-view.js');
const { suggestFor } = require('../src/flight/suggest/index.js');
const { shipInputs } = require('../src/flight/ship/due.js');

const ON_DECK = WING.length - 1; // all of them but the helicopter
const MORE = Object.freeze([...WING, ...['500', '501', '502', '503', '504', '505'].map(side => ({ side, type: 'FA18' })), { side: '110', type: 'F14' }]); // more than the deck holds: 21 and the four spots kept
const HANDLER = 'CV_HANDLER', PRIFLY = 'CV_PRIFLY', BRIDGE = 'CV_BRIDGE', SEC = 1000, MIN = 60 * SEC;
const ok = (out) => { assert.equal(out.refusal, undefined, `${JSON.stringify(out.refusal)} ${out.detail ?? ''}`); return out; };

/** A deck whose clock runs in steps of a second; `units` are the players DCS shows. */
function deck({ file = deckFile(), hand = false, start = true } = {}) {
  const k = shipKit({ files: [file] });
  k.units = { here: [], left: [] };
  k.lookups.deckUnits = () => k.units;
  k.jets = () => k.fact(SHIP, 'deckJets').values.jets;
  k.jet = (side) => k.jets()[side];
  k.lifts = () => k.fact(SHIP, 'deckJets').values.lifts;
  k.deck = () => deckOf(k.world(), SHIP, k.lookups);
  k.count = (state) => Object.values(k.jets()).filter(j => j.state === state).length;
  k.say = (text, hat = HANDLER) => k.type(hat, SHIP, text);
  k.pass = () => { for (let n = 0; n < 60; n++) { const [due] = [...shipInputs(k.world(), k.lookups, k.now()), ...deckInputs(k.world(), SHIP, k.lookups, k.now())]; if (!due) return; ok(k.apply(due)); } assert.fail('it never comes to rest'); };
  k.run = (minutes, until = () => false) => { const end = k.now() + minutes * MIN; while (k.now() < end && !until()) { k.at(k.now() + SEC); k.pass(); } return k; };
  if (hand) ok(k.say('DECK HAND'));
  if (start) k.pass();
  return k;
}
/** Stopped now it would stand in the middle of the deck. */
const isStrandedAt = (k, side) => { const { f, r } = underWay(k.deck(), side, k.now()); return Math.abs(f) < 60 && Math.abs(r) < 15; };
const apart = (k) => { const all = Object.values(k.jets()).filter(j => j.state === 'STANDING'); for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(gapOf({ ...a.at, type: a.type }, { ...b.at, type: b.type }) >= 0.5, JSON.stringify([a, b])); };
const isAllClear = (k) => assert.deepEqual(Object.entries(k.jets()).filter(([, j]) => isInWay(k.deck(), j)).map(([side]) => side), []);
const isDone = (k) => !k.fact(SHIP, 'deckJets').values.isRespotDue && !Object.values(k.jets()).some(j => j.queue !== null || ['TOWED', 'RIDING'].includes(j.state)) && Object.values(k.lifts()).every(l => l.state === 'AT_DECK');

test('the air wing stands as for a launch, the rest is below; nobody works a deck DCS shows nothing of', () => {
  const k = deck();
  assert.deepEqual([k.count('STANDING'), k.count('HANGAR')], [ON_DECK, WING.length - ON_DECK]);
  apart(k);
  isAllClear(k);
  assert.deepEqual([1, 2].map(n => onCatapult(k.deck(), n).blocked), [[], []]);
  assert.equal(nextSpot(k.deck(), 'FA18'), 5);
  const many = deck({ file: deckFile({ airWing: MORE }) });
  assert.deepEqual([many.count('STANDING'), many.count('HANGAR')], [21, MORE.length - 21]);
  apart(many);
  const off = deck({ file: deckFile({ orders: false }) });
  assert.deepEqual(off.jets(), {});
  assert.equal(off.say('RESPOT RECOVERY').refusal, 'DECK_NOT_WORKED');
  assert.equal(deck({ start: false }).say('TOW 403 BS1').refusal, 'BAD_ARGS');
});

test('a respot for a recovery clears the landing area, as many tows at once as have a clear way', () => {
  const k = deck({ hand: true }), before = k.deck(), estimate = minutesFor(before, layoutFor(before, 'RECOVERY'));
  ok(k.say('RESPOT RECOVERY'));
  k.pass();
  let most = 0;
  k.run(20, () => { most = Math.max(most, k.count('TOWED')); return isDone(k); });
  assert.ok(most > 4, `${most} at once`);
  assert.ok(Math.abs(k.now() / MIN - estimate) < 5, `${k.now() / MIN} min, thought ${estimate}`);
  assert.deepEqual(inLandingArea(k.deck()), []);
  assert.equal(k.count('STANDING'), ON_DECK);
  apart(k);
  isAllClear(k);
});

test('a jet that waits on a catapult for its tow away blocks it until it has gone, and one on its way there does already', () => {
  const k = deck({ hand: true }), blocked = (no) => onCatapult(k.deck(), no).blocked.map(b => b.side);
  ok(k.say('TOW 405 BS1')); // at the end of catapult 1's track
  assert.deepEqual(blocked(1), ['405'], 'it goes there');
  k.run(5, () => k.jet('405').state === 'STANDING' && k.jet('405').queue === null);
  ok(k.say('TOW 405 13'));
  assert.deepEqual([k.jet('405').state, k.jet('405').queue !== null], ['STANDING', true]);
  assert.deepEqual(blocked(1), ['405'], 'it still stands there');
  k.run(1, () => k.jet('405').state === 'TOWED');
  assert.deepEqual(blocked(1), []);
});

test('one whose tow is broken off on the open deck is fetched before the rest of the line', () => {
  const k = deck({ hand: true }), towed = () => Object.keys(k.jets()).filter(s => k.jet(s).state === 'TOWED');
  ok(k.say('RESPOT RECOVERY'));
  k.run(10, () => towed().length >= 4 && towed().some(s => isStrandedAt(k, s)));
  const side = towed().find(s => isStrandedAt(k, s)), waiting = Object.keys(k.jets()).filter(s => k.jet(s).queue !== null);
  assert.ok(waiting.length > 0, 'others wait');
  ok(k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'halt', args: { side } }));
  assert.deepEqual([k.jet(side).state, k.jet(side).queue > Math.max(...waiting.map(s => k.jet(s).queue))], ['STANDING', true]);
  k.run(4, () => k.jet(side).state === 'TOWED'); // those under way may have to pass it first
  assert.equal(k.jet(side).state, 'TOWED');
  assert.ok(waiting.every(s => k.jet(s).state === 'STANDING' || k.jet(s).since >= k.jet(side).since), 'none of them before it');
});

test('launch and recovery at once: what finds no place goes below by the elevators, two at a time', () => {
  const k = deck({ hand: true });
  ok(k.say('RESPOT BOTH'));
  k.run(25, () => isDone(k));
  assert.ok(isDone(k));
  assert.ok(k.count('HANGAR') >= 3 && k.count('STANDING') >= 11, `${k.count('STANDING')} on deck`);
  apart(k);
  isAllClear(k);
});

test('HANDLER: a tow snaps to a place, takes its time, is stopped on its way', () => {
  const k = deck({ hand: true });
  assert.equal(k.say('TOW 405 BS1', PRIFLY).refusal, 'NOT_WRITER');
  assert.equal(k.say('TOW 405 10').refusal, 'NO_ROOM_ON_DECK');
  assert.equal(k.say('TOW 405 140/30/0').detail, 'off the deck');
  assert.equal(k.say('TOW 405 NOWHERE').refusal, 'BAD_ARGS');
  assert.equal(k.say('TOW 999 BS1').refusal, 'BAD_ARGS');
  ok(k.say('TOW 405 144/12/0'));
  assert.deepEqual(k.jet('405').to, { f: 148.3, r: 10.5, h: -131 });
  k.run(1);
  assert.equal(k.jet('405').state, 'TOWED');
  ok(k.say('TOWSTOP 405'));
  assert.equal(k.jet('405').state, 'STANDING');
  assert.equal(k.jet('405').at.f > -100 && k.jet('405').at.f < 130, true, 'on its way');
  k.run(1);
  assert.equal(k.jet('405').state, 'STANDING', 'HANDLER works alone: it stays');
  ok(k.say('TURN 405 45'));
  assert.equal(k.jet('405').at.h, 45);
  ok(k.say('TOW 405 BS1'));
  k.run(4);
  assert.deepEqual([k.jet('405').state, k.jet('405').at.f], ['STANDING', 148.3]);
});

test('no jet is put with a wheel over the edge; one that stands there gets away', () => { // 721 on 2026-12-27: dropped at 55/36, it waited nine minutes
  const k = deck({ hand: true }), wheels = (p) => areWheelsOn(k.deck().plan, p);
  ok(k.say('TOW 405 55/36/0'));
  assert.ok(wheels(k.jet('405').to), 'moved in');
  assert.ok(gap(k.jet('405').to, { f: 55, r: 36 }) <= 3);
  k.run(6, () => k.jet('405').queue === null && k.jet('405').state === 'STANDING');
  ok(k.say('TOW 405 BP4'));
  k.run(6, () => k.jet('405').at.f > 100);
  assert.equal(k.jet('405').at.f, 105);
  const over = { f: 55, r: 36, h: 0 };
  assert.equal(wheels(over), false);
  for (const name of ['BP1', 'BP4', 'BS4', '9']) assert.ok(findWay({ plan: k.deck().plan, from: over, to: placeAt(k.deck().plan, name), type: 'S3', others: [], isShut: () => false }), name);
});

test('a short tow is one too: the place it stands on does not draw it back', () => {
  const k = deck({ hand: true });
  ok(k.say('TOW 405 BS1'));
  k.run(6, () => k.jet('405').at.f === 148.3);
  ok(k.say('TOW 405 152/10/229'));
  assert.deepEqual(k.jet('405').to, { f: 152, r: 10, h: 229 });
  ok(k.say('TOWSTOP 405'));
  ok(k.say('TOW 405 147/10/229'));
  assert.deepEqual(k.jet('405').to, { f: 148.3, r: 10.5, h: -131 }, 'hardly moved: as it stood');
});

test('no way: the view says so and names who is in it; nothing while somebody still moves', () => {
  const k = deck({ hand: true }), view = () => deckView(k.world(), SHIP, k.lookups, k.now()), all = k.fact(SHIP, 'deckJets').values;
  const at = { 302: 'BS3', 316: 'BS2', 321: 'BS1', 400: 'BP2', 407: 'BP3' };
  for (const [side, j] of Object.entries(all.jets)) Object.assign(j, at[side] ? { state: 'STANDING', at: placeAt(k.deck().plan, at[side]) } : { state: 'HANGAR', at: null });
  ok(k.say('TOW 316 13'));
  assert.deepEqual(view().noWay, {});
  k.run(5 / 60); // before one of those round it makes way (stuck.js)
  assert.equal(k.jet('316').state, 'STANDING');
  assert.deepEqual(Object.keys(view().noWay), ['316']);
  for (let n = 0; n < 8; n += 1) view();
  assert.deepEqual(view().noWay['316'], ['302', '407'], 'they are asked one by one');
  ok(k.say('TOW 302 12'));
  k.run(6, () => k.jet('316').state === 'TOWED');
  assert.equal(k.jet('316').state, 'TOWED', 'open when that one is away');
});

test('an elevator: down with the jet in 20 seconds, up again in 27; and up with one from below', () => {
  const k = deck({ hand: true });
  for (const side of Object.keys(k.jets()).filter(s => k.jet(s).state === 'STANDING' && !['405', '407', '410'].includes(s))) ok(k.say(`AWAY ${side}`)); // the hangar holds 17
  ok(k.say('TOW 405 60/-6/180')); // the nearest elevator is 1 then
  k.run(5, () => k.jet('405').state === 'STANDING' && k.jet('405').queue === null);
  ok(k.say('LOWER 405'));
  assert.equal(k.say('LOWER 405').refusal, 'BAD_TRANSITION');
  k.run(5, () => k.jet('405').state === 'RIDING');
  const { lift } = k.jet('405');
  assert.equal(k.lifts()[lift].state, 'GOING_DOWN');
  k.run(20 / 60);
  assert.deepEqual([k.jet('405').state, k.lifts()[lift].state], ['HANGAR', 'AT_HANGAR'], 'it waits until the jet has rolled off');
  k.run(3, () => k.lifts()[lift].state === 'GOING_UP');
  assert.deepEqual([k.jet('405').lift, k.jet('405').at.h], [null, 90], 'at its place');
  k.run(27 / 60);
  assert.equal(k.lifts()[lift].state, 'AT_DECK');
  ok(k.say('RAISE 405'));
  assert.equal(k.say('RAISE 405').refusal, 'BAD_TRANSITION');
  k.run(20 / 60);
  assert.deepEqual([k.jet('405').state, k.lifts()['1'].state], ['HANGAR', 'AT_HANGAR'], 'it rolls on');
  k.run(3, () => k.jet('405').state === 'RIDING');
  k.run(29 / 60);
  assert.deepEqual([k.jet('405').state, k.lifts()['1'].state], ['STANDING', 'AT_DECK']);
  ok(k.say('TOW 405 11'));
  const next = Object.keys(k.jets()).find(s => k.jet(s).state === 'HANGAR' && k.jet(s).lift === null);
  ok(k.say(`RAISE ${next}`));
  assert.equal(k.jet(next).lift, '4', '1 and 3 are parked on');
});

test('a plan made and taken back at once sends nobody below but who is on an elevator; what HANDLER lowers still goes', () => {
  const k = deck(), idle = () => !Object.values(k.jets()).some(j => j.queue !== null || ['TOWED', 'RIDING'].includes(j.state) || j.isBelow);
  for (const side of ['405', '407']) ok(k.say(`LOWER ${side}`)); // in front
  ok(k.type(BRIDGE, SHIP, 'WIN BOTH 0030'));
  k.run(0.1);
  assert.ok(Object.values(k.jets()).filter(j => j.isBelow).length > 0, 'some go below for both at once');
  ok(k.type(BRIDGE, SHIP, 'X WIN W1'));
  ok(k.type(BRIDGE, SHIP, 'WIN LAUNCH 0100'));
  k.run(12, idle);
  assert.ok(idle());
  assert.equal(k.fact(SHIP, 'deckJets').values.setFor, 'LAUNCH');
  assert.deepEqual(['405', '407'].map(s => k.jet(s).state), ['HANGAR', 'HANGAR']);
  assert.ok(k.count('STANDING') >= 12, `${k.count('STANDING')} on deck`);
  apart(k);
  isAllClear(k);
});

test('an elevator with a spot kept for players carries nobody once one of them could appear on it; who must go below for a launch gets another one cleared', () => {
  const k = deck({ hand: true }), used = new Set(), idle = () => isDone(k) && !Object.values(k.jets()).some(j => j.isBelow), [f, r, h] = k.lookups.deckPlanOf(SHIP).plan.spots[5];
  k.units = { here: [{ unit: 71, type: 'F-14B', f, r, h }], left: [] }; // the next ones but one come to 7 and 8, on elevator 4
  for (const t of ['405 11', '407 12', '410 9']) ok(k.say(`TOW ${t}`));
  k.run(8, idle);
  assert.equal(k.say('LOWER 403').refusal, 'NO_ELEVATOR', '1 and 3 are parked on, 2 and 4 are the players\'');
  ok(k.say('LOWER 405'));
  k.run(1);
  assert.deepEqual(deckView(k.world(), SHIP, k.lookups, k.now()).noWay['405'], ['407'], 'it cannot go with one beside it that stays');
  ok(k.say('LOWER 407'));
  k.run(8, idle);
  assert.deepEqual(['405', '407'].map(s => k.jet(s).state), ['HANGAR', 'HANGAR']);
  k.units = { here: [], left: [] };
  ok(k.say('RAISE 405'));
  k.run(8, idle);
  ok(k.say('RESPOT RECOVERY'));
  k.run(15, idle);
  const [front] = Object.keys(k.jets()).filter(s => k.jet(s).state === 'STANDING').sort((a, b) => k.jet(b).at.f - k.jet(a).at.f); // on the bow: it has to leave
  ok(k.say(`DOWN ${front}`));
  ok(k.say('RESPOT LAUNCH'));
  k.run(25, () => { for (const [no, l] of Object.entries(k.lifts())) if (l.state !== 'AT_DECK') used.add(no); return idle(); });
  assert.ok(idle(), JSON.stringify(Object.entries(k.jets()).filter(([, j]) => j.queue !== null)));
  assert.equal(k.jet(front).state, 'HANGAR');
  assert.ok(k.count('STANDING') >= 12, `${k.count('STANDING')} on deck`);
  assert.ok(used.size > 0 && !used.has('2'), [...used].join());
});

test('marks; a broken jet goes below first', () => {
  const k = deck({ hand: true });
  ok(k.say('DOWN 403'));
  assert.equal(k.say('DOWN 403').refusal, 'BAD_TRANSITION');
  ok(k.say('SPARE 410'));
  ok(k.say('X SPARE 410'));
  assert.deepEqual([k.jet('403').mark, k.jet('410').mark], ['DOWN', null]);
  assert.deepEqual(layoutFor(k.deck(), 'RECOVERY')[0], { side: '403', to: null });
});

test('the landing area is not READY with a jet in it, and no tow crosses it while it is', () => {
  const k = deck({ hand: true });
  ok(k.say('RESPOT RECOVERY'));
  k.run(20, () => isDone(k));
  const [jet, other] = Object.keys(k.jets()).filter(s => k.jet(s).state === 'STANDING').sort((a, b) => k.jet(a).at.f - k.jet(b).at.f); // nobody stands before them
  ok(k.type(BRIDGE, SHIP, 'WIN RECOVERY'));
  k.at(k.now() + SEC);
  k.pass();
  ok(k.say('PREP', PRIFLY));
  ok(k.say(`TOW ${jet} -80/-5/0`));
  k.run(4, () => k.jet(jet).state === 'STANDING' && k.jet(jet).queue === null);
  assert.deepEqual(k.say('RDY', PRIFLY), { ...k.say('RDY', PRIFLY), refusal: 'LANDING_AREA_FOUL', detail: jet });
  ok(k.say(`AWAY ${jet}`));
  ok(k.say('RDY', PRIFLY));
  ok(k.say(`TOW ${other} L2`));
  k.run(1);
  assert.equal(k.jet(other).state, 'STANDING', 'every way crosses it');
  ok(k.say('FOUL 5', PRIFLY));
  k.run(0.5, () => k.jet(other).state === 'TOWED');
  assert.equal(k.jet(other).state, 'TOWED');
});

test('a player takes a jet of the wing, from below first, and leaves it where he stood', () => {
  const k = deck({ hand: true, file: deckFile({ airWing: MORE }) }), below = (type) => Object.keys(k.jets()).find(s => k.jet(s).state === 'HANGAR' && k.jet(s).type === type), at = { f: -11, r: 34, h: -90 };
  k.units = { here: [{ unit: 71, type: 'FA-18C_hornet', ...at }], left: [] };
  const his = below('FA18');
  k.pass();
  assert.deepEqual([k.jet(his).state, k.jet(his).unit], ['OUT', 71]);
  assert.equal(nextSpot(k.deck(), 'FA18'), 6);
  assert.equal(nextSpot(k.deck(), 'F14'), 7, 'spot 5 is taken; it needs the one beside it too');
  k.units = { here: [], left: [{ unit: 71, at, isLanded: false }] };
  k.pass();
  assert.deepEqual([k.jet(his).state, k.jet(his).at], ['STANDING', { ...at, h: 270 }]);
  const flown = below('F14') ?? '100';
  k.units = { here: [{ unit: 72, type: 'F-14B', f: 0, r: 0, h: 0 }], left: [] };
  k.pass();
  k.units = { here: [], left: [{ unit: 72, at: null, isLanded: false }] };
  k.pass();
  assert.equal(k.jet(flown).state, 'HANGAR', 'he was flying');
  k.units = { here: [{ unit: 73, type: 'S-3B Tanker', f: 0, r: 0, h: 0 }], left: [] };
  k.pass();
  assert.equal(k.jet('721').state, 'STANDING', 'the recovery tanker is no jet of the wing');
});

test('AUTO: the deck is set for what comes, a spot is always free, and a jet left on one is towed away', () => {
  const k = deck();
  ok(k.type(BRIDGE, SHIP, 'WIN RECOVERY 0100'));
  k.run(20, () => k.now() > 5 * MIN && isDone(k));
  assert.equal(k.fact(SHIP, 'deckJets').values.setFor, 'RECOVERY');
  assert.deepEqual(inLandingArea(k.deck()), []);
  assert.ok(nextSpot(k.deck(), 'FA18') !== null);
  const at = { f: -11, r: 34, h: -90 };
  k.units = { here: [{ unit: 71, type: 'FA-18C_hornet', ...at }], left: [] };
  k.pass();
  const his = Object.keys(k.jets()).find(s => k.jet(s).unit === 71);
  k.units = { here: [], left: [{ unit: 71, at, isLanded: false }] };
  k.run(6);
  assert.notEqual(k.jet(his).at?.f, -11);
  assert.equal(nextSpot(k.deck(), 'FA18'), 5);
});

test('both at once: with more pilots to land, fewer cold jets stay where they will park', () => {
  const stay = (landers) => { const d = { ...deck().deck(), landers }; return ON_DECK - layoutFor(d, 'BOTH').filter(m => m.to === null).length; };
  assert.deepEqual([stay(0) > stay(6), stay(6) >= 7], [true, true], `${stay(0)} ${stay(6)}`);
});

test('AUTO in quiet time: a broken jet goes below and a ready one comes up; nothing of it shortly before a window, nor against HANDLER', () => {
  const k = deck({ file: deckFile({ airWing: MORE }) }), idle = () => !Object.values(k.jets()).some(j => j.queue !== null || ['TOWED', 'RIDING'].includes(j.state) || j.lift !== null);
  k.run(3);
  const [front, next] = Object.keys(k.jets()).filter(s => k.jet(s).state === 'STANDING').sort((a, b) => k.jet(b).at.f - k.jet(a).at.f);
  assert.equal(k.count('STANDING'), 21, 'full: nothing to do');
  ok(k.say(`DOWN ${front}`));
  k.run(20);
  assert.deepEqual([k.jet(front).state, idle()], ['HANGAR', true]);
  assert.ok(k.count('STANDING') >= 20, `${k.count('STANDING')}: those that stood on the elevator went first, one came up`);
  isAllClear(k);
  assert.ok(nextSpot(k.deck(), 'FA18') !== null);
  apart(k);
  ok(k.say(`AWAY ${next}`));
  k.run(15);
  assert.equal(k.jet(next).state, 'HANGAR', 'HANDLER wants it below: another one comes up');
  const late = deck();
  ok(late.type(BRIDGE, SHIP, 'WIN LAUNCH 0006'));
  ok(late.say('DOWN 405'));
  late.run(2);
  assert.equal(late.jet('405').state, 'STANDING', 'no time for it');
});

test('a jet the file names broken begins in the hangar and is ready when its time is over', () => {
  const k = deck({ file: deckFile({ airWing: WING.map(j => (j.side === '403' ? { ...j, downMin: 5 } : j)) }) });
  assert.deepEqual([k.jet('403').state, k.jet('403').mark], ['HANGAR', 'DOWN']);
  k.run(4);
  assert.equal(k.jet('403').mark, 'DOWN');
  k.run(2);
  assert.equal(k.jet('403').mark, null);
});

test('the words of the deck are offered to HANDLER only', () => {
  const k = deck({ hand: true });
  for (const [side, j] of Object.entries(k.jets())) if (j.state === 'STANDING' && side !== '403') ok(k.say(`AWAY ${side}`)); // every elevator is parked on for a launch
  const words = (hat) => suggestFor(k.world(), SHIP, hat, [hat], k.ctx()).map(w => w.text);
  for (const w of ['TOW ', 'LOWER ', 'RAISE ', 'AWAY ', 'SPARE ', 'DOWN ', 'RESPOT RECOVERY', 'DECK AUTO']) assert.ok(words(HANDLER).includes(w), w);
  assert.ok(!words(PRIFLY).includes('TOW '));
});

test('a full deck clears for a recovery and packs again for a launch: nobody shuts the bow for the others', () => {
  for (const setFor of ['RECOVERY', 'LAUNCH']) {
    const k = deck({ hand: true });
    if (setFor === 'LAUNCH') { ok(k.say('RESPOT RECOVERY')); k.run(20, () => isDone(k)); }
    ok(k.say(`RESPOT ${setFor}`));
    k.run(20, () => isDone(k));
    assert.deepEqual([k.count('STANDING'), k.count('HANGAR'), Object.values(k.jets()).filter(j => isInWay(k.deck(), j)).length], [ON_DECK, WING.length - ON_DECK, 0], setFor);
    apart(k);
  }
});

test('a catapult does not open while something stands in its way, and says what; one that launches stays open', () => {
  const k = deck({ hand: true });
  ok(k.say('TOW 405 BS1')); // at the end of catapult 1's track
  k.run(5, () => k.jet('405').state === 'STANDING' && k.jet('405').queue === null);
  ok(k.as(BRIDGE, SHIP, 'airPlan', 'add', { kind: 'LAUNCH', startAt: k.now(), minutes: 30, event: 1 }));
  k.pass();
  const out = k.as(PRIFLY, cat(1), 'catapult', 'launch');
  assert.deepEqual([out.refusal, out.detail], ['CATAPULT_BLOCKED', '405']);
  ok(k.as(PRIFLY, cat(3), 'catapult', 'launch'));
  k.units = { here: [{ unit: 9, type: 'FA-18C_hornet', f: 20, r: -26, h: -5 }], left: [] }; // a pilot taxis to catapult 3
  k.pass();
  assert.equal(k.fact(cat(3), 'catapult').state, 'LAUNCHING');
});

test('the tanker is not started while a pilot sits on its catapult, or stands on its way there', () => {
  const k = deck({ hand: true }), { isCatapultClear } = require('../src/flight/ship/deck/to-catapult.js');
  ok(k.as(BRIDGE, SHIP, 'airPlan', 'add', { kind: 'LAUNCH', startAt: k.now(), minutes: 30, event: 1 }));
  k.pass();
  ok(k.as(PRIFLY, cat(1), 'catapult', 'launch'));
  const [f, r, h] = k.deck().plan.spots[5], own = { unit: 1, type: 'S-3B', f, r, h }, onCat = { unit: 9, type: 'FA-18C_hornet', f: 60, r: 18, h: -6 };
  const clear = (...more) => { k.units = { here: [own, ...more], left: [] }; isCatapultClear(k.world(), SHIP, k.lookups, 1); return isCatapultClear(k.world(), SHIP, k.lookups, 1); };
  assert.equal(clear(), true);
  assert.equal(clear(onCat), false, 'somebody sits on it');
  assert.equal(clear({ ...onCat, f: 32, r: 8 }), false, 'somebody stands on its way');
});
