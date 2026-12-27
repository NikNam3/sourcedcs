'use strict';

// ownFormations, a place fact of a ship: the formations BRIDGE has kept under a name (state page F5). They live on into the next
// mission, as the ATIS letter does, which is why they are no part of shipOrder.
// values { saved }: { name: { escort: [bearing, NM] } }. A name of the facility file is taken (ship/formations.js).
// Kinds: BRIDGE `save { name, stations? }` (none given: as ordered now; the same name again replaces it), `drop { name }`.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { NAME, stationProblem, orderedStations } = require('../../ship/formations.js');
const { keysProblem } = require('../values-check.js');

const MOST = 20;
const badArgs = (detail) => refuse('BAD_ARGS', { detail });
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const known = (saved) => ({ state: 'KNOWN', values: { saved } });

function save(fact, args, ctx) {
  const bad = checkArgs(args, { required: ['name'], optional: ['stations'] });
  if (bad) return bad;
  const steering = ctx.lookups.steeringOf(ctx.subjectId);
  if (!steering) return refuse('SHIP_NOT_STEERED', { detail: ctx.subjectId });
  const { name } = args;
  const { saved } = fact.values;
  if (typeof name !== 'string' || !NAME.test(name)) return badArgs('a name is up to 12 letters, digits, _ and -');
  if (Object.hasOwn(steering.formations, name)) return badArgs(`${name} is a formation of the file`);
  if (!Object.hasOwn(saved, name) && Object.keys(saved).length >= MOST) return badArgs(`${MOST} are kept at most`);
  const stations = args.stations ?? orderedStations(ctx.world, ctx.subjectId, steering).stations;
  if (!isPlain(stations) || Object.keys(stations).sort().join() !== Object.keys(steering.escorts).sort().join()) return badArgs('a station for every escort, and nobody else');
  const problem = stationProblem(stations);
  return problem ? refuse('STATION_TOO_NEAR', { detail: problem }) : known({ ...saved, [name]: structuredClone(stations) });
}

function drop(fact, args) {
  const bad = checkArgs(args, { required: ['name'] });
  if (bad) return bad;
  if (!Object.hasOwn(fact.values.saved, args.name)) return badArgs(`no saved formation ${args.name}`);
  const { [args.name]: _gone, ...saved } = fact.values.saved;
  return known(saved);
}

const BRIDGE = Object.freeze({ by: 'shipRole', role: ROLES.CV_BRIDGE });

module.exports = defineFact({
  name: 'ownFormations',
  placeKinds: ['ship'],
  acrossReset: true,
  states: ['KNOWN'],
  initial: () => known({}),
  transitions: { save, drop },
  writers: { save: BRIDGE, drop: BRIDGE },
  cites: { save: 'local', drop: 'local' },
  persist: {
    version: 1,
    check({ values }) {
      const odd = keysProblem(values, ['saved']);
      if (odd) return `ownFormations ${odd}`;
      if (!isPlain(values.saved)) return 'ownFormations saved';
      const bad = Object.entries(values.saved).find(([name, stations]) => !NAME.test(name) || !isPlain(stations) || stationProblem(stations));
      return bad ? `ownFormations ${bad[0]}` : null;
    },
  },
});
