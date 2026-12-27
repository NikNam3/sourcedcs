// What the pilot of an arrival says unasked (src/voices/arrival-calls.js, inbound.js; docs/adr/0218): the first call to an approach control and
// to a tower, going around by itself, clear of the runway. Over arrival-kit.mjs, runway 23 of an invented field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voicesKit, FREQUENCIES } from './helpers/voices-kit.mjs';
import { createRequire } from 'node:module';
import { MID, TOWER, arrivalKit, nmTo, onFinal, courseTrue } from './helpers/arrival-kit.mjs';

const { projectPos } = createRequire(import.meta.url)('../src/geo.js');
const APPROACH = 'QAP';
const CLEARED = 'TAC QQQQ/23';
const frequencies = { ...FREQUENCIES, QAP: [284.2], QLC: [257.8] };
const kitOf = (options) => voicesKit({ kit: arrivalKit, frequencies, ...options });
/** A place `nm` before the threshold, `rightNm` beside the final course. */
function projected(nm, rightNm) {
  const at = onFinal(nm);
  const [lat, lon] = projectPos(at.lat, at.lon, courseTrue + 90, rightNm * 1852);
  return { lat, lon };
}
const must = ({ ok, refusal }) => assert.ok(ok, JSON.stringify(refusal));
const saidBy = (k, what) => [...new Set(k.texts())].filter(t => what.test(t));

/** Sent from `from` to the frequency of `to`. */
async function sendTo(k, id, from, to) {
  must(k.type(from, id, `FC ${to}`));
  await k.pass(20);
}

test('the first call to an approach control: position, altitude, ATIS code, request', async () => {
  for (const [atis, code] of [[[], ''], [['broadcast'], ' information alfa,'], [['broadcast', 'offAir'], '']]) {
    const k = kitOf();
    k.signOn(MID, APPROACH);
    for (const kind of atis) {
      const args = kind === 'offAir' ? { at: k.t.wall } : { letter: 'A', key: 'k', observedAt: k.t.now, text: 'x' };
      must(k.flight.store.apply({ source: 'world', subjectId: 'QQQQ', fact: 'atis', kind, args }));
    }
    const id = k.arrive({ nm: 20 });
    await k.pass(5);
    await sendTo(k, id, MID, APPROACH);
    const [call] = saidBy(k, /^Invented approach/);
    assert.match(call, new RegExp(`^Invented approach, .+, two zero miles northeast, four thousand,${code} request `));
    assert.match(call, /full stop\.$/);
  }
});

test('the first call to a tower: position, approach, full stop; clear of the runway once it is', async () => {
  const k = kitOf();
  k.signOn(MID, TOWER);
  const id = k.arrive({ nm: 12 });
  await k.pass(20);
  must(k.type(MID, id, CLEARED));
  await k.pass(10);
  await sendTo(k, id, MID, TOWER);
  assert.match(saidBy(k, /^Invented tower/)[0], /^Invented tower, .+, (one two|one one|one zero) miles northeast, tacan runway two three approach, full stop\.$/i);
  must(k.type(TOWER, id, '#2'));
  await k.pass(10);
  assert.equal(saidBy(k, /^Number two, /i).length, 1, k.texts().at(-1));
  must(k.type(TOWER, id, 'LD 23'));
  for (let i = 0; i < 60 && !saidBy(k, /^Clear of/).length; i++) await k.pass(10);
  assert.equal(saidBy(k, /^Clear of runway two three, /).length, 1);
  assert.equal(k.surface(id).state, 'LANDED');
  assert.equal(k.flight.store.world().flights[id].facts.pattern.state, 'NONE', 'its place in the sequence is over');
  await k.pass(60);
  assert.equal(k.texts().filter(t => /^Clear of/.test(t)).length, 1, 'once');
  const [there] = k.dcs.aircraft.values();
  Object.assign(there.landing, { leg: 'OFF', offM: -300, course: there.landing.course + 180 });
  await k.pass(120);
  assert.equal(k.texts().filter(t => /^Clear of/.test(t)).length, 1, 'not again when it taxies back across the runway');
  assert.deepEqual(saidBy(k, /going around/i), []);
});

test('nobody at the tower: it tells the field what it does, each once, on the tower\'s frequency (AIM 4-1-9)', async () => {
  const k = kitOf();
  k.signOn(MID);
  const id = k.arrive({ nm: 12 });
  await k.pass(20);
  must(k.type(MID, id, CLEARED));
  const announced = () => saidBy(k, /traffic, /i);
  for (let i = 0; i < 60 && !announced().some(t => /clear of/i.test(t)); i++) await k.pass(10);
  await k.pass(10);
  assert.equal(k.heard().filter(khz => khz === 257_800).length, 3);
  const [inbound, final, clear, ...more] = announced();
  assert.deepEqual(more, []);
  assert.match(inbound, /traffic, .+, one zero miles northeast, tacan runway two three approach, full stop, /i);
  assert.match(final, /traffic, .+, five mile final, runway two three, full stop, /i);
  assert.match(clear, /traffic, .+, clear of runway two three, /i);

  const t = kitOf();
  t.signOn(MID, TOWER);
  const other = t.arrive({ nm: 12 });
  await t.pass(20);
  must(t.type(MID, other, CLEARED));
  await t.pass(200);
  assert.deepEqual(saidBy(t, /traffic, /i), [], 'somebody works the tower');
});

