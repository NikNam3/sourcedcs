'use strict';

// shipNumbers, a place fact of a ship: what every jet is told of her (state page machine N; CV NATOPS 6.4.1, 5.13). Magnetic, 1 to 360.
//   FOLLOWS   the marshal radial is opposite the final bearing and moves with it (ship/numbers.js) · BY_HAND  MARSHAL has set it
// values { marshalDeg, departureDeg, divertFields }: the radial set by hand, else null; the departure reference radial; where a jet goes that
// cannot land. The final bearing is measured and the altimeter is the weather's: neither is kept here.
// Kinds: MARSHAL `marshal { deg }`, `follow`, `divert { field, on }`; DEPARTURE `departure { deg }`, null for none.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { keysProblem, firstProblem } = require('../values-check.js');

const isRadial = (x) => Number.isInteger(x) && x >= 1 && x <= 360;
const isText = (x) => typeof x === 'string' && x.length > 0;
const badArgs = (detail) => refuse('BAD_ARGS', { detail });
const wrong = (detail) => refuse('BAD_TRANSITION', { detail });
const NO_RADIAL = 'a radial is 001 to 360';

const marshal = (fact, args) => checkArgs(args, { required: ['deg'] })
  ?? (isRadial(args.deg) ? { state: 'BY_HAND', values: { ...fact.values, marshalDeg: args.deg } } : badArgs(NO_RADIAL));
const follow = (fact, args) => checkArgs(args)
  ?? (fact.state === 'FOLLOWS' ? wrong('it follows the ship') : { state: 'FOLLOWS', values: { ...fact.values, marshalDeg: null } });
const departure = (fact, args) => checkArgs(args, { required: ['deg'] })
  ?? (args.deg === null || isRadial(args.deg) ? { state: fact.state, values: { ...fact.values, departureDeg: args.deg } } : badArgs(NO_RADIAL));

function divert(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['field', 'on'] });
  if (bad) return bad;
  const { field, on } = args;
  if (typeof on !== 'boolean') return badArgs('on is true or false');
  if (on && !ctx.lookups.isAirport(field)) return badArgs(`no airport ${field}`);
  const { divertFields } = fact.values;
  if (divertFields.includes(field) === on) return wrong(on ? `${field} is a divert field` : `${field} is no divert field`);
  return { state: fact.state, values: { ...fact.values, divertFields: on ? [...divertFields, field] : divertFields.filter(f => f !== field) } };
}

const MARSHAL = Object.freeze({ by: 'shipRole', role: ROLES.CV_MARSHAL });

module.exports = defineFact({
  name: 'shipNumbers',
  placeKinds: ['ship'],
  states: ['FOLLOWS', 'BY_HAND'],
  initial: () => ({ state: 'FOLLOWS', values: { marshalDeg: null, departureDeg: null, divertFields: [] } }),
  transitions: { marshal, follow, departure, divert },
  writers: { marshal: MARSHAL, follow: MARSHAL, departure: { by: 'shipRole', role: ROLES.CV_DEP }, divert: MARSHAL },
  cites: { marshal: 'CV NATOPS 6.4.1', follow: 'local', departure: 'CV NATOPS 5.13', divert: 'local' },
  persist: {
    version: 1,
    check({ state, values: v }) {
      return firstProblem(keysProblem(v, ['marshalDeg', 'departureDeg', 'divertFields']),
        (state === 'BY_HAND' ? isRadial(v.marshalDeg) : v.marshalDeg === null) ? null : `shipNumbers ${state} with marshalDeg ${v.marshalDeg}`,
        v.departureDeg === null || isRadial(v.departureDeg) ? null : 'departureDeg',
        Array.isArray(v.divertFields) && v.divertFields.every(isText) && new Set(v.divertFields).size === v.divertFields.length ? null : 'divertFields');
    },
  },
});
