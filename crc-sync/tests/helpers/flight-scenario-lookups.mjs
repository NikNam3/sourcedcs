// The Lookups of a scenario file (STATE-MODEL-PLAN-S1 Task 16; questions.md Q30): `facility` names a fixture, and the
// scenario's `fixture` object holds data overrides of it (JSON cannot hold functions). Facilities:
//   incirlik-example   tests/helpers/flight-lookups.mjs fixtureLookups (DES §6.4)
// The release switch is the world's, not the fixture's: the scenario's `runwayEnds` (scenario/run.js; R2 M6).
// Overrides (an unknown key throws):
//   filedDeparture  { [flightId]: fieldId } (the filed plan's departure aerodrome, the late-bound plan reader)
//   towered         { [fieldId]: boolean }                 planTarget     { [flightId]: positionId }
//   staffed         { [positionId]: boolean }              inAirspace     { [flightId]: [positionId] }
//   roles           { [positionId]: '<ROLES key>' }        added to the facility's Positions (ROLES.<key>)
//   extraRoutes     [Route]                                added to the facility's transfers (H213 outside agencies)
//   fixes           [name]                                 more fixes isFix knows
//   daylight        'DAY' | 'NIGHT' | { night: ['HH:MM', 'HH:MM'] }   the night window wraps midnight
import { createRequire } from 'node:module';
import { fixtureLookups, INCIRLIK_ROLES } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { ROLES } = require('../../src/efsp/authority/roles.js');
const { DAY } = require('../../src/flight/scenario/clock.js');

const KEYS = ['filedDeparture', 'towered', 'planTarget', 'staffed', 'inAirspace', 'roles', 'extraRoutes', 'fixes', 'daylight'];

/** A member that answers the map's value for its key, else the base member's answer. */
const mapped = (map, base) => (key, ...rest) => (Object.hasOwn(map, key) ? map[key] : base(key, ...rest));

const minutesOf = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) throw new Error(`fixture daylight: ${hhmm} is not HH:MM`);
  return Number(m[1]) * 60 + Number(m[2]);
};

function daylightOf(spec) {
  if (spec === 'DAY' || spec === 'NIGHT') return () => spec;
  if (!spec || !Array.isArray(spec.night) || spec.night.length !== 2) throw new Error('fixture daylight: DAY, NIGHT or { night: [from, to] }');
  const [from, to] = spec.night.map(minutesOf);
  return (field, now) => {
    const min = Math.floor((((now % DAY) + DAY) % DAY) / 60_000);
    const night = from <= to ? min >= from && min < to : min >= from || min < to;
    return night ? 'NIGHT' : 'DAY';
  };
}

function incirlik(fixture) {
  const bad = Object.keys(fixture).filter(k => !KEYS.includes(k));
  if (bad.length) throw new Error(`fixture: unknown key ${bad.join(', ')}`);
  const roles = { ...INCIRLIK_ROLES };
  for (const [p, key] of Object.entries(fixture.roles ?? {})) {
    if (!Object.hasOwn(ROLES, key)) throw new Error(`fixture roles: no role ${key}`);
    roles[p] = ROLES[key];
  }
  const base = fixtureLookups({ roles, fixes: fixture.fixes ?? [] });
  const over = {};
  for (const key of ['towered', 'planTarget', 'staffed']) {
    if (fixture[key] !== undefined) over[key] = mapped(fixture[key], base[key]);
  }
  if (fixture.filedDeparture) {
    over.filedPlan = (id) => (Object.hasOwn(fixture.filedDeparture, id) ? { departure: fixture.filedDeparture[id], destination: null } : null);
  }
  if (fixture.inAirspace) over.inAirspace = (flightId, positionId) => (fixture.inAirspace[flightId] ?? []).includes(positionId);
  if (fixture.extraRoutes) {
    over.routes = (from) => [...base.routes(from), ...fixture.extraRoutes.filter(r => r.from === from).map(r => structuredClone(r))];
  }
  if (fixture.daylight !== undefined) over.daylight = daylightOf(fixture.daylight);
  return { ...base, ...over };
}

const FACILITIES = { 'incirlik-example': incirlik };

/** The Lookups for a scenario: its facility's fixture with its `fixture` overrides. */
export function scenarioLookups(scenario) {
  const make = FACILITIES[scenario.facility];
  if (!make) throw new Error(`scenario ${scenario.name}: unknown facility ${scenario.facility}`);
  return make(scenario.fixture ?? {});
}
