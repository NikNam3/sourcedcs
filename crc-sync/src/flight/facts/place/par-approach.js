'use strict';

// parApproach, a place fact of a runway end that has a precision approach radar (`ends[E].par` in its facility file;
// docs/adr/0190): the approach values the PAR controller set in place of the file's. The A cursor is the commissioned
// glidepath and the values follow the situation and the weather, which the controller judges (decisions H153; ADR
// 0130's values, now a fact): TDZE, TCH, DH and the glidepath angle (par-values.js, the limits ours). A value null is the
// file's (TDZE null there: the threshold's terrain elevation); the sensor resolves them (src/par/approach.js), never this
// machine.
//   DEFAULTS  nothing set: every value null
//   SET       at least one value set
// Kinds `set { field, value }` and `reset { field }` (the last reset returns to DEFAULTS). The writer is the PAR of the
// end's field (`fieldRole`): a hat with the PAR role that works this field, so a PAR of another field or Facility may not.
// A mission load makes the places anew (store/reset.js), so every value goes back to the file's (V26-PLAN-PAR Q4).

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../efsp/authority/roles.js');
const { PAR_VALUE_FIELDS, validateParValue } = require('./par-values.js');

const STATES = ['DEFAULTS', 'SET'];
const CITE = 'H153; ADR 0190 (the PAR controller sets the approach values)';
const NONE = Object.freeze(Object.fromEntries(PAR_VALUE_FIELDS.map(f => [f, null])));

const fieldProblem = (field) => (PAR_VALUE_FIELDS.includes(field) ? null : refuse('BAD_ARGS', { detail: `unknown PAR value ${field} (${PAR_VALUE_FIELDS.join(', ')})` }));
const stateOf = (values) => (PAR_VALUE_FIELDS.every(f => values[f] === null) ? 'DEFAULTS' : 'SET');

function set(fact, args) {
  const bad = checkArgs(args, { required: ['field', 'value'] }) ?? fieldProblem(args.field);
  if (bad) return bad;
  if (args.value === null) return refuse('BAD_ARGS', { detail: `${args.field}: a value (reset gives the file's back)` });
  const checked = validateParValue(args.field, args.value);
  if (!checked.ok) return refuse('BAD_ARGS', { detail: checked.detail });
  const values = { ...fact.values, [args.field]: checked.value };
  return { state: stateOf(values), values };
}

function reset(fact, args) {
  const bad = checkArgs(args, { required: ['field'] }) ?? fieldProblem(args.field);
  if (bad) return bad;
  if (fact.values[args.field] === null) return refuse('BAD_TRANSITION', { detail: `${args.field} is not set` });
  const values = { ...fact.values, [args.field]: null };
  return { state: stateOf(values), values };
}

/** A stored fact the machine could have made: exactly the four values, each null or a typed value, and the matching state. */
function check(next) {
  const keys = Object.keys(next.values);
  if (keys.length !== PAR_VALUE_FIELDS.length || !PAR_VALUE_FIELDS.every(f => keys.includes(f))) return `parApproach carries exactly { ${PAR_VALUE_FIELDS.join(', ')} }`;
  for (const f of PAR_VALUE_FIELDS) {
    const v = next.values[f];
    if (v === null) continue;
    const checked = validateParValue(f, v);
    if (!checked.ok || checked.value !== v) return `parApproach ${f}: ${checked.ok ? 'not on its step' : checked.detail}`;
  }
  return next.state === stateOf(next.values) ? null : `parApproach ${next.state} with ${JSON.stringify(next.values)}`;
}

const WRITER = Object.freeze({ by: 'fieldRole', role: ROLES.PAR });

module.exports = defineFact({
  name: 'parApproach',
  placeKinds: ['runwayEnd'],
  states: STATES,
  initial: () => ({ state: 'DEFAULTS', values: { ...NONE } }),
  transitions: { set, reset },
  writers: { set: WRITER, reset: WRITER },
  cites: { set: CITE, reset: CITE },
  persist: { version: 1, check },
});
