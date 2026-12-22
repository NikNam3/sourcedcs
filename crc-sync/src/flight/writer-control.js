'use strict';

// The control side of the writer rules (docs/wip/DES-STATE-MODEL.md §5.2 control, §5.6; H205, H213; STATE-MODEL-PLAN-S1
// Task 12; questions.md Q19). writer-rules.js calls these; they answer null (may) or a refusal.
//   controlRule   the hat holds control of the flight (HELD or TRANSFER_AGREED); or, during TRANSFER_AGREED, it is the
//                 receiving Position, the trigger is CHECK_IN, the route's frequency is not `stays` and the flight was
//                 sent to the receiver's frequency (frequency SENT or ON_FREQUENCY to it): H205, the receiver's
//                 instruction implies the check-in, which a pilot never told to call cannot make (2-1-15 a 2: "radar
//                 handoff and frequency change ... completed"; final review 2 #1). Control NONE: NOBODY_HOLDS_CONTROL.
//                 Else NOT_WRITER naming the holder.
//   approval      the holder's change of path, altitude, speed or clearance (the four facts of Q19) needs the approval
//                 of every Position the flight is being handed or pointed out to and that has not taken it yet:
//                 the receiver of the holder's open (OPEN/STANDING_BY) control offer, "while the handoff is being
//                 initiated" (5-4-5 b, ruling M14), control's receiving Position during TRANSFER_AGREED ("after
//                 acceptance", 5-4-5 b) and the receiver of every APPROVED point-out of the flight (5-4-7 a 2).
//                 `input.attest` ("coordinated with", DES §5.2 control; the grammar's trailing `CW <POS>…`) lists the
//                 approvals given (STATE-MODEL-PLAN-S2 S9; questions.md Q6): every one still needed and not listed →
//                 RECEIVER_APPROVAL_NEEDED naming it (several: all, as candidates). A listed Position whose approval is
//                 not needed does no harm. A Position the same session holds is asked nothing: one controller has nobody
//                 to coordinate with (H289). An attest that is not a list of Position names is BAD_ARGS. An outside
//                 receiver (H213) accepted nothing in CRC, so it asks no approval.

const { refuse } = require('./refusal.js');
const { isOpen } = require('./requests.js');

/** The facts whose changes need the receiver's approval (5-4-5 b: "flight path, altitude, speed"; Q19 adds clearance). */
const APPROVAL_FACTS = Object.freeze(['vertical', 'lateral', 'speed', 'clearance']);

const unique = (xs) => [...new Set(xs.filter(x => typeof x === 'string' && x.length > 0))];

/**
 * NOT_WRITER naming who may: one Position as `by`, several as `candidates`, none bare (with `detail`).
 * @param {Array<string|null|undefined>} who
 * @param {string} [detail] said when nobody is named
 */
function notWriter(who, detail) {
  const names = unique(who);
  if (names.length === 1) return refuse('NOT_WRITER', { by: names[0] });
  if (names.length > 1) return refuse('NOT_WRITER', { candidates: names });
  return refuse('NOT_WRITER', detail ? { detail } : {});
}

/** The flight was told to call `position` (or is on its frequency): the frequency fact names it. */
function sentTo(flight, position) {
  const f = flight.facts.frequency;
  return Boolean(f) && ['SENT', 'ON_FREQUENCY'].includes(f.state) && f.values.position === position;
}

/** The receiver's instruction stands for the check-in on this trigger and route (H205; not where it `stays`, 4-7-3). */
function impliesCheckIn(trigger, route) {
  return trigger === 'CHECK_IN' && !(route && route.frequency === 'stays');
}

/** The Positions whose approval the holder's change of `flight` needs (5-4-5 b, M14, 5-4-7 a 2), the hat excluded. */
function approvers(flight, hat, world) {
  const out = [];
  const c = flight.facts.control;
  for (const r of Object.values(world.requests)) {
    if (r.subjectId === flight.id && r.fact === 'control' && r.from === c.values.holder && isOpen(r)) out.push(r.to);
  }
  if (c.state === 'TRANSFER_AGREED' && c.values.receiving && c.values.receiving.position) out.push(c.values.receiving.position);
  for (const r of Object.values(world.relations)) {
    if (r.kind !== 'pointOut' || r.state !== 'APPROVED') continue;
    if (!r.parties.some(p => p.role === 'flight' && p.flightId === flight.id)) continue;
    const receiver = r.parties.find(p => p.role === 'receiver');
    if (receiver && receiver.positionId) out.push(receiver.positionId);
  }
  return unique(out).filter(p => p !== hat);
}

/** The Positions the entry states it coordinated with (S9), [] for none, or null when `attest` is not a list of names. */
function attested(input) {
  if (input.attest === undefined) return [];
  return Array.isArray(input.attest) && input.attest.every(p => typeof p === 'string' && p) ? input.attest : null;
}

/** null when every approval the holder's change needs is attested, else RECEIVER_APPROVAL_NEEDED (or BAD_ARGS). */
function approval(flight, q) {
  const given = attested(q.input);
  if (given === null) return refuse('BAD_ARGS', { detail: 'attest is a list of Positions' });
  const own = q.input.sessionHats ?? [];
  const missing = approvers(flight, q.hat, q.world).filter(p => !given.includes(p) && !own.includes(p));
  if (missing.length === 0) return null;
  return refuse('RECEIVER_APPROVAL_NEEDED', missing.length === 1 ? { by: missing[0] } : { candidates: missing });
}

/**
 * May the hat give the flight an instruction as its controller (see the head of this file)?
 * @param {object|null} flight the flight whose control decides
 * @param {object} q the question (writer-rules.js)
 * @param {boolean} needsApproval the entry changes path, altitude, speed or clearance (Q19)
 * @returns {null|object} null or a refusal
 */
function controlRule(flight, q, needsApproval) {
  if (!flight || !flight.facts || !flight.facts.control) return notWriter([], 'no flight whose control decides');
  const c = flight.facts.control;
  if (c.state === 'NONE') return refuse('NOBODY_HOLDS_CONTROL', { detail: flight.id });
  const { holder, receiving, route, trigger } = c.values;
  if (holder === q.hat) return needsApproval ? approval(flight, q) : null;
  if (c.state === 'TRANSFER_AGREED' && receiving && receiving.position === q.hat && impliesCheckIn(trigger, route)
    && sentTo(flight, q.hat)) return null;
  return notWriter([holder]);
}

/** Is the hat the one who instructs the flight now? */
const instructs = (flight, hat) => controlRule(flight, { hat }, false) === null;

module.exports = { APPROVAL_FACTS, notWriter, controlRule, instructs };
