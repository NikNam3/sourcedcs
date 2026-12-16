// The area-first words (docs/wip/DES-AIRSPACE.md §3.5) and what each becomes: one SOT op, or a refusal. It is 1842 mission time and
// 1942 real, OPS uses MOAE and CTR controls it, transition altitude 10000.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { msl, fl } from './helpers/airspaces.mjs';
import { airspaceKit, booked, real } from './helpers/airspace-kit.mjs';

const LOW = { floor: msl(5000), ceiling: msl(15000) };
const HIGH = { floor: msl(16000), ceiling: msl(25000) };
const MID = { floor: msl(9000), ceiling: fl(180) };
const WHOLE = { floor: null, ceiling: null };
const COMING = [booked('b4', LOW, '1945', '2045')];
const HOT = [booked('b1', LOW, '1800', '1930')];
const TWO = [...HOT, booked('b2', HIGH, '1830', '1900')];
const iso = (hhmm) => new Date(real(hhmm)).toISOString();
const NOW = iso('1842');
const change = (id, fields) => ({ op: 'change', id, ...fields });
const book = (block, until) => ({ op: 'book', booking: { airspaceRef: { theater: 'Syria', airspaceId: 'MOAE' }, startUtc: NOW, endUtc: iso(until), ...block, callsigns: [] } });

const SENT = [
  ['MOAE HOT', COMING, change('b4', { startUtc: NOW })],
  ['moae  hot', COMING, change('b4', { startUtc: NOW })],
  ['MOAE HOT', [booked('b9', LOW, '1945', '2045', [], 3)], book(WHOLE, '1942')],
  ['MOAE HOT', [], book(WHOLE, '1942')],
  ['MOAE HOT 090B180', COMING, book(MID, '1942')],
  ['MOAE HOT 090B180', [booked('b5', LOW, '1915', '2015')], book(MID, '1915')],
  ['MOAE HOT 050B150', COMING, change('b4', { startUtc: NOW })],
  ['MOAE HOT 090B180 COLD @2000', [booked('b5', LOW, '2015', '2100')], book(MID, '2000')],
  ['MOAE HOT 050B150 COLD @2000', COMING, change('b4', { startUtc: NOW, endUtc: iso('2000') })],
  ['MOAE COLD', HOT, change('b1', { endUtc: NOW })],
  ['MOAE COLD @2015', HOT, change('b1', { endUtc: iso('2015') })],
  ['MOAE COLD @2015', COMING, change('b4', { endUtc: iso('2015') })],
  ['MOAE COLD @0010', HOT, change('b1', { endUtc: new Date(real('0010', 1)).toISOString() })],
  ['MOAE COLD 160B250', TWO, change('b2', { endUtc: NOW })],
  ['MOAE COLD 160B250 @2015', TWO, change('b2', { endUtc: iso('2015') })],
  ['MOAE 050B100', HOT, change('b1', { floor: msl(5000), ceiling: fl(100) })],
  ['MOAE 050B100', COMING, change('b4', { floor: msl(5000), ceiling: fl(100) })],
  ['MOAE 170B250', TWO, change('b2', { floor: fl(170), ceiling: fl(250) })],
];

for (const [text, bookings, want] of SENT) {
  test(`${text} with ${bookings.map(b => b.id).join(' and ') || 'nothing booked'}`, async () => {
    const k = await airspaceKit({ bookings });
    const answer = await k.say(text);
    assert.deepEqual(k.sot.sent.map(s => [s.topic, s.body]), [['bookings.airspace', want]], JSON.stringify(answer));
    assert.deepEqual(answer, { ok: true });
  });
}

const REFUSED = [
  ['MOAE COLD @1830', HOT, { refusal: 'BAD_TIME', detail: '1830' }],
  ['MOAE COLD @1842', HOT, { refusal: 'BAD_TIME', detail: '1842' }],
  ['MOAE COLD @2561', HOT, { refusal: 'BAD_TIME', detail: '2561' }],
  ['MOAE COLD @1900', COMING, { refusal: 'BAD_TIME', detail: '1900' }],
  ['MOAE HOT 090B180 COLD', [], { refusal: 'BAD_TIME', detail: 'no time' }],
  ['MOAE COLD', TWO, { refusal: 'CHOOSE', candidates: ['MOAE COLD 050B150', 'MOAE COLD 160B250'] }],
  ['MOAE COLD @2015', TWO, { refusal: 'CHOOSE', candidates: ['MOAE COLD 050B150 @2015', 'MOAE COLD 160B250 @2015'] }],
  ['MOAE 100B200', TWO, { refusal: 'CHOOSE', candidates: [] }],
  ['MOAE 260B300', TWO, { refusal: 'CHOOSE', candidates: [] }],
  ['MOAE HOT', HOT, { refusal: 'ALREADY_HOT', detail: 'MOAE' }],
  ['MOAE HOT 050B150', HOT, { refusal: 'ALREADY_HOT', detail: 'MOAE' }],
  ['MOAE COLD', COMING, { refusal: 'AIRSPACE_COLD', detail: 'MOAE is cold' }],
  ['MOAE COLD 160B250', HOT, { refusal: 'AIRSPACE_COLD', detail: 'MOAE 160B250 is cold' }],
  ['MOAE 050B100', [], { refusal: 'AIRSPACE_COLD', detail: 'MOAE is cold' }],
  ['MOAE HOT 020B100', [], { refusal: 'BAD_BLOCK', detail: 'MOAE is 5000–FL300' }],
  ['MOAE HOT 150B090', [], { refusal: 'BAD_BLOCK', detail: 'not a block: 150B090' }],
  ['P-7 HOT', [], { refusal: 'NOT_BOOKABLE', detail: 'P-7' }],
  ['LTAN-B COLD', [], { refusal: 'NOT_BOOKABLE', detail: 'LTAN-B' }],
  ['MOAE WARM', [], { refusal: 'BAD_WORD', detail: 'WARM' }],
  ['MOAE HOT @2000', [], { refusal: 'BAD_WORD', detail: '@2000' }],
  ['MOAE COLD @2000 NOW', HOT, { refusal: 'BAD_WORD', detail: 'NOW' }],
  ['MOAE', [], { refusal: 'BAD_WORD', detail: 'MOAE' }],
  ['NOPE HOT', [], { refusal: 'UNKNOWN_AIRSPACE', detail: 'NOPE' }],
  ['', [], { refusal: 'UNKNOWN_AIRSPACE', detail: '' }],
];

for (const [text, bookings, want] of REFUSED) {
  test(`${text || 'nothing typed'} is ${want.refusal} with ${bookings.map(b => b.id).join(' and ') || 'nothing booked'}`, async () => {
    const k = await airspaceKit({ bookings });
    assert.deepEqual(await k.say(text), { ok: false, refusal: want });
    assert.deepEqual(k.sot.sent, []);
  });
}

test('only its using and its controlling Position change an area', async () => {
  const k = await airspaceKit({ bookings: COMING });
  assert.deepEqual(await k.say('MOAE HOT', 'GC', 'LC'), { ok: false, refusal: { refusal: 'NOT_YOURS', by: ['OPS', 'CTR'] } });
  assert.deepEqual(await k.say('MOAE HOT', 'GC', 'CTR'), { ok: true });
});

test('every candidate of a CHOOSE is a line that is taken', async () => {
  const k = await airspaceKit({ bookings: TWO });
  const { refusal } = await k.say('MOAE COLD');
  assert.deepEqual(await k.say(refusal.candidates[1]), { ok: true });
  assert.equal(k.sot.sent[0].body.id, 'b2');
});
