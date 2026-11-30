import { test } from 'node:test';
import assert from 'node:assert/strict';

// The booking calendar from the SOT's bookings.airspace answer (docs/adr/0098 §9, docs/wip/DES-SSOT-P04.md §5.3): the
// message carries the answer's state (OK, OLD with its asOf, UNAVAILABLE), sends on change only, and never names a sub.
const { AirspaceCalendar } = await import('../src/efsp/airspace-calendar.js');

function calendar(known, { now = Date.parse('2026-10-05T09:00:00Z'), theater = 'Syria', bookingUrl = 'https://x/bookings.html' } = {}) {
  const sent = [];
  const state = { now, theater, known };
  const cal = new AirspaceCalendar({
    bookings: () => state.known,
    currentTheater: () => state.theater, bookingUrl, onChange: (m) => sent.push(m), wallClock: { now: () => state.now },
  });
  return { cal, sent, state };
}
const ok = (...value) => ({ state: 'OK', asOf: '2026-10-05T08:59:00.000Z', value });
const old = (...value) => ({ ...ok(...value), old: true, asOf: '2026-10-05T08:42:00.000Z' });
const b = (id, h, theater = 'Syria') => ({
  id: `${id}-${h}`, airspaceRef: { theater, airspaceId: id }, altitudeFt: 10000,
  startUtc: `2026-10-05T${String(h).padStart(2, '0')}:00:00.000Z`, endUtc: `2026-10-05T${String(h + 1).padStart(2, '0')}:00:00.000Z`,
  bookedBy: { sub: 'secret-sub', name: 'Ann' }, createdAt: '2026-10-01T00:00:00.000Z',
});

test('calendar OK: the next 3 per airspace, this theater only, sorted, with the link; by is the name, no sub', () => {
  const { cal, sent } = calendar(ok(b('MOA-1', 15), b('MOA-1', 11), b('MOA-1', 13), b('MOA-1', 12), b('MOA-2', 10, 'Other'), b('MOA-2', 10)));
  assert.equal(cal.notify(), true);
  const m = sent[0];
  assert.equal(m.type, 'efsp-airspace-calendar');
  assert.equal(m.state, 'OK');
  assert.equal(m.asOf, null);
  assert.equal(m.theater, 'Syria');
  assert.equal(m.bookingUrl, 'https://x/bookings.html');
  assert.deepEqual(m.byAirspace['MOA-1'].map(x => x.startUtc.slice(11, 13)), ['11', '12', '13']);
  assert.deepEqual(m.byAirspace['MOA-1'][0], { startUtc: '2026-10-05T11:00:00.000Z', endUtc: '2026-10-05T12:00:00.000Z', by: 'Ann', altitudeFt: 10000 });
  assert.equal(m.byAirspace['MOA-2'].length, 1, 'the Other theater booking is not in it');
  assert.ok(!JSON.stringify(m).includes('secret-sub'), 'no sub reaches a frame');
});

test('calendar OLD: the kept bookings with the answer\'s asOf', () => {
  const { cal, sent } = calendar(old(b('MOA-1', 11)));
  cal.notify();
  assert.equal(sent[0].state, 'OLD');
  assert.equal(sent[0].asOf, '2026-10-05T08:42:00.000Z');
  assert.equal(sent[0].byAirspace['MOA-1'].length, 1);
  assert.ok(!JSON.stringify(sent[0]).includes('secret-sub'));
});

test('calendar UNAVAILABLE: no answer yet, or a NONE answer, gives no bookings', () => {
  const { cal, sent, state } = calendar(null);
  cal.notify();
  assert.deepEqual({ state: sent[0].state, asOf: sent[0].asOf, byAirspace: sent[0].byAirspace }, { state: 'UNAVAILABLE', asOf: null, byAirspace: {} });
  state.known = { state: 'NONE', reason: 'UNREACHABLE' };
  assert.equal(cal.notify(), false, 'still unavailable: nothing new to send');
  state.known = ok(b('MOA-1', 11));
  assert.equal(cal.notify(), true);
  assert.equal(sent[1].state, 'OK');
});

test('calendar: malformed records are skipped; a missing name or altitude reads as empty', () => {
  const { cal } = calendar(ok(b('MOA-1', 11), { junk: 1 }, { ...b('MOA-1', 12), startUtc: 'nope' }, null, { ...b('MOA-1', 13), bookedBy: null, altitudeFt: 'x' }));
  assert.deepEqual(cal.message().byAirspace['MOA-1'].map(x => [x.by, x.altitudeFt]), [['Ann', 10000], ['', null]]);
});

test('calendar: no link when the public URL is unset', () => {
  const { cal, sent } = calendar(ok(), { bookingUrl: null });
  cal.notify();
  assert.ok(!('bookingUrl' in sent[0]));
});

test('calendar: sent on change only', () => {
  const { cal, sent, state } = calendar(ok(b('MOA-1', 11)));
  cal.notify();
  state.known = ok(b('MOA-1', 11));
  assert.equal(cal.notify(), false, 'same data');
  state.known = old(b('MOA-1', 11));
  assert.equal(cal.notify(), true, 'the answer going old is a change');
  state.known = ok(b('MOA-1', 11), b('MOA-1', 13));
  assert.equal(cal.notify(), true);
  assert.equal(sent.length, 3);
});

test('calendar: a booking that has ended drops out, and a theater change is a change', () => {
  const { cal, sent, state } = calendar(ok(b('MOA-1', 11)));
  cal.notify();
  state.theater = 'Other';
  assert.equal(cal.notify(), true);
  assert.deepEqual(sent[1].byAirspace, {});
  state.theater = 'Syria';
  cal.notify();
  state.now = Date.parse('2026-10-05T12:30:00Z');
  assert.equal(cal.notify(), true);
  assert.deepEqual(sent[sent.length - 1].byAirspace, {});
});
