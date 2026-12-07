'use strict';

// The one field rule of a surface entry on a flight that is on the ground (STATE-MODEL-PLAN-S2 S11; questions.md Q4
// rule 2; handoff finding 1). A flight on the ground at a known field (its surface runwayEnd names one) takes no entry
// naming another field: a runway end (luaw, takeoff, holdShort), an end of taxi's hold-short list, or the field the
// entry carries (`field`, the grammar's or a typed `@field`). It cannot be lined up on, cleared off, or held short of
// another airport's runway than the one it is at (3-9-4, 3-9-10, 3-7-2). land and continue are airborne kinds: an
// arrival may be cleared to another field's runway (a divert, S11), so nothing here binds them. writer-rules.js (the
// writer field) and facts/surface.js (the transition) ask the same question, so the rule is stated once.

const { GROUND } = require('./surface-values.js');

/** The fields `args` name: its runwayEnd's, its hold-short ends', its field; unknown ends name none. */
function namedFields(args, lookups) {
  const ends = [args.runwayEnd, ...(Array.isArray(args.holdShort) ? args.holdShort : [])].filter(e => typeof e === 'string');
  const fields = ends.map(e => lookups.fieldOf(e)).filter(f => typeof f === 'string' && f);
  if (typeof args.field === 'string' && args.field) fields.push(args.field);
  return [...new Set(fields)];
}

/**
 * @param {{ state, values }|null|undefined} surface the flight's surface fact
 * @param {object} args the entry's args
 * @param {object} lookups
 * @returns {string|null} why the entry names another field than the one the flight is on, or null
 */
function otherFieldProblem(surface, args, lookups) {
  if (!surface || !GROUND.includes(surface.state) || typeof surface.values.runwayEnd !== 'string') return null;
  const own = lookups.fieldOf(surface.values.runwayEnd);
  if (typeof own !== 'string' || !own) return null;
  const other = namedFields(args ?? {}, lookups).find(f => f !== own);
  return other === undefined ? null : `on the ground at ${own}, not ${other} (S11)`;
}

/**
 * @param {{ state, values }|null|undefined} surface the flight's surface fact
 * @param {object} lookups
 * @returns {string|null} the field the surface says the flight departs or departed from (see the head)
 */
function surfaceDepartureField(surface, lookups) {
  if (!surface) return null;
  const v = surface.values;
  if (GROUND.includes(surface.state)) return typeof v.runwayEnd === 'string' ? lookups.fieldOf(v.runwayEnd) ?? null : null;
  return typeof v.departedFrom === 'string' && v.departedFrom ? v.departedFrom : null;
}

module.exports = { otherFieldProblem, surfaceDepartureField };
