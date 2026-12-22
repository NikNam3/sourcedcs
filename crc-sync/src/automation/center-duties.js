'use strict';

// What an automatic Center does for an overflight (docs/superpowers/specs/2026-12-22-center-overflights-design.md §4): the
// first duty that is due, read from the strip, its requests and history, and the way ahead. Pure and without a memory, so a
// restart, a sign-on or a sign-off loses nothing. The acts are what a controller types (docs/strip-commands.md) or answers.
//   1  an offer to this Center                                     accepts it
//   2  the flight was sent to this Center                          CI
//   3  accepted by the next Center, holding or on a heading        VIA <the rest of the route> CW <it>
//   4  accepted by the next Center, not sent there yet             FC <it>
//   5  offered, 5 minutes or less to the last fix on this side     withdraws the offer
//   6  asked in vain (UNABLE or withdrawn), as near to that fix    H <fix> … EFC in 15 minutes
//   7  holding and offered, 5 minutes or less to the EFC           withdraws the offer
//   8  holding, as near to the EFC                                 H … EFC 15 minutes later
//   9  on a heading; holding with no other Center ahead            VIA <the rest of the route>
//  10  the next Center is one the strip offers now, not asked in vain since (below)   HO <it>
// An offer goes back before the path changes (5-4-5 b: no change while a handoff is open, unless the receiver approves).
// An UNABLE stands until the hold after it was given again: no new offer before 5 minutes before the EFC (4-6-1).
// 6 waits until somebody was asked: a flight whose last fix is near when the next Center comes into reach is offered first.

const { isOpen } = require('../flight/requests.js');

const NEAR_MIN = 5;
const HOLD_MIN = 15;
const MINUTE_MS = 60_000;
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
function handOver({ frequency, lateral }, to, way, waiting) {
  if (waiting && way.rest.length) return { enter: `VIA ${way.rest.join(' ')} CW ${to}` };
  const sent = ['SENT', 'ON_FREQUENCY'].includes(frequency.state) && frequency.values.position === to;
  return sent ? null : { enter: `FC ${to}` };
}

/** Duties 5 to 10: this Center holds control. */
function keep({ pos, facts, requests, items, way, now }) {
  const { state, values: { hold } } = facts.lateral;
  const holding = state === 'HOLDING';
  const offers = requests.filter(r => isOffer(r) && r.from === pos);
  const open = offers.find(isOpen);
  const due = holding ? hold.efc === null || hold.efc - now <= NEAR_MIN * MINUTE_MS : near(way.minutesToLastFix);
  const onward = way.rest.length ? { enter: `VIA ${way.rest.join(' ')}` } : null;
  if (open) return due ? { answer: 'withdraw', requestId: open.id } : null;
  if (holding && way.next === null) return onward;
  if (holding && due) return { enter: sameHold(hold, now) };
  if (state === 'VECTORED' && onward) return onward;
  if (way.next === null) return null;
  const inVain = offers.some(r => r.to === way.next && ['REFUSED', 'WITHDRAWN'].includes(r.state));
  if (!holding && due && inVain) return { enter: holdText({ fix: way.lastFix, side: way.side }, now) };
  return way.offerable && !unableStands(items, pos, way.next) ? { enter: `HO ${way.next}` } : null;
}

/**
 * @param {object} q
 * @param {string} q.pos the Center that acts
 * @param {object} q.flight its Flight
 * @param {object[]} q.requests the flight's requests, open and closed
 * @param {object[]} q.items the flight's history items, oldest first (the store's)
 * @param {object|null} q.way way-ahead.js's wayOf with `offerable`: `next` is a route the strips offer now; null when this
 *   Center does not hold control
 * @param {number} q.now mission ms
 * @returns {{ enter: string } | { answer: string, requestId: string } | null} the first duty due, or null
 */
function centerDuty({ pos, flight, requests, items, way, now }) {
  const { facts } = flight;
  const offered = requests.find(r => isOffer(r) && isOpen(r) && r.to === pos);
  if (offered) return { answer: 'grant', requestId: offered.id };
  if (facts.frequency.state === 'SENT' && facts.frequency.values.position === pos) return { enter: 'CI' };
  const { state, values } = facts.control;
  if (values.holder !== pos) return null;
  const to = state === 'TRANSFER_AGREED' ? values.receiving.position ?? null : null;
  if (to !== null) return handOver(facts, to, way, ['HOLDING', 'VECTORED'].includes(facts.lateral.state));
  return state === 'HELD' ? keep({ pos, facts, requests, items, way, now }) : null;
}

module.exports = { centerDuty };
