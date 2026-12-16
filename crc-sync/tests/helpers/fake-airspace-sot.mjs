// A SOT that holds the two airspace items as DES-SSOT-P05-AIRSPACE.md §5 describes them, seen through sot-client's answers:
// `get`, `subscribe`, `send`. `away()` is an outage (the last answer comes back marked `old`, a send does not arrive), `back()`
// its end. Every change is told to the subscribers, as the change stream does. `sent` is what crc-sync sent, in order.
import { createRequire } from 'node:module';
import { THEATER, msl } from './airspaces.mjs';
const require = createRequire(import.meta.url);
const { bandsMeet, bandFt } = require('../../src/airspace/limits.js');

const TOPICS = { airspaces: 'airspaces.all', bookings: 'bookings.airspace' };
const SLOT = ['startUtc', 'endUtc', 'floor', 'ceiling', 'callsigns'];
const iso = (ms) => new Date(ms).toISOString();

const whole = (id) => { if (!Number.isInteger(id)) throw new Error(`a booking's id in the SOT is a whole number, not ${id}`); return id; };

/** A booking's SOT record, `id` a whole number, from a real instant to another. */
export const bookingRecord = (id, airspaceId, floor, ceiling, startMs, endMs, callsigns = [], theater = THEATER) => ({ id: whole(id),
  airspaceRef: { theater, airspaceId }, startUtc: iso(startMs), endUtc: iso(endMs), floor, ceiling, callsigns,
  bookedBy: { sub: 'u1', name: 'Booker' }, createdAt: iso(startMs - 86400000) });

/**
 * @param {{ areas?: object[], bookings?: object[], now?: () => number, others?: Object<string, object> }} d `others`: answers by topic for what else is asked
 */
