'use strict';
/* Scripts a fake SOT (fake-sot.js) as the bookings/airspace collection: `book`
   appends with the next id and a createdAt, `move` and `cancel` change it, an
   unknown id is 404. No conflict rule: that is the SOT's, so a test that wants
   a 409 sets `refuse`. */

const ASOF = '2026-11-30T12:34:00.000Z';

function airspaceSot(fake, seed) {
  const records = (seed || []).map(r => ({ ...r }));
  let nextId = records.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  const ctl = { records, refuse: null };
  fake.handle({
    get: (domain, item) => (domain === 'bookings' && item === 'airspace')
      ? { state: 'OK', value: records.slice().sort((a, b) => a.startUtc.localeCompare(b.startUtc)), asOf: ASOF }
      : { state: 'NONE', reason: 'UNKNOWN_ITEM' },
    send: (domain, item, body) => {
      if (ctl.refuse) return ctl.refuse;
      if (body.op === 'book') {
        const id = nextId++;
        records.push({ id, ...body.booking, createdAt: '2026-11-30T12:00:00.000Z' });
        return { ok: true, seq: id, result: { id } };
      }
      const rec = records.find(r => r.id === body.id);
      if (!rec) return { ok: false, status: 404, error: 'Booking not found' };
      if (body.op === 'move') Object.assign(rec, { startUtc: body.startUtc, endUtc: body.endUtc, altitudeFt: body.altitudeFt });
      if (body.op === 'cancel') records.splice(records.indexOf(rec), 1);
      return { ok: true, seq: 99 };
    },
  });
  return ctl;
}

/* One SOT record as the bookings domain stores it. */
const sotBooking = (id, sub, startUtc, endUtc, extra) => ({
  id, airspaceRef: { theater: 'Syria', airspaceId: 'MOA-1' }, altitudeFt: 10000, startUtc, endUtc,
  bookedBy: { sub, name: sub }, createdAt: '2026-11-30T11:00:00.000Z', ...extra,
});

module.exports = { airspaceSot, sotBooking, ASOF };
