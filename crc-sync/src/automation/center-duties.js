'use strict';

// What an automatic Center does for an overflight (docs/superpowers/specs/2026-12-22-center-overflights-design.md §4): the
// first duty that is due, read from the strip, its requests and history, and the way ahead. Pure and without a memory, so a
// restart, a sign-on or a sign-off loses nothing. The acts are what a controller types (docs/strip-commands.md) or answers.
//   0  the flight's aircraft is lost (shot down, crashed)            nothing, and ends the strip after DROP_S
//   1  an offer to this Center                                     accepts it
//   2  the flight was sent to this Center                          CI
//   3  accepted by the next Center, holding or on a heading        VIA <the rest of the route> CW <it>
//   4  accepted by the next Center, not sent there yet             FC <it>
//   -  cleared short of the end of its route, no offer open        C <its last fix>: nothing keeps it here, and it would hold (4-6-1)
//   5  offered, 5 minutes or less to the last fix on this side     withdraws the offer
//   6  asked in vain (UNABLE or withdrawn), as near to that fix    H <fix> … EFC in 15 minutes
//   7  holding and offered, 5 minutes or less to the EFC           withdraws the offer
//   8  holding, as near to the EFC                                 H … EFC 15 minutes later
//   9  on a heading; holding with no other Center ahead            VIA <the rest of the route>
//  10  the next Center is one the strip offers now, not asked in vain since (below)   HO <it>
// The time of 0 is `local`: 10-3-1 gives an unreported aircraft 30 minutes, but of this one it is certain. Only the holder ends it.
// An offer goes back before the path changes (5-4-5 b: no change while a handoff is open, unless the receiver approves).
// An UNABLE stands until the hold after it was given again: no new offer before 5 minutes before the EFC (4-6-1).
// Taken early over a corner of its airspace, a flight is not given back while it still flies where it came from: the two would pass it to and fro.
// 6 waits until somebody was asked: a flight whose last fix is near when the next Center comes into reach is offered first.

const { isOpen } = require('../flight/requests.js');

const NEAR_MIN = 5;
const HOLD_MIN = 15;
const MINUTE_MS = 60_000;
const DROP_S = 5 * 60;
const LEG = '10NM';

const isOffer = (r) => r.fact === 'control' && r.transition.kind === 'agree';
const near = (minutes) => minutes !== null && minutes <= NEAR_MIN;

/** Mission ms as the typed `hhmm`, Zulu. */
function hhmm(ms) {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** The hold typed, its EFC HOLD_MIN after `from`. */
const holdText = ({ fix, side, leg = LEG, turns = 'R' }, from) =>
  ['H', fix, side, leg, turns === 'L' ? 'L' : null, 'EFC', hhmm(from + HOLD_MIN * MINUTE_MS)].filter(Boolean).join(' ');

/** The hold the flight flies, given again. */
function sameHold(hold, now) {
  const leg = hold.legNm !== null ? `${hold.legNm}NM` : hold.legMin !== null ? `${hold.legMin}M` : LEG;
  return holdText({ fix: hold.fix, side: hold.dir, leg, turns: hold.turns }, Math.max(hold.efc ?? now, now));
}

/** Whether the hold has to be given again: its EFC is near, or it has none. */
const isEfcNear = (hold, now) => hold.efc === null || hold.efc - now <= NEAR_MIN * MINUTE_MS;

/** The last answer to `pos`'s offers to `to` was UNABLE, and no hold was given again since (see the head). */
function unableStands(items, pos, to) {
  for (const { changes } of [...items].reverse()) {
    if (changes.some(c => c.ref.type === 'fact' && c.ref.fact === 'lateral' && c.from?.state === 'HOLDING' && c.to?.state === 'HOLDING')) return false;
    const answered = changes.find(c => c.ref.type === 'request' && c.to && isOffer(c.to) && c.to.from === pos && c.to.to === to);
    if (answered && !isOpen(answered.to)) return answered.to.state === 'REFUSED';
  }
  return false;
}

/** Duties 3 and 4: control is agreed to another Center. */
function handOver({ frequency, lateral }, to, way) {
  const rest = ['HOLDING', 'VECTORED'].includes(lateral.state) ? way().rest : [];
  if (rest.length) return { enter: `VIA ${rest.join(' ')} CW ${to}` };
  const sent = ['SENT', 'ON_FREQUENCY'].includes(frequency.state) && frequency.values.position === to;
  return sent ? null : { enter: `FC ${to}` };
}

/** Duties 5 to 10: this Center holds control. */
function keep({ pos, facts, requests, items, way, offers, clearedTo, now }) {
  const { state, values: { hold } } = facts.lateral;
  const holding = state === 'HOLDING';
  const made = requests.filter(r => isOffer(r) && r.from === pos);
  const open = made.find(isOpen);
  if (clearedTo !== null && !open) return { enter: `C ${clearedTo}` };
  const efcNear = holding && isEfcNear(hold, now);
  if (holding && open) return efcNear ? { answer: 'withdraw', requestId: open.id } : null;
  const { next: ahead, back, lastFix, minutesToLastFix, side, rest } = way();
  const next = back ? null : ahead; // whoever it came from has it again only when it has left there
  const due = holding ? efcNear : near(minutesToLastFix);
  if (open) return due ? { answer: 'withdraw', requestId: open.id } : null;
  const onward = rest.length ? { enter: `VIA ${rest.join(' ')}` } : null;
  if (holding && next === null) return onward;
  if (holding && due) return { enter: sameHold(hold, now) };
  if (state === 'VECTORED' && onward) return onward;
  if (next === null) return null;
  const inVain = made.some(r => r.to === next && ['REFUSED', 'WITHDRAWN'].includes(r.state));
  if (!holding && due && inVain) return { enter: holdText({ fix: lastFix, side }, now) };
  return !unableStands(items, pos, next) && offers(next) ? { enter: `HO ${next}` } : null;
}

/**
 * @param {object} q
 * @param {string} q.pos the Center that acts
 * @param {object} q.flight its Flight
 * @param {object[]} q.requests the flight's requests, open and closed
 * @param {object[]} q.items the flight's history items, oldest first (the store's)
 * @param {number|null} q.lostS the seconds since its aircraft was lost, null when it is not
 * @param {() => object} q.way way-ahead.js's wayOf, asked only when a duty needs it
 * @param {(to: string) => boolean} q.offers whether the strips offer the Position a handoff now
 * @param {string|null} q.clearedTo the last fix of its route when its clearance ends short of it (flight/clearance-limit.js), else null
 * @param {number} q.now mission ms
 * @returns {{ enter: string } | { end: true } | { answer: string, requestId: string } | null} the first duty due, or null
 */
function centerDuty({ pos, flight, requests, items, lostS, way, offers, clearedTo, now }) {
  const { facts } = flight;
  if (lostS !== null) return lostS >= DROP_S && facts.control.values.holder === pos ? { end: true } : null;
  const offered = requests.find(r => isOffer(r) && isOpen(r) && r.to === pos);
  if (offered) return { answer: 'grant', requestId: offered.id };
  if (facts.frequency.state === 'SENT' && facts.frequency.values.position === pos) return { enter: 'CI' };
  const { state, values } = facts.control;
  if (values.holder !== pos) return null;
  const to = state === 'TRANSFER_AGREED' ? values.receiving.position ?? null : null;
  if (to !== null) return handOver(facts, to, way);
  return state === 'HELD' ? keep({ pos, facts, requests, items, way, offers, clearedTo, now }) : null;
}

module.exports = { centerDuty, holdText, sameHold, isEfcNear };
