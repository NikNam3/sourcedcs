// Field edits of a booking, and sending a change (docs/wip/DES-AIRSPACE.md §3.4, §3.5, §4): one at a time per area, shown as done only
// after the SOT's answer. It is 1842 mission time and 1942 real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { msl, fl, AREAS } from './helpers/airspaces.mjs';
import { airspaceKit, booked, real, as } from './helpers/airspace-kit.mjs';

const LOW = { floor: msl(5000), ceiling: msl(15000) };
const HIGH = { floor: msl(16000), ceiling: msl(25000) };
const iso = (hhmm, day) => new Date(real(hhmm, day)).toISOString();
const OPS = as('OPS');
const bodies = (k) => k.sot.sent.map(s => s.body);
const HOT = () => booked(1, LOW, '1800', '1930', ['UZI31']);
const COMING = () => booked(4, LOW, '1945', '2045', ['VIPER 11']);

const EDITS = [
  [{ kind: 'hot', bookingId: '4' }, { id: 4, startUtc: iso('1842') }],
  [{ kind: 'cold', bookingId: '1' }, { id: 1, endUtc: iso('1842') }],
  [{ kind: 'block', bookingId: '4', text: '090-180' }, { id: 4, floor: msl(9000), ceiling: fl(180) }],
  [{ kind: 'block', bookingId: '4', text: '050 100' }, { id: 4, floor: msl(5000), ceiling: fl(100) }],
  [{ kind: 'start', bookingId: '4', text: '2000' }, { id: 4, startUtc: iso('2000') }],
  [{ kind: 'end', bookingId: '4', text: '@2100' }, { id: 4, endUtc: iso('2100') }],
  [{ kind: 'end', bookingId: '1', text: '1900' }, { id: 1, endUtc: iso('1900') }],
  [{ kind: 'callsign', bookingId: '4', from: null, to: 'cobra21' }, { id: 4, callsigns: ['VIPER 11', 'COBRA21'] }],
  [{ kind: 'callsign', bookingId: '4', from: 'VIPER 11', to: 'COBRA21' }, { id: 4, callsigns: ['COBRA21'] }],
  [{ kind: 'callsign', bookingId: '4', from: 'VIPER11', to: null }, { id: 4, callsigns: [] }],
];
for (const [change, want] of EDITS) {
  test(`edit ${JSON.stringify(change)}`, async () => {
    const k = await airspaceKit({ bookings: change.kind === 'hot' ? [COMING()] : [HOT(), COMING()] });
    assert.deepEqual(await k.run(OPS, change), { ok: true });
    assert.deepEqual(bodies(k), [{ op: 'change', ...want }]);
  });
}

const REFUSED = [
  [{ kind: 'hot', bookingId: '1' }, 'ALREADY_HOT'],
  [{ kind: 'cold', bookingId: '4' }, 'AIRSPACE_COLD'],
  [{ kind: 'cold', bookingId: 'gone' }, 'OVER'],
  [{ kind: 'block', bookingId: '4', text: 'LOW' }, 'BAD_BLOCK'],
  [{ kind: 'block', bookingId: '4', text: '010B100' }, 'BAD_BLOCK'],
  [{ kind: 'end', bookingId: '1', text: '1830' }, 'BAD_TIME'],
  [{ kind: 'end', bookingId: '4', text: '1930' }, 'BAD_TIME'],
  [{ kind: 'start', bookingId: '4', text: '2050' }, 'BAD_TIME'],
  [{ kind: 'start', bookingId: '4', text: '1830' }, 'BAD_TIME'],
  [{ kind: 'end', bookingId: '4', text: 'soon' }, 'BAD_TIME'],
  [{ kind: 'callsign', bookingId: '4', from: null, to: 'VIPER11' }, 'BAD_WORD'],
  [{ kind: 'callsign', bookingId: '4', from: null, to: '  ' }, 'BAD_WORD'],
];
for (const [change, code] of REFUSED) {
  test(`edit ${JSON.stringify(change)} is ${code}`, async () => {
    const k = await airspaceKit({ bookings: [HOT(), COMING()] });
    const answer = await k.run(OPS, change);
    assert.equal(answer.refusal?.refusal, code, JSON.stringify(answer));
    assert.deepEqual(bodies(k), []);
  });
}

test('a time typed for a booking after midnight is its own day\'s', async () => {
  const k = await airspaceKit({ bookings: [booked(7, LOW, '0500', '0700', [], 1)] });
  await k.run(OPS, { kind: 'end', bookingId: '7', text: '0730' });
  assert.deepEqual(bodies(k), [{ op: 'change', id: 7, endUtc: iso('0730', 1) }]);
});

