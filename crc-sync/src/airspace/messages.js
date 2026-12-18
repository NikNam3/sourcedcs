'use strict';

// The airspace frames, and the shape of the one message a client sends (docs/wip/AIRSPACE-PLAN.md "Shapes"):
//   airspace-change    { version, clientMutationId, change }, answered by
//   airspace-ack       { version, clientMutationId, ok, refusal?: { code, detail?, by?, candidates?, conflict? } }, to the sender alone
//   airspace-snapshot  { version, state, areas, rows, words }   airspace-delta  { version, state, rows, words }, each list whole (view.js)
// change: { kind: 'line', text } | { kind: 'hot'|'cold', bookingId } | { kind: 'block'|'start'|'end', bookingId, text } |
//   { kind: 'callsign', bookingId, from, to } | { kind: 'entry', airspaceId, from, to } (a row without a booking: a prohibited area's,
//   H307) | { kind: 'book', airspaceId, block, end }

const VERSION = 1;
const CHANGE = 'airspace-change';
const ACK = 'airspace-ack';
const SNAPSHOT = 'airspace-snapshot';
const DELTA = 'airspace-delta';
const TEXT_MAX = 200;

const isText = (x) => typeof x === 'string' && x.length <= TEXT_MAX;
const isId = (x) => isText(x) && x.length > 0;
const isTextOrNull = (x) => x === null || isText(x);

const ofBooking = (more = {}) => ({ bookingId: isId, ...more });
const CHANGES = new Map(Object.entries({
  line: { text: isText },
  hot: ofBooking(), cold: ofBooking(),
  block: ofBooking({ text: isText }), start: ofBooking({ text: isText }), end: ofBooking({ text: isText }),
  callsign: ofBooking({ from: isTextOrNull, to: isTextOrNull }),
  entry: { airspaceId: isId, from: isTextOrNull, to: isTextOrNull },
  book: { airspaceId: isId, block: isTextOrNull, end: isTextOrNull },
}));

/** Has `x` exactly the keys of `shape`, each as it says? */
const has = (x, shape) => x !== null && typeof x === 'object' && Object.keys(x).length === Object.keys(shape).length
  && Object.entries(shape).every(([key, check]) => Object.hasOwn(x, key) && check(x[key]));

const isChange = (x) => CHANGES.has(x?.kind) && has(x, { kind: isText, ...CHANGES.get(x.kind) });
const isWellFormed = (msg) => has(msg, { type: (t) => t === CHANGE, version: (v) => v === VERSION, clientMutationId: isId, change: isChange });

/** @param {{ ok: true } | { ok: false, refusal: object }} outcome changes.js's */
function ackFrame(clientMutationId, outcome) {
  const head = { version: VERSION, type: ACK, clientMutationId, ok: outcome.ok };
  if (outcome.ok) return head;
  const { refusal: code, ...more } = outcome.refusal;
  return { ...head, refusal: { code, ...more } };
}
const snapshotFrame = (view) => ({ version: VERSION, type: SNAPSHOT, ...view });
const deltaFrame = ({ state, rows, words }) => ({ version: VERSION, type: DELTA, state, rows, words });

module.exports = { CHANGE, FRAME_TYPES: Object.freeze([ACK, SNAPSHOT, DELTA]), CHANGE_KINDS: Object.freeze([...CHANGES.keys()]), isWellFormed, ackFrame, snapshotFrame,
  deltaFrame };