test('going around: said once, by itself or as the readback, to whom it talks to; with nobody there not at all', async () => {
  for (const [how, where] of [['ALONE', TOWER], ['GA', TOWER], ['ALONE', null]]) {
    const k = kitOf();
    k.signOn(TOWER, ...(where ? [MID] : []));
    const id = k.arrive({ nm: 12 });
    await k.pass(20);
    must(k.type(MID, id, CLEARED));
    if (where) await sendTo(k, id, MID, TOWER);
    for (let i = 0; i < 40 && nmTo(k.trackOf(id)) > 2; i++) await k.pass(5);
    if (how === 'GA') must(k.type(TOWER, id, 'GA'));
    await k.pass(40);
    assert.equal(k.lateral(id), 'MISSED_APPROACH');
    assert.equal(k.texts().filter(t => /^(Going around|Missed approach)/.test(t)).length, where ? 1 : 0, `${how} ${where}: ${k.texts().join(' | ')}`);
  }
});

test('sent to the next controller after going around, the first call says so (AIM 5-4-21) and asks the tower for no full stop', async () => {
  for (const [next, says] of [[TOWER, /^Invented tower, [^,]+, going around\.$/], [APPROACH, /^Invented approach, .+, missed approach, request .+, full stop\.$/]]) {
    const k = kitOf();
    k.signOn(MID, TOWER, APPROACH);
    const id = k.arrive({ nm: 12 });
    await k.pass(20);
    must(k.type(MID, id, CLEARED));
    for (let i = 0; i < 80 && k.lateral(id) !== 'MISSED_APPROACH'; i++) await k.pass(3);
    await k.pass(10);
    await sendTo(k, id, MID, next);
    const [call] = saidBy(k, /^Invented (tower|approach)/);
    assert.match(call ?? k.texts().join(' | '), says);
  }
});

test('told to report established: read back, then said once on the final course, and again only when asked again', async () => {
  const k = kitOf();
  k.signOn(MID, TOWER);
  const id = k.arrive({ nm: 14, from: projected(14, 3) });
  await k.pass(5);
  assert.match(JSON.stringify(k.type(MID, id, 'R MIDAA')), /PILOT_UNABLE/, 'no other report');
  must(k.type(MID, id, `H${String(Math.round(courseTrue - 4 - 30)).padStart(3, '0')}`)); // towards the final course
  must(k.type(MID, id, 'R ESTABLISHED'));
  await k.pass(20);
  assert.equal(saidBy(k, /report established, /i).length, 1, k.texts().join(' | '));
  assert.deepEqual(saidBy(k, /^Established, /), [], 'not before it is');
  must(k.type(MID, id, CLEARED));
  for (let i = 0; i < 60 && !saidBy(k, /^Established, /).length; i++) await k.pass(5);
  const calls = () => k.texts().filter(t => /^Established, /.test(t)).length;
  assert.equal(calls(), 1, k.texts().join(' | '));
  await k.pass(60);
  assert.equal(calls(), 1, 'once');
});

test('told to report established while lined up far out: said at the start of the charted final course, not before', async () => {
  const k = kitOf();
  k.signOn(MID, TOWER);
  const id = k.arrive({ nm: 20 });
  await k.pass(5);
  must(k.type(MID, id, 'R ESTABLISHED'));
  must(k.type(MID, id, CLEARED));
  for (let i = 0; i < 150 && !saidBy(k, /^Established, /).length; i++) await k.pass(3);
  assert.equal(saidBy(k, /^Established, /).length, 1, k.texts().join(' | '));
  const nm = nmTo(k.trackOf(id));
  assert.ok(nm < 13.1 && nm > 11, `${nm} NM`);
});

test('cleared to an end it is not landed on: unable, with the approach to the other end (P/CG UNABLE), once, and not after a new instruction', async () => {
  const UNABLE = /^Unable runway two three/;
  for (const isAnswered of [false, true]) {
    const k = kitOf();
    k.signOn(MID);
    k.dcs.isFieldTaken = true;
    const id = k.arrive({ nm: 12 });
    await k.pass(20);
    must(k.type(MID, id, CLEARED));
    assert.ok(await k.run(8 * 60, () => k.lateral(id) === 'MISSED_APPROACH'));
    await k.pass(60);
    const before = k.record(id).facts.lateral;
    assert.equal(k.type(MID, id, `LO ${CLEARED}`).refusal.refusal, 'UNABLE_RUNWAY');
    assert.deepEqual(k.record(id).facts.lateral, before, 'nothing on the strip');
    if (isAnswered) must(k.type(MID, id, 'LO ILS QQQQ/05'));
    await k.pass(30);
    const said = k.texts().filter(t => UNABLE.test(t));
    if (isAnswered) assert.deepEqual(said, []);
    else { assert.equal(said.length, 1, k.texts().join(' | ')); assert.match(said[0], /^Unable runway two three, request i l s runway zero five approach, [^,]+\.$/i); }
  }
});
