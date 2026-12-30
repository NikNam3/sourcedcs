/* PRIFLY, STATUS BOARD and RACETRACK (panels/ship/{prifly,board,racetrack}/) on a session of the real server. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { keysIn, load, look, placeOf, text, MIN } from './helpers/ship-kit.mjs';
import { comingDown, deckOf, deckReadyAt, isTurnNear, launchable, nextDown, readEven } from '../app/public/js/panels/ship/prifly/prifly-model.js';
import { priflySlots } from '../app/public/js/panels/ship/prifly/prifly-view.js';
import { eventsOf, profileOf } from '../app/public/js/panels/ship/board/board-model.js';
import { boardSlots } from '../app/public/js/panels/ship/board/board-view.js';
import { sortedOut, stretchOf } from '../app/public/js/panels/ship/racetrack/racetrack-model.js';
import { racetrackSlots } from '../app/public/js/panels/ship/racetrack/racetrack-view.js';

const may = () => ({ hat: 'H', reason: '' });
const nobody = () => ({ hat: null, reason: 'PRIFLY' });
const prifly = (more = {}) => priflySlots({ look: look(), may, sure: null, ...more });
/** The lit type of NEXT. */
const nextLit = () => /class="pnext">.*?class="on">(\w+)</s.exec(prifly().keys.text.split('plights')[0])?.[1] ?? null;
const bySide = (side) => look().aircraft.find(a => a.side === side);
const jetOf = (f, side) => f.snapshot.shipAircraft.find(a => a.side === side);
const seenOf = (f, side) => f.picture.jets.find(j => j.id === jetOf(f, side).id);
const open = (f) => Object.assign(placeOf(f).facts.airPlan.values.windows.find(w => w.id === 'W2'), { state: 'OPEN', openedAt: f.now });

test('the beacon is red until the landing area is ready; the gear shows the next type only then', () => {
  load((f) => { jetOf(f, '405').type = 'FA-18C_hornet'; });
  assert.equal(nextDown(look()).side, '405');
  assert.deepEqual(keysIn(prifly().keys).filter(k => k.a === 'beacon').map(k => [k.v, k.isOn]), [['r', true], ['g', false]]);
  assert.equal(nextLit(), null);
  load((f) => { jetOf(f, '405').type = 'FA-18C_hornet'; placeOf(f).facts.landingArea.state = 'READY'; });
  assert.ok(deckOf(look()).isGreen);
  assert.equal(nextLit(), 'FA18');
  assert.match(text(prifly().keys), /DECK CLEAR/);
  load((f) => { placeOf(f).facts.landingArea.state = 'FOUL'; });
  assert.match(text(prifly().keys), /DECK FOUL/);
});

test('the keys: the Cases, the ready time by its name, the window that runs', () => {
  load();
  assert.match(text(prifly().keys), /^WINDOW EVENT – ENDS – CLOSE LAUNCH CASE I II III CATAPULTS LAUNCH 1 2 3 4 RECOVERY CASE I II III BEACON DECK .*CHARLIE \d{4} DELTA – NEXT .*LIGHTS OFF NAV LAUNCH RECOVERY AUTO$/);
  assert.match(text(prifly().least), /MIN WIND 22/);
  assert.ok(keysIn(prifly().keys).find(k => k.a === 'close').isOff);
  load((f) => { open(f); placeOf(f).facts.flyingCase.state = 'CASE_3'; });
  const keys = keysIn(prifly().keys);
  assert.ok(!keys.find(k => k.a === 'close').isOff && keys.find(k => k.a === 'ready').isOff);
  assert.deepEqual(keys.filter(k => k.a === 'recovery' && k.isOn).map(k => k.v), ['3']);
  assert.match(text(prifly().keys), /^WINDOW EVENT R1 ENDS \d{4} \d+:\d\d CLOSE/);
  assert.match(text(prifly().keys), /RAMP/);
  assert.equal(keysIn(prifly({ sure: '2 WAITING' }).keys).find(k => k.a === 'close').text, '2 WAITING');
  assert.ok(keysIn(prifly({ may: nobody }).keys).every(k => k.isOff));
});

test('the deck lights: what is set is lit and takes no press, the others only by the Air Boss', () => {
  const lights = (more) => keysIn(prifly(more).keys).filter(k => k.a === 'lights');
  load((f) => { placeOf(f).facts.deckLights.state = 'LAUNCH'; });
  assert.deepEqual(lights().map(k => [k.v, k.isOn, k.isOff]), [['OFF', false, false], ['NAV', false, false], ['LAUNCH', true, true], ['RECOVERY', false, false], ['AUTO', false, false]]);
  assert.ok(lights({ may: nobody }).every(k => k.isOff));
});

test("the recovery's Case AI aircraft fly is marked where it is not the one that is set", () => {
  const marked = (aiCase) => { load((f) => { f.picture.aiCase = aiCase; }); return [...prifly().keys.text.matchAll(/data-a="(\w+)" data-v="(\d)"[^>]*class="[^"]*\bai\b/g)].map(m => [m[1], m[2]]); };
  assert.deepEqual(marked(3), [['recovery', '3']]);
  assert.deepEqual(marked(null), []);
});

test('LAUNCH: lit only while every catapult that may launch does, and then it takes no press', () => {
  const key = (can, launching, more) => {
    load((f) => { f.picture.canLaunch = can.map(n => `CVN72/CAT${n}`); for (const n of launching) placeOf(f, `CVN72/CAT${n}`).facts.catapult.state = 'LAUNCHING'; });
    const { isOn, isOff } = keysIn(prifly(more).keys).find(k => k.a === 'launchall');
    return [isOn, isOff];
  };
  assert.deepEqual(key([], []), [false, true], 'nothing may launch');
  assert.deepEqual(key([1, 2], []), [false, false]);
  assert.deepEqual(key([2], [1]), [false, false], 'one is left');
  assert.deepEqual(launchable(look()).map(c => c.no), [2]);
  assert.deepEqual(key([], [1, 2]), [true, true]);
  assert.deepEqual(key([1], [], { may: nobody }), [false, true]);
});

