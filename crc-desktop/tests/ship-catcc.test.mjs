/* MARSHAL and DEPARTURE (panels/ship/{marshal,departure}/) and the menu of an aircraft, on a session of the real server. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { keysIn, load, look, placeOf, text, MIN } from './helpers/ship-kit.mjs';
import { linesOf, levelsFor } from '../app/public/js/panels/ship/marshal/marshal-model.js';
import { marshalSlots } from '../app/public/js/panels/ship/marshal/marshal-view.js';
import { leavingLines, receiverLines, tankerLines, toGo } from '../app/public/js/panels/ship/departure/departure-model.js';
import { departureSlots } from '../app/public/js/panels/ship/departure/departure-view.js';
import { menuOf, BOARD_MENU, DEPARTURE_MENU, MARSHAL_MENU, TANKER_MENU } from '../app/public/js/panels/ship/aircraft-menu.js';
import { versionsNow } from '../app/public/js/panels/flight/strip-actions.js';
import { readAngels, readFuel, readMinute, readRadial } from '../app/public/js/panels/ship/board-parts.js';

const may = () => ({ hat: 'H', reason: '' });
const jetOf = (f, side) => f.snapshot.shipAircraft.find(a => a.side === side);
const recovery = (f, side) => jetOf(f, side).facts.recovery;
const flightOf = (f, side) => f.snapshot.records.find(r => r.id === jetOf(f, side).flightId);
const case3 = (f) => { placeOf(f).facts.flyingCase.state = 'CASE_3'; placeOf(f).facts.flyingCase.values.launch = 3; };
const holding = (f, side, { alt, at = null, state = 'CHECKED_IN' }) => {
  recovery(f, side).state = state;
  recovery(f, side).values.approachAt = at;
  flightOf(f, side).facts.vertical.values.alt = alt;
};

test('the board: who comes down first, then those that hold by their approach time, given or proposed', () => {
  load((f) => {
    case3(f);
    holding(f, '406', { alt: 80 });
    holding(f, '407', { alt: 60, at: f.now + 9 * MIN });
    holding(f, '410', { alt: 70 });
    f.picture.proposed.approachAt = { [jetOf(f, '406').id]: f.now + 11 * MIN, [jetOf(f, '410').id]: f.now + 10 * MIN };
  });
  assert.deepEqual(linesOf(look()).map(l => l.a.side), ['405', '407', '410', '406']);
  assert.deepEqual(linesOf(look()).map(l => l.proposedAt !== null), [false, false, true, true]);
  const keys = keysIn(marshalSlots(look(), may).lines);
  assert.equal(keys.filter(k => k.a === 'give').length, 2 + Object.keys(look().picture.proposed.angels).length);
  assert.equal(levelsFor(look(), look().aircraft.find(a => a.side === '406')).filter(l => l.off).length, 2);
});

test('the board: in Case I no approach times; a time in no recovery stands beside the new one', () => {
  load();
  assert.deepEqual(keysIn(marshalSlots(look(), may).lines).filter(k => ['eat', 'give', 'app'].includes(k.a)).map(k => k.text), ['2'], 'its angels, and nothing else');
  assert.equal(marshalSlots(look(), may).to.text, 'TO');
  assert.match(text(marshalSlots(look(), may).head), /CASE 1 BRC:/);
  load((f) => { case3(f); holding(f, '406', { alt: 60, at: f.now + 200 * MIN }); jetOf(f, '406').mark = 'TIME_OFF'; f.picture.proposed.angels = {}; f.picture.proposed.approachAt = { [jetOf(f, '406').id]: f.now + 12 * MIN }; });
  assert.deepEqual(keysIn(marshalSlots(look(), may).lines).filter(k => ['eat', 'give'].includes(k.a)).map(k => k.a), ['eat', 'give']);
  assert.match(text(marshalSlots(look(), may).head), /CASE 3 FB:/);
});

test('the board: what it says by itself', () => {
  const remark = (change) => { load((f) => change(jetOf(f, '405'), f)); return linesOf(look()).find(l => l.a.side === '405').remark; };
  assert.equal(remark((a) => { a.facts.recovery.values.passes = { bolter: 1, waveOff: 1, touchAndGo: 0 }; }), 'AGAIN 2');
  assert.equal(remark((a) => { a.mark = 'UNIDENTIFIED'; }), 'WHO');
  assert.equal(remark((a, f) => { flightOf(f, '405').facts.emergency.state = 'DISTRESS'; }), 'EMERGENCY');
});

test('the board: a flight somebody at her has in the air stands on it before it has checked in, to be checked in', () => {
  load((f) => { case3(f); Object.assign(recovery(f, '406'), { state: 'NONE' }); });
  const line = linesOf(look()).at(-1);
  assert.deepEqual([line.a.side, line.isWaiting, line.isDown], ['406', false, false]);
  load((f) => { Object.assign(recovery(f, '406'), { state: 'NONE' }); flightOf(f, '406').facts.surface.state = 'PARKED'; });
  assert.ok(!linesOf(look()).some(l => l.a.side === '406'), 'not one that stands on deck');
});

test('the board: one the server says MARSHAL has to check in stands on it, airborne or not by its strip', () => {
  load((f) => { case3(f); Object.assign(recovery(f, '406'), { state: 'NONE' }); jetOf(f, '406').facts.launch.state = 'LAUNCHED'; f.picture.toCheckIn = [jetOf(f, '406').id]; });
  assert.ok(linesOf(look()).some(l => l.a.side === '406'));
});

test('a visitor nobody gave a side number is called by its callsign in short', () => {
  load((f) => { case3(f); jetOf(f, '406').side = null; });
  const { callsign } = look().aircraft.find(a => a.side === null).flight, short = callsign.slice(0, 2) + callsign.match(/\d+$/)[0];
  assert.ok(Object.values(marshalSlots(look(), may)).some(m => text(m).includes(short)), `${callsign} as ${short}`);
});

test('departure: the list by event and order; what is off, what is to go', () => {
  load((f) => {
    Object.assign(jetOf(f, '410').facts.launch.values, { event: 2, order: 1 });
    Object.assign(jetOf(f, '407').facts.launch, { state: 'POPEYE', values: { ...jetOf(f, '407').facts.launch.values, event: 2, order: 2, offAt: f.now } });
    f.picture.proposed.level = { [jetOf(f, '407').id]: 220 };
    flightOf(f, '407').facts.control.values.holder = 'CV_DEP';
  });
  assert.deepEqual(leavingLines(look()).map(l => [l.a.side, l.report, l.isMine]), [['410', '', false], ['407', 'POPEYE', true], ['400', '', false]]);
  assert.deepEqual(toGo(look()), { left: 2, isComplete: false });
  assert.deepEqual(keysIn(departureSlots(look(), may).leaving).map(k => [k.a, k.text]), [['tell', '407'], ['give', 'FL220']]);
});

test('departure: what comes next is dotted, the report under STAT, who gets it under PROFILE; none for a jet somebody else has', () => {
  const keys = (next, change = () => {}, holder = 'CV_DEP') => {
    load((f) => {
      const a = jetOf(f, '407');
      Object.assign(a.facts.launch, { state: 'LAUNCHED', values: { ...a.facts.launch.values, offAt: f.now } });
      flightOf(f, '407').facts.control.values.holder = holder;
      f.picture.proposed.next = next === null ? {} : { [a.id]: { isAsked: false, ...next, on: next.on === 'jet' ? a.id : a.flightId } };
      change(f);
    });
    const markup = departureSlots(look(), may).leaving;
    return [keysIn(markup).filter(k => k.a === 'next').map(k => k.text), text(markup)];
  };
  assert.deepEqual(keys({ on: 'jet', word: 'KILO' })[0], ['KILO']);
  assert.deepEqual(keys({ on: 'flight', word: 'FC FACSFAC' })[0], ['FACSFAC']);
  assert.deepEqual(keys({ on: 'flight', word: 'DUE' })[0], ['DUE']);
  const [pressed, said] = keys({ on: 'flight', word: 'FACSFAC', isAsked: true });
  assert.ok(pressed.length === 0 && said.includes('FACSFAC'), 'offered: it is there, not to be pressed again');
  assert.deepEqual(keys({ on: 'jet', word: 'KILO' }, () => {}, 'FACSFAC')[0], []);
  assert.match(keys(null, (f) => { flightOf(f, '407').facts.dueRegard.state = 'DUE_REGARD'; })[1], /DUE/);
});

test('departure: the tankers and who is low, the lowest first', () => {
  load((f) => { recovery(f, '405').values.fuelLb = 2700; });
  assert.deepEqual(tankerLines(look()).map(t => [t.side, t.state, t.does]), [['727', 'SWEET', 'OVHD'], ['728', null, '']]);
  assert.deepEqual(receiverLines(look()).map(r => r.a.side), ['405', '406']);
  assert.match(departureSlots(look(), may).receivers.text, /class="em">2\.7</);
  load((f) => { f.snapshot.relations.push({ id: 'r9', kind: 'tanking', state: 'RECEIVING', version: 1, values: { gaveLb: null },
    parties: [{ role: 'receiver', flightId: jetOf(f, '406').flightId }, { role: 'tanker', flightId: jetOf(f, '727').flightId }] }); });
  assert.deepEqual(receiverLines(look()).map(r => [r.a.side, r.tanker, r.isOnHose]), [['406', '727', true]]);
  load((f) => { placeOf(f).tankers = null; });
  assert.deepEqual(tankerLines(look()), []);
});

test('nothing is made up when nothing is known', () => {
  load((f) => { placeOf(f).facts.airPlan.values.windows = []; f.snapshot.shipAircraft = []; Object.assign(placeOf(f), { numbers: null, tankers: null }); });
  for (const slots of [marshalSlots(look(), may), departureSlots(look(), may)]) for (const m of Object.values(slots)) assert.doesNotMatch(m.text, /NaN|undefined|null/);
});

test('the menu: the server\'s words by their names, each once; whom to contact, which tanker', () => {
  const w = (t, fact, hat = 'A') => ({ text: t, fact, hat, subjectId: 's' });
  const words = [w('KILO', 'launch'), w('KILO', 'launch', 'B'), w('CV_MARSHAL', 'frequency'), w('MON CV_MARSHAL', 'frequency'), w('ADV', 'frequency'), w('TKR MAULER61', 'tanking'), w('SQ', 'other')];
  assert.deepEqual(menuOf(words, DEPARTURE_MENU).map(x => x.label), ['KILO', 'TO CV MARSHAL']);
  assert.deepEqual(menuOf(words, TANKER_MENU).map(x => x.word.text), ['TKR MAULER61']);
  assert.deepEqual(menuOf([], MARSHAL_MENU), []);
});

test('a word to a ship\'s aircraft goes out with the versions it was read at: the server refuses one without', () => {
  let jet; load((f) => { jet = jetOf(f, '406'); });
  const { facts } = versionsNow(jet.id);
  assert.equal(facts.recovery, jet.facts.recovery.version);
  assert.deepEqual(Object.keys(facts).sort(), Object.keys(jet.facts).sort());
});

test('what is typed', () => {
  assert.deepEqual(['43', '1443', '60', '4', ''].map(readMinute), ['43', '1443', null, null, null]);
  assert.deepEqual(['5.5', '12', '5.55', 'x'].map(readFuel), ['5.5', '12', null, null]);
  assert.deepEqual(['6', '2.5', '0', '100'].map(readAngels), ['060', '025', null, null]);
  assert.deepEqual(['5', '360', '361'].map(readRadial), ['005', '360', null]);
});

test('the status board\'s menu has the words of all three, each once: the server offers only what the session may say', () => {
  const word = (text, fact = 'recovery') => ({ text, fact, subjectId: 's', hat: 'H' });
  assert.deepEqual(menuOf([word('CKIN'), word('ZONE'), word('KILO', 'launch'), word('BINGO')], BOARD_MENU).map(x => x.word.text), ['ZONE', 'BINGO', 'CKIN', 'KILO']);
});
