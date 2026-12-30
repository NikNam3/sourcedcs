/* FLIGHT DECK (panels/ship/deck/) on a session of the real server: pilot 400 stands on spot 5, one is under tow, the bow is full of cold jets.
   Where the server parks which jet is its own affair (crc-sync's tests): the two waist catapults are made clear here. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { keysIn, load as loadAsSent, look, placeOf, text, MIN } from './helpers/ship-kit.mjs';
import { deckPicture } from '../app/public/js/panels/ship/deck/deck-picture.js';
import { hangarOf, jetsOn, launchLines, liftsOf, pickedOf, respotBy, snapped, spotAt, swapped, towsOf } from '../app/public/js/panels/ship/deck/deck-model.js';
import { tables } from '../app/public/js/panels/ship/deck/deck-tables.js';
import { deckKeys } from '../app/public/js/panels/ship/deck/deck-keys.js';

const load = (change = () => {}) => loadAsSent((f) => {
  const { deck } = f.picture, id = f.snapshot.shipAircraft.find(a => a.side === '400').id;
  for (const no of [3, 4]) deck.catapults[no] = { blocked: [], by: null };
  deck.proposed = { [id]: 'CVN72/CAT3' };
  change(f);
});
const underTow = () => Object.entries(look().facts.deckJets.values.jets).find(([, j]) => j.state === 'TOWED')[0];
const may = () => ({ hat: 'H', reason: '' }), nobody = () => ({ hat: null, reason: 'HANDLER' });
const idOf = (side) => look().aircraft.find(a => a.side === side).id;
const keys = (key, can = may) => keysIn(deckKeys(look(), pickedOf(look(), key), can));
const isLive = (list, a, v) => list.some(k => k.a === a && (v === undefined || k.v === String(v)) && !k.isOff);
const jets = (f) => placeOf(f).facts.deckJets.values.jets;
const windows = (f) => placeOf(f).facts.airPlan.values.windows;
const nothingOdd = (markup) => assert.doesNotMatch(markup.text, /NaN|undefined|null|Infinity/);

test('who stands on deck: cold jets, the one under tow, the pilot; the hangar apart', () => {
  load();
  const on = jetsOn(look()), pilot = on.find(j => j.side === '400');
  assert.ok(!pilot.isCold && spotAt(look(), pilot.at) === '5');
  assert.equal(on.find(j => j.side === underTow()).state, 'TOWED');
  assert.deepEqual(hangarOf(look()).map(j => j.side), ['612']);
  const goes = Object.values(look().facts.deckJets.values.jets).filter(j => j.queue !== null || j.state === 'TOWED');
  assert.ok(goes.length > 1);
  assert.deepEqual(towsOf(look()), { count: goes.length, minutes: look().picture.deck.minutesLeft });
});

test('a RESPOT key is lit only when a press would move nothing', () => {
  const lit = (minutes) => { load((f) => { placeOf(f).facts.deckJets.values.setFor = 'LAUNCH'; f.picture.deck.minutes.LAUNCH = minutes; }); return keys(null).filter(k => k.a === 'set' && k.isOn).map(k => k.v); };
  assert.deepEqual([lit(0), lit(9)], [['LAUNCH'], []]);
});

test('an elevator that is not at the deck is a hole, with the jet it carries', () => {
  load();
  assert.deepEqual([liftsOf(look()).length, /class="hole/.test(deckPicture(look()).text)], [0, false]);
  load((f) => { const v = placeOf(f).facts.deckJets.values; v.lifts['2'] = { state: 'GOING_UP', since: 0 }; Object.assign(v.jets['410'], { state: 'RIDING', lift: '2', at: { f: -17, r: 31, h: -90 } }); });
  assert.deepEqual(liftsOf(look()), [{ no: 2, state: 'GOING_UP', sides: ['410'] }]);
  assert.match(deckPicture(look()).text, /class="hole mv"[^>]*>.*▲ 410</s);
});

test('DECK says of each elevator whether it is free, moves, or who keeps it', () => {
  load((f) => {
    placeOf(f).facts.deckJets.values.lifts['4'] = { state: 'GOING_DOWN', since: 0 };
    f.picture.deck.lifts = { 1: { by: ['410'], isShut: false, isKept: false }, 2: { by: [], isShut: false, isKept: false }, 3: { by: [], isShut: true, isKept: false }, 4: { by: [], isShut: false, isKept: false } };
  });
  assert.match(text(tables(look(), null).deck), /EL 1 410 EL 2 FREE EL 3 LA EL 4 DOWN/);
});

test('the picture: every jet can be taken, the way of a tow, what is in the way of a recovery', () => {
  load();
  const picture = deckPicture(look(), { pick: 'c:103' });
  nothingOdd(picture);
  assert.equal([...picture.text.matchAll(/data-jet="[ac]:/g)].length, jetsOn(look()).length);
  assert.deepEqual([...picture.text.matchAll(/class="tow (wt)?"/g)].map(m => m[1] ?? 'rolls').sort(), Object.values(look().facts.deckJets.values.jets).filter(j => j.to !== null).map(j => (j.state === 'TOWED' ? 'rolls' : 'wt')).sort(), 'those that wait are dashed');
  load((f) => { f.picture.deck.waits = Object.keys(f.picture.deck.tows); });
  assert.match(deckPicture(look()).text, /class="tow wt">(<path class="way past" d="[^"]*"\/>)?<path class="way" d="M[^"]*L/, 'held on its way: dashed');
  const [side] = Object.keys(look().picture.deck.tows), at = { f: 10, r: 0, h: 0, done: 0.5 };
  load((f) => { f.picture.deck.moving = { [side]: at }; });
  assert.deepEqual(jetsOn(look()).find(j => j.side === side).at, at, 'it is drawn where it is, not where it began');
  assert.match(deckPicture(look()).text, /class="way past" d="M[^"]*L[^"]*"\/><path class="way" d="M[^"]*L/, 'what is behind it is apart');
  assert.match(picture.text, /class="jt pk fo" data-jet="c:103"/);
  load((f) => { f.picture.deck.area = []; });
  assert.doesNotMatch(deckPicture(look()).text, /jt fo/);
  load((f) => { f.picture.deck.area = ['103']; });
  assert.match(deckPicture(look()).text, /jt fo" data-jet="c:103"/);
});

test('a jet held over a place takes its heading; anywhere else it keeps its own', () => {
  load();
  const [f, r, h] = look().deckPlan.spots[6], far = { f: 100, r: 0, h: 0 }, own = { f, r, h }, near = { f: f + 4, r: r - 2, h };
  assert.deepEqual(snapped(look(), near, own), near, 'the place it stands on does not draw it back');
  assert.deepEqual(snapped(look(), { f: f + 1, r, h }, own), own, 'hardly moved');
  assert.deepEqual(snapped(look(), { f: f + 3, r: r - 2, h: 77 }, far), { f, r, h });
  assert.deepEqual(snapped(look(), { f: 0, r: 0, h: 77 }, far), { f: 0, r: 0, h: 77 });
});

test('the launch list: spot, the catapult proposed or given, how far each is', () => {
  load();
  const line = (side) => launchLines(look()).find(l => l.a.side === side), of = (f, side) => f.snapshot.shipAircraft.find(a => a.side === side).facts.launch;
  assert.deepEqual([line('400').spot, line('400').catapult, line('400').isGiven, line('400').state], ['5', 3, false, 'PARKED']);
  assert.equal(line('407').state, '');
  load((f) => { Object.assign(of(f, '400').values, { catapult: 'CVN72/CAT1', told: true }); });
  assert.deepEqual([line('400').catapult, line('400').isGiven, line('400').state, line('400').isAmiss], [1, true, 'TAXI', true]);
  load((f) => { of(f, '400').values.told = true; f.picture.deck.catapults[3].by = '400'; });
  assert.equal(line('400').state, 'ON CAT');
  assert.match(deckPicture(look()).text, /FA18S/);
});

test('a pilot without a side number is named by his callsign, on a catapult and in the landing area; a jet that is DOWN says so', () => {
  const nameless = (change) => load((f) => { const a = f.snapshot.shipAircraft.find(x => x.side === '400'); f.picture.deck.units[0].side = null; a.side = null; change(f, a); });
  nameless((f, a) => { f.picture.deck.catapults[3].by = a.id; f.picture.deck.area = [a.id]; });
  const a = look().aircraft.find(x => x.id === look().picture.deck.units[0].id), t = tables(look(), null);
  assert.match(text(t.deck), new RegExp(`CAT 3 ${a.tag ?? 'FA18'} .*LA ${a.tag ?? 'FA18'}`));
  assert.equal(launchLines(look()).find(l => l.a.id === a.id).state, 'ON CAT');
  assert.match(deckPicture(look()).text, new RegExp(`jt hot fo" data-jet="a:${a.id}"`));
  nameless((f, b) => { b.facts.launch.values.byHand = 'DOWN'; });
  assert.match(tables(look(), null).launch.text, /class="ask">DOWN</);
  assert.ok(keys(`a:${a.id}`).find(k => k.a === 'mark' && k.v === 'DOWN').isOn);
});

test('earlier and later: only the numbers that change are sent', () => {
  load();
  const sides = (list) => list.map(({ id, order }) => [look().aircraft.find(a => a.id === id).side, order]);
  assert.deepEqual(launchLines(look()).map(l => l.a.side), ['400', '407', '410']);
  assert.deepEqual(swapped(look(), idOf('400'), -1), []);
  assert.deepEqual(sides(swapped(look(), idOf('400'), 1)).slice(0, 2), [['407', 1], ['400', 2]]);
});

test('the keys: each says what it can do to the jet that is picked', () => {
  load();
  const none = keys(null);
  assert.ok(isLive(none, 'set', 'LAUNCH') && isLive(none, 'crew', 'HAND') && !isLive(none, 'cat') && !isLive(none, 'lower') && !isLive(none, 'mark'));
  const pilot = keys(`a:${idOf('400')}`);
  assert.ok(isLive(pilot, 'cat', 2) && isLive(pilot, 'taxi') && isLive(pilot, 'mark', 'DOWN') && !isLive(pilot, 'mark', 'SPARE') && !isLive(pilot, 'lower') && !isLive(pilot, 'turn'));
  assert.ok(!isLive(keys(`a:${idOf('407')}`), 'taxi'), 'nobody sits in it yet');
  const idle = Object.entries(look().facts.deckJets.values.jets).find(([, j]) => j.state === 'STANDING' && j.queue === null && !j.isBelow)[0], cold = keys(`c:${idle}`);
  assert.ok(isLive(cold, 'lower') && isLive(cold, 'turn', 15) && isLive(cold, 'away') && isLive(cold, 'mark', 'SPARE') && !isLive(cold, 'raise') && !isLive(cold, 'cat') && !isLive(cold, 'stop'));
  assert.ok(isLive(keys(`c:${underTow()}`), 'stop') && !isLive(keys(`c:${underTow()}`), 'lower'));
  assert.ok(isLive(keys('c:612'), 'raise') && !isLive(keys('c:612'), 'away'));
  assert.ok(keys(`c:${idle}`, nobody).every(k => k.isOff), 'one who may say nothing has no key');
});

test('the respot must begin in time: yellow five minutes before, red after', () => {
  const at = (minutes) => load((f) => { placeOf(f).steering = null; f.picture.deck.wants = 'LAUNCH'; f.picture.deck.tows = {}; for (const j of Object.values(jets(f))) { if (j.state === 'TOWED') Object.assign(j, { state: 'STANDING', at: j.to }); j.queue = null; }
    placeOf(f).facts.airPlan.values.windows = windows(f).filter(w => w.kind === 'LAUNCH').map(w => ({ ...w, startAt: f.now + (28 + f.picture.deck.minutes.LAUNCH + minutes) * MIN })); });
  at(20);
  assert.equal(respotBy(look()).at - look().now, 20 * MIN);
  assert.doesNotMatch(tables(look(), null).head.text, /class="(soon|late)"/);
  at(3);
  assert.match(tables(look(), null).head.text, /class="soon"/);
  at(-1);
  assert.match(tables(look(), null).head.text, /class="late"/);
});

test('the tables: what is in the way of what comes next is marked, and nothing before', () => {
  load((f) => { f.picture.deck.area = []; });
  const t = tables(look(), 'c:612');
  Object.values(t).forEach(nothingOdd);
  assert.match(text(t.deck), /CAT 1 BLOCKED CAT 2 BLOCKED CAT 3 CLEAR/);
  assert.doesNotMatch(t.deck.text, /ask|attn/);
  assert.match(text(t.parking), /FA18 6 F14 \d+ LDG 16/);
  assert.match(t.hangar.text, /class="can live" data-a="pick" data-v="c:612"/);
  assert.equal(text(t.alarm), '');
  load((f) => { f.picture.deck.area = ['103']; f.picture.deck.inWay = ['302']; });
  assert.match(tables(look(), null).deck.text, /class="ask">103</);
  assert.equal(text(tables(look(), null).alarm), 'TAXI ROUTE 302');
  load((f) => { f.picture.deck.noWay = { 316: ['302', '321'] }; });
  assert.equal(text(tables(look(), null).alarm), 'NO WAY 316: 302 321');
  load((f) => { f.picture.deck.noWay = {}; f.picture.deck.troubled = [{ work: 'TOW', side: '316' }]; });
  assert.equal(text(tables(look(), null).alarm), 'NOT DONE: TOW 316');
});

test('a deck without cold jets: pilots are planned by hand, the keys for cold jets are off', () => {
  load((f) => { f.picture.deck.isWorked = false; placeOf(f).facts.deckJets.values.jets = {}; });
  const list = keys(`a:${idOf('400')}`);
  assert.ok(isLive(list, 'cat', 2) && isLive(list, 'taxi') && !isLive(list, 'set') && !isLive(list, 'crew'));
  assert.ok(list.filter(k => ['set', 'crew'].includes(k.a)).every(k => !k.isOn));
});

test('a ship whose deck nobody works: the empty deck, no error', () => {
  load((f) => { f.picture.deck = null; f.decks = {}; });
  nothingOdd(deckPicture(look()));
  Object.values(tables(look(), null)).forEach(nothingOdd);
  assert.ok(keys(null).length > 0);
});