export function fakeAirspaceSot({ areas = [], bookings = [], now = () => Date.now(), others = {} } = {}) {
  let reachable = true;
  let nextId = 100;
  const data = { areas: structuredClone(areas), bookings: structuredClone(bookings) };
  const kept = new Map();
  const subscribers = [];
  const sent = [];
  const values = {
    [TOPICS.airspaces]: () => data.areas.map(record => ({ key: `${record.theater}/${record.airspaceId}`, record, version: 1 })),
    [TOPICS.bookings]: () => data.bookings,
  };
  const tell = (topic, event) => { for (const s of subscribers) if (s.topics.includes(topic)) s.on.onChange?.(event); };
  const state = (text) => { for (const s of subscribers) s.on.onState?.(text); };
  const refused = (status, error, extra = {}) => ({ ok: false, status, error, ...extra });

  /** What the SOT's validation refuses before it looks at any record. */
  function badShape({ op, id, booking, ...fields }) {
    const bad = (detail) => refused(400, 'invalid body', { detail });
    const given = op === 'book' ? Object.keys(booking) : Object.keys(fields);
    const extra = given.find(f => !(op === 'book' ? ['airspaceRef', 'bookedBy', ...SLOT] : op === 'change' ? SLOT : []).includes(f));
    if (extra) return bad(`a ${op} has no field ${extra}`);
    if (op === 'book') return typeof booking.bookedBy?.sub === 'string' && typeof booking.bookedBy.name === 'string' ? null : bad('bookedBy must be { sub, name }');
    return Number.isInteger(id) && id > 0 ? null : bad('id must be a positive integer');
  }

  function checkBooking(b) {
    const area = data.areas.find(a => a.airspaceId === b.airspaceRef.airspaceId && a.theater === b.airspaceRef.theater);
    if (!area) return refused(404, 'Airspace not found');
    if (!['MOA', 'RESTRICTED', 'WARNING', 'ATCAA'].includes(area.type)) return refused(409, 'This airspace takes no bookings');
    if (Date.parse(b.endUtc) <= Date.parse(b.startUtc)) return refused(400, 'The end must be after the start');
    const block = (x) => ({ floor: x.floor ?? area.floor, ceiling: x.ceiling ?? area.ceiling });
    const [own, limits] = [bandFt(block(b)), bandFt(area)];
    if (own.lo >= own.hi || own.lo < limits.lo || own.hi > limits.hi) return refused(400, 'The block is outside the airspace limits');
    const other = data.bookings.find(o => o.id !== b.id && o.airspaceRef.airspaceId === area.airspaceId && Date.parse(o.endUtc) > now() && Date.parse(o.startUtc) < Date.parse(b.endUtc)
      && Date.parse(b.startUtc) < Date.parse(o.endUtc) && bandsMeet(block(o), block(b)));
    if (!other) return null;
    const { id, startUtc, endUtc, callsigns } = other;
    return refused(409, 'Already booked', { conflict: { id, startUtc, endUtc, ...block(other), callsigns } });
  }

  const ops = {
    book({ booking }) {
      const b = { id: nextId++, callsigns: [], floor: null, ceiling: null, ...structuredClone(booking), createdAt: iso(now()) };
      const no = checkBooking(b) ?? (Date.parse(b.endUtc) <= now() ? refused(409, 'Booking is over') : null);
      if (no) return no;
      data.bookings.push(b);
      return { ok: true, result: { id: b.id } };
    },
    change({ id, op, ...fields }) {
      const at = data.bookings.findIndex(b => b.id === id);
      if (at < 0) return refused(404, 'Booking not found');
      if (Date.parse(data.bookings[at].endUtc) <= now()) return refused(409, 'Booking is over');
      const next = { ...data.bookings[at], ...structuredClone(fields) };
      const no = checkBooking(next) ?? (Date.parse(next.endUtc) <= now() && next.startUtc !== data.bookings[at].startUtc ? refused(409, 'Booking is over') : null);
      if (no) return no;
      data.bookings[at] = next;
      return { ok: true, result: { id } };
    },
    cancel({ id }) {
      const b = data.bookings.find(x => x.id === id);
      if (!b) return refused(404, 'Booking not found');
      if (Date.parse(b.endUtc) <= now()) return refused(409, 'Booking is over');
      data.bookings.splice(data.bookings.indexOf(b), 1);
      return { ok: true, result: { id } };
    },
  };

  return {
    data,
    sent,
    async get(domain, item) {
      const topic = `${domain}.${item}`;
      if (others[topic]) return others[topic];
      if (!values[topic]) return { state: 'NONE', reason: 'UNKNOWN_TOPIC' };
      if (!reachable) return kept.has(topic) ? { ...kept.get(topic), old: true } : { state: 'NONE', reason: 'UNREACHABLE' };
      const answer = { state: 'OK', asOf: iso(now()), value: structuredClone(values[topic]()) };
      kept.set(topic, answer);
      return structuredClone(answer);
    },
    subscribe(topics, on = {}) {
      const s = { topics, on };
      subscribers.push(s);
      queueMicrotask(() => on.onState?.(reachable ? 'live' : 'reconnecting'));
      return { close() { subscribers.splice(subscribers.indexOf(s), 1); } };
    },
    async send(domain, item, body, actor) {
      sent.push({ topic: `${domain}.${item}`, body: structuredClone(body), actor });
      if (!reachable) return refused(0, 'unreachable');
      const out = badShape(body) ?? ops[body.op](body);
      if (out.ok) tell(TOPICS.bookings, { op: body.op, id: out.result.id });
      return out;
    },
    /** Changes the stored records as the website would: `edit(data)`, then both topics are told. */
    set(edit) { edit(data); tell(TOPICS.airspaces, {}); tell(TOPICS.bookings, {}); },
    away() { reachable = false; state('reconnecting'); },
    back() { reachable = true; state('live'); },
  };
}

/** Lets every read that is under way finish. */
export const settled = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
export const wholeArea = { floor: null, ceiling: null };
export const low = { floor: msl(5000), ceiling: msl(15000) };