test('a new row: the whole area for an hour, or the block and the end typed', async () => {
  const k = await airspaceKit();
  await k.run(OPS, { kind: 'book', airspaceId: 'MOAE', block: '090B180', end: '2000' });
  await k.run(OPS, { kind: 'book', airspaceId: 'MOAN', block: '', end: '' });
  assert.deepEqual(bodies(k).map(b => [b.booking.airspaceRef.airspaceId, b.booking.floor, b.booking.ceiling, b.booking.endUtc]),
    [['MOAE', msl(9000), fl(180), iso('2000')], ['MOAN', null, null, iso('1942')]]);
  for (const [change, code] of [[{ airspaceId: 'P-7' }, 'NOT_BOOKABLE'], [{ airspaceId: 'NOPE' }, 'UNKNOWN_AIRSPACE'], [{ airspaceId: 'R-101', end: '1700' }, 'BAD_TIME']]) {
    assert.equal((await k.run(OPS, { kind: 'book', block: '', end: '', ...change })).refusal.refusal, code);
  }
});

test('a callsign of a hot row with a record is ENT and X ENT; without one it waits in the booking', async () => {
  const k = await airspaceKit({ bookings: [HOT()] });
  const id = k.make('VIPER11');
  const call = (from, to, ...hats) => k.run(as(...(hats.length ? hats : ['OPS'])), { kind: 'callsign', bookingId: '1', from, to });
  assert.deepEqual(await call(null, 'VIPER 11'), { ok: true });
  assert.deepEqual(k.entries(), [[id, 'GRANTED', '1', 'CONTROLLER']]);
  assert.deepEqual(await call('VIPER11', null, 'GC', 'CTR'), { ok: true });
  assert.deepEqual(k.entries(), [[id, 'ENDED', '1', 'TAKEN_BACK']]);
  assert.deepEqual(bodies(k), []);
  assert.deepEqual(await call('UZI31', 'HAWK31'), { ok: true });
  assert.deepEqual(bodies(k), [{ op: 'change', id: 1, callsigns: ['HAWK31'] }]);
  assert.deepEqual(await call('HAWK31', 'VIPER11'), { ok: true }, 'a waiting callsign becomes a flight that is there');
  assert.deepEqual(bodies(k)[1], { op: 'change', id: 1, callsigns: [] });
  assert.deepEqual(k.entries().at(-1), [id, 'GRANTED', '1', 'CONTROLLER']);
});

test('a callsign on a prohibited area\'s row is ENT and X ENT by its using Position alone; a callsign needs a strip (H307)', async () => {
  const k = await airspaceKit();
  const [viper, cobra] = [k.make('VIPER11'), k.make('COBRA21')];
  const call = (from, to, ...hats) => k.run(as(...(hats.length ? hats : ['OPS'])), { kind: 'entry', airspaceId: 'P-7', from, to });
  assert.deepEqual(await call(null, 'VIPER 11'), { ok: true });
  assert.deepEqual(k.entries(), [[viper, 'GRANTED', null, 'CONTROLLER']]);
  assert.deepEqual(await call('VIPER11', 'COBRA21'), { ok: true }, 'typed over: the one out, the other in');
  assert.deepEqual(k.entries(), [[viper, 'ENDED', null, 'TAKEN_BACK'], [cobra, 'GRANTED', null, 'CONTROLLER']]);
  assert.deepEqual(await call('COBRA21', null), { ok: true });
  assert.equal(k.entries().at(-1)[1], 'ENDED');
  assert.deepEqual((await call(null, 'HAWK31')).refusal, { refusal: 'NO_STRIP', detail: 'HAWK31' }, 'nothing to wait in');
  assert.deepEqual((await call(null, 'VIPER11', 'CTR')).refusal, { refusal: 'NOT_YOURS', by: ['OPS'] });
  assert.equal((await k.run(as('OPS'), { kind: 'entry', airspaceId: 'MOAE', from: null, to: 'VIPER11' })).refusal.refusal, 'NOT_YOURS', 'a booked area: on its booking\'s row');
  assert.deepEqual(bodies(k), [], 'the SOT hears nothing of it');
});

test('a prohibited area used by another Position is that Position\'s, not OPS\'s (H306)', async () => {
  const k = await airspaceKit({ areas: AREAS.map(a => (a.airspaceId === 'P-7' ? { ...a, usingPositionId: 'CTR' } : a)) });
  const viper = k.make('VIPER11');
  const call = (hat) => k.run(as(hat), { kind: 'entry', airspaceId: 'P-7', from: null, to: 'VIPER11' });
  assert.deepEqual((await call('OPS')).refusal, { refusal: 'NOT_YOURS', by: ['CTR'] });
  assert.deepEqual(await call('CTR'), { ok: true });
  assert.deepEqual(k.entries(), [[viper, 'GRANTED', null, 'CONTROLLER']]);
});