test('the wind: its dot, red in an open window it does not fit; the turn is near while somebody comes down', () => {
  load();
  assert.match(prifly().wind.text, /class="wdot gd"/);
  load((f) => { open(f); f.picture.overDeck.isRight = false; });
  assert.match(prifly().wind.text, /class="wdot rd"/);
  load((f) => { open(f); placeOf(f).steering.legs.find(l => l.windows.includes('W2')).closeAt = f.now + 5 * MIN; });
  assert.ok(isTurnNear(look()) && comingDown(look()).length === 1);
  load((f) => { f.picture.at = null; f.picture.overDeck = null; });
  assert.doesNotMatch(prifly().wind.text, /wdot|NaN|null|undefined/);
  assert.deepEqual(['4', '6', '5', '2', 'x'].map(readEven), [4, 6, null, null, null]);
});

test('without a window or a plan nothing is made up', () => {
  load((f) => { placeOf(f).facts.airPlan.values.windows = []; f.snapshot.shipAircraft = []; f.picture.jets = []; f.picture.cameBack = []; });
  assert.equal(deckReadyAt(look()), null);
  assert.ok(keysIn(prifly().keys).find(k => k.a === 'ready').isOff);
  assert.deepEqual(eventsOf(look()), []);
  for (const slots of [prifly(), boardSlots(look()), racetrackSlots(look())]) for (const m of Object.values(slots)) assert.doesNotMatch(m.text, /NaN|undefined|null/);
});

test('the board: an aircraft keeps its line, one that is back stays with its time', () => {
  load();
  const events = eventsOf(look());
  assert.deepEqual(events.map(e => e.event), [1, 2, null]);
  assert.deepEqual(events[2].lines.map(l => l.side), ['401', '405', '406', '727']);
  const home = events[2].lines[0];
  assert.ok(home.aboardAt !== null && !home.canTell && events[2].lines[1].canTell);
  assert.equal(events[2].toGo, 3);
  load((f) => { for (const w of placeOf(f).facts.airPlan.values.windows) w.event = 1; for (const a of f.snapshot.shipAircraft) a.facts.launch.values.event = 1; f.picture.cameBack[0].event = 1; });
  assert.deepEqual(eventsOf(look()).map(e => [e.event, e.lines.length]), [[1, 7]]);
});

test('the board: what an aircraft is doing', () => {
  const said = (side, change) => { load((f) => change?.(jetOf(f, side), f)); return profileOf(bySide(side)); };
  const [miles, tone] = said('405');
  assert.ok(/^1[123]\.\d NM$/.test(miles) && tone === '');
  assert.deepEqual(said('405', (a) => { a.facts.recovery.values.wavedOff = true; }), ['WAVE OFF', '']);
  assert.deepEqual(said('406'), ['INBOUND', '']);
  assert.deepEqual(said('407', (a) => { a.facts.launch.values.hold = true; }), ['HOLD', 'ask']);
  assert.deepEqual(said('406', (a) => { a.mark = 'UNIDENTIFIED'; }), ['UNIDENTIFIED', 'ask']);
});

test('the racetrack: where on the lines a jet is, in Case III and by eye', () => {
  const on = (seen, change = () => {}) => {
    load((f) => { Object.assign(seenOf(f, '405'), { headingDeg: f.picture.at.headingDeg + (seen.turn ?? 0) }, seen); change(f); });
    const spot = stretchOf(bySide('405'), look());
    return spot && [spot.name, Number(spot.share.toFixed(1))];
  };
  const case3 = (f) => { placeOf(f).facts.flyingCase.state = 'CASE_3'; };
  assert.equal(on({ phase: 'AIR', rangeNm: 13, behindNm: 13 }), null);
  assert.deepEqual(on({ phase: 'FINAL', rangeNm: 5.75, behindNm: 5.75 }, case3), ['FINAL', 0.5]);
  assert.deepEqual(on({ phase: 'FINAL', rangeNm: 0.4, behindNm: 0.4 }), ['GROOVE', 0.9]);
  assert.deepEqual(on({ phase: 'PATTERN', rangeNm: 1.4, behindNm: -0.5, turn: 180 }), ['DOWNWIND', 0.5]);
  assert.equal(on({ phase: 'PATTERN', rangeNm: 1.4, behindNm: 1, turn: -90 })[0], '180');
  assert.equal(on({ phase: 'AIR', rangeNm: 3, behindNm: 3 })[0], 'INITIAL');
  assert.equal(on({ phase: 'AIR', rangeNm: 3, behindNm: 3, turn: 10 }, case3)[0], 'FINAL');
});

test('the racetrack: who holds is in the list, the lowest first; nobody is said to be where nobody was seen', () => {
  load((f) => { jetOf(f, '407').facts.recovery.state = 'CHECKED_IN'; });
  assert.deepEqual(sortedOut(look()).stack.map(a => a.side).sort(), ['406', '407']);
  assert.deepEqual(sortedOut(look()).onLines, []);
  load((f) => { Object.assign(seenOf(f, '405'), { phase: 'FINAL', rangeNm: 2, behindNm: 2 }); });
  assert.match(text(racetrackSlots(look()).picture), /405/);
  load((f) => { f.picture.jets = []; f.picture.at = null; });
  assert.deepEqual(sortedOut(look()).onLines, []);
});
