'use strict';
/* Scripts a fake SOT (fake-sot.js) with the theaters, the airspaces and the
   airspace bookings: `book` appends with the next id, `change` and `cancel`
   change one, `put` and `delete` an airspace. An unknown id or key is 404. It
   has no rule of its own: those are the SOT's, so a test that wants a refusal
   sets `refuse`. */

const ASOF = '2026-11-30T12:34:00.000Z';

const MOAE = {
  theater: 'Syria', airspaceId: 'MOAE', kind: 'AREA', type: 'MOA', name: 'MOA East', controllingPositionId: 'CTR',
  usingPositionId: null, sourceText: null, floor: { value: 5000, unit: 'MSL' }, ceiling: { value: 250, unit: 'FL' },
  geometry: { source: 'POLYGON', points: [[36, 36], [36, 37], [37, 37]] }, boundaryExempt: false,
  workingFrequencyMhz: 251, origin: { from: 'HAND', id: null }, handSet: [],
};

function airspaceSot(fake, seed) {
  const records = (seed || []).map(r => ({ ...r }));
  const airspaces = [{ key: 'Syria/MOAE', record: MOAE, version: 3 }];
  let nextId = records.reduce((m, r) => Math.max(m, r.id), 0) + 1;
  const ctl = { records, airspaces, refuse: null };

  function sendBooking(body) {
    if (body.op === 'book') {
      const id = nextId++;
      records.push({ id, floor: null, ceiling: null, callsigns: [], ...body.booking, createdAt: '2026-11-30T12:00:00.000Z' });
      return { ok: true, seq: id, result: { id } };
    }
    const rec = records.find(r => r.id === body.id);
    if (!rec) return { ok: false, status: 404, error: 'Booking not found' };
    const { op, id: _id, ...fields } = body;
    if (op === 'change') Object.assign(rec, fields);
    if (op === 'cancel') records.splice(records.indexOf(rec), 1);
    return { ok: true, seq: 99 };
  }

  function sendAirspace(body) {
    const i = airspaces.findIndex(a => a.key === body.key);
    if (body.op === 'delete') {
      if (i < 0) return { ok: false, status: 404, error: 'Airspace not found' };
      airspaces.splice(i, 1);
      return { ok: true, seq: 99 };
    }
    const version = i < 0 ? 1 : airspaces[i].version + 1;
    airspaces.splice(i < 0 ? airspaces.length : i, i < 0 ? 0 : 1, { key: body.key, record: body.record, version });
    return { ok: true, seq: 99, result: { version } };
  }

  const values = {
    'bookings.airspace': () => records.slice().sort((a, b) => a.startUtc.localeCompare(b.startUtc)),
    'airspaces.all': () => airspaces,
    'theaters.all': () => [{ key: 'Caucasus', record: {} }, { key: 'Syria', record: {} }],
  };
  fake.handle({
    get: (domain, item) => {
      const value = values[domain + '.' + item];
      return value ? { state: 'OK', value: value(), asOf: ASOF } : { state: 'NONE', reason: 'UNKNOWN_ITEM' };
    },
    send: (domain, _item, body) => {
      if (ctl.refuse) return ctl.refuse;
      return domain === 'airspaces' ? sendAirspace(body) : sendBooking(body);
    },
  });
  return ctl;
}

/* One SOT record as the bookings domain stores it. */
const sotBooking = (id, sub, startUtc, endUtc, extra) => ({
  id, airspaceRef: { theater: 'Syria', airspaceId: 'MOAE' }, floor: null, ceiling: null, callsigns: [], startUtc, endUtc,
  bookedBy: { sub, name: sub }, createdAt: '2026-11-30T11:00:00.000Z', ...extra,
});

/* The SOT's refusal of a booking that another one is in the way of. */
const clash = {
  ok: false, status: 409, error: 'Already booked',
  conflict: { id: 7, startUtc: '2026-11-30T14:00:00.000Z', endUtc: '2026-11-30T15:00:00.000Z', floor: null, ceiling: { value: 150, unit: 'FL' }, callsigns: ['VIPER 1'] },
};

module.exports = { airspaceSot, sotBooking, clash, ASOF, MOAE };