test('a flight with a permission in the other block is moved, not let in twice', async () => {
  const k = await airspaceKit({ bookings: [HOT(), booked(2, HIGH, '1830', '1930')] });
  const id = k.make('VIPER11');
  for (const bookingId of ['1', '2']) await k.run(OPS, { kind: 'callsign', bookingId, from: null, to: 'VIPER11' });
  assert.deepEqual(k.entries(), [[id, 'GRANTED', '2', 'CONTROLLER']]);
});

test('two callsigns added to one booking at the same moment both stay', async () => {
  const k = await airspaceKit({ bookings: [COMING()] });
  const add = (to, hat) => k.run(as(hat), { kind: 'callsign', bookingId: '4', from: null, to });
  assert.deepEqual(await Promise.all([add('COBRA21', 'OPS'), add('HAWK31', 'CTR')]), [{ ok: true }, { ok: true }]);
  assert.deepEqual(k.sot.data.bookings[0].callsigns, ['VIPER 11', 'COBRA21', 'HAWK31']);
});

test('an ack comes after the SOT\'s new list was read; the actor is the controller', async () => {
  const k = await airspaceKit({ bookings: [COMING()] });
  await k.say('MOAE HOT');
  assert.deepEqual(k.areas.running('MOAE').map(b => b.id), ['4']);
  assert.deepEqual(k.sot.sent[0].actor, { sub: 'REAPER', name: 'REAPER' });
});

test('a clash names the booking in the way, in mission time', async () => {
  const k = await airspaceKit({ bookings: [booked(5, LOW, '1945', '2045', ['UZI31'])] });
  assert.deepEqual(await k.say('MOAE HOT 090B180 COLD @2000'),
    { ok: false, refusal: { refusal: 'CONFLICT', conflict: { block: '5000–15000', start: '1945', end: '2045', callsigns: ['UZI31'] } } });
});

test('the SOT away, failing or not there at all: nothing is shown as done', async () => {
  const away = { ok: false, refusal: { refusal: 'SOT_UNAVAILABLE' } };
  const k = await airspaceKit({ bookings: [COMING()] });
  k.sot.away();
  assert.deepEqual(await k.say('MOAE HOT'), away);
  k.sot.back();
  for (const [answer, want] of [
    [{ ok: false, status: 503, error: 'x' }, { refusal: 'SOT_UNAVAILABLE' }],
    [{ ok: false, status: 409, error: 'Booking is over' }, { refusal: 'OVER' }],
    [{ ok: false, status: 404, error: 'Booking not found' }, { refusal: 'OVER' }],
    [{ ok: false, status: 409, error: 'This airspace takes no bookings' }, { refusal: 'SOT_REFUSED', detail: 'This airspace takes no bookings' }],
    [{ ok: false, status: 400, error: 'invalid body', detail: 'callsigns must be names' }, { refusal: 'SOT_REFUSED', detail: 'callsigns must be names' }],
    [{ ok: false, status: 400, error: 'The end must be after the start' }, { refusal: 'SOT_REFUSED', detail: 'The end must be after the start' }],
  ]) {
    k.sot.send = async () => answer;
    assert.deepEqual(await k.say('MOAE HOT'), { ok: false, refusal: want });
  }
  k.sot.send = async () => { throw new Error('boom'); };
  assert.deepEqual(await k.say('MOAE HOT'), away);
  k.sot.send = async () => ({ ok: true });
  assert.deepEqual(await k.say('MOAE HOT'), { ok: true }, 'the area is not stuck after a throw');
  const none = await airspaceKit({ sot: null });
  assert.deepEqual(await none.say('MOAE HOT'), away);
});

test('a list that does not come back holds an ack for 5 s at most', async (t) => {
  const k = await airspaceKit({ bookings: [COMING()] });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  k.sot.get = () => new Promise(() => {});
  let answer = null;
  const ran = k.say('MOAE HOT').then(a => { answer = a; });
  for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
  assert.equal(answer, null);
  t.mock.timers.tick(5000);
  await ran;
  assert.deepEqual(answer, { ok: true });
});

test('a booking made here is its controller\'s on the website too: their account, and the name shown', async () => {
  const k = await airspaceKit();
  await k.run({ ...as('OPS'), user: { sub: 'account-1', name: 'REAPER' } }, { kind: 'line', text: 'MOAE HOT' });
  await k.run(as('OPS'), { kind: 'line', text: 'MOAN HOT' });
  const by = Object.fromEntries(k.sot.data.bookings.map(b => [b.airspaceRef.airspaceId, b.bookedBy]));
  assert.deepEqual(by, { MOAE: { sub: 'account-1', name: 'REAPER' }, MOAN: { sub: 'REAPER', name: 'REAPER' } });
});
