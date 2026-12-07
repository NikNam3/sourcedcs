'use strict';

// The typed words of the relations (STATE-MODEL-PLAN-S1 Task 10; questions.md Q23, Q24). One module for the six
// relations; parse answers a relation entry `{ relation, relationId?, kind, args }` (no relationId: the creating kind)
// or a refusal. The strip's flight (ctx.subjectId) is always the first party.
//   PO <POS>                          point-out proposed to POS (P/CG RADAR POINT OUT, 5-4-7)
//   MARSA <CALLSIGN…>                 MARSA recorded with those flights (2-1-11)
//   MT [<CALLSIGN>]                   MARSA terminated (9-2-13; local word); the callsign picks among several
//   FORM <CALLSIGN…> [NS <FIX>]       formation joined, NS = nonstandard with its breakup fix (2-1-13, 9-2-21)
//   SPLIT <CALLSIGN…>                 those members leave the formation this flight leads (2-1-13)
//   VS <CALLSIGN> T|P                 visual separation applied by the tower or the pilot (7-2-1; local word)
//   FLW <CALLSIGN>                    follow that traffic (3-8-1; local word); `field` is the hat's one field
//                                     (questions.md Q13: two -> CHOOSE); a hat with no field sends none, and the
//                                     writer rules decide (ruling M10: a grammar never refuses on authority)
//   PART <AREA> [T] [PR|UA|JU]        airspace participation (T = transit); PR pilot reported, UA using agency (by
//                                     phone), JU joint use: the permission already given (9-3-1; local words)
// A callsign is matched over ACTIVE flights, exact and upper case (SPLIT: over the formation's members); none is
// UNKNOWN_SUBJECT naming it, several is CHOOSE with their ids. An area is an airspace place's id. Never a first match.

const { refuse, isRefusal } = require('../refusal.js');
const { compareIds } = require('../requests.js');
const { hatField } = require('./runway-token.js');

const up = (w) => String(w).toUpperCase();
const PERMISSION = Object.freeze({ PR: 'PILOT_REPORTED', UA: 'USING_AGENCY', JU: 'JOINT_USE' });

/** The ACTIVE flight called `word`: its id, or UNKNOWN_SUBJECT / CHOOSE. */
function flightCalled(word, world) {
  const cs = up(word);
  return oneOf(Object.values(world.flights).filter(f => f.life.state === 'ACTIVE' && up(f.callsign) === cs).map(f => f.id), cs);
}

/** Every word a flight id, or the first refusal. */
function flightsCalled(words, world) {
  const ids = [];
  for (const w of words) {
    const id = flightCalled(w, world);
    if (isRefusal(id)) return id;
    ids.push(id);
  }
  return ids;
}

/** The one of `ids`, or CHOOSE among several, or UNKNOWN_SUBJECT for none (DES §2: no first match; final review 2 #13). */
function oneOf(ids, word) {
  if (ids.length === 0) return refuse('UNKNOWN_SUBJECT', { detail: word });
  if (ids.length > 1) return refuse('CHOOSE', { candidates: [...ids].sort(compareIds) });
  return ids[0];
}

/** The airspace place with id `word` (case-insensitive), or UNKNOWN_SUBJECT, or CHOOSE. */
function areaCalled(word, world) {
  const name = up(word);
  return oneOf(Object.values(world.places).filter(p => p.placeKind === 'airspace' && up(p.id) === name).map(p => p.id), name);
}

/** The relations of `kind` in `states` where the strip's flight is a party, in id order. */
function mine(ctx, kind, states, role) {
  return Object.values(ctx.world.relations)
    .filter(r => r.kind === kind && states.includes(r.state)
      && r.parties.some(p => p.flightId === ctx.subjectId && (role === undefined || p.role === role)))
    .sort((a, b) => compareIds(a.id, b.id));
}

const badArgs = (detail) => refuse('BAD_ARGS', { detail });
const entry = (relation, kind, args, relationId) => (relationId === undefined ? { relation, kind, args } : { relation, relationId, kind, args });

function pointOut(rest, ctx) {
  if (rest.length !== 1) return badArgs('PO <POSITION>');
  if (!ctx.lookups.isPosition(rest[0])) return refuse('UNKNOWN_POSITION', { detail: rest[0] });
  return entry('pointOut', 'propose', { to: rest[0] });
}

function marsaRecord(rest, ctx) {
  if (rest.length === 0) return badArgs('MARSA <CALLSIGN…>');
  const flights = flightsCalled(rest, ctx.world);
  return isRefusal(flights) ? flights : entry('marsa', 'record', { flights });
}

function marsaTerminate(rest, ctx) {
  if (rest.length > 1) return badArgs('MT [<CALLSIGN>]');
  let open = mine(ctx, 'marsa', ['RECORDED']);
  if (rest.length === 1) {
    const other = flightCalled(rest[0], ctx.world);
    if (isRefusal(other)) return other;
    open = open.filter(r => r.parties.some(p => p.flightId === other));
  }
  if (open.length === 0) return refuse('UNKNOWN_SUBJECT', { detail: 'no MARSA recorded' });
  if (open.length > 1) return refuse('CHOOSE', { candidates: open.map(r => r.id) });
  return entry('marsa', 'terminate', {}, open[0].id);
}

function formationJoin(rest, ctx) {
  const ns = rest.indexOf('NS');
  const names = ns < 0 ? rest : rest.slice(0, ns);
  if (names.length === 0) return badArgs('FORM <CALLSIGN…> [NS <FIX>]');
  if (ns >= 0 && rest.length !== ns + 2) return badArgs('NS <FIX>: the breakup fix, once');
  const members = flightsCalled(names, ctx.world);
  if (isRefusal(members)) return members;
  if (ns < 0) return entry('formation', 'join', { members, type: 'STANDARD' });
  const fix = rest[ns + 1];
  if (!ctx.lookups.isFix(fix)) return refuse('UNKNOWN_FIX', { detail: fix });
  return entry('formation', 'join', { members, type: 'NONSTANDARD', breakupFix: fix });
}

function formationSplit(rest, ctx) {
  const [form] = mine(ctx, 'formation', ['JOINED'], 'lead');
  if (!form) return refuse('UNKNOWN_SUBJECT', { detail: 'leads no formation' });
  if (rest.length === 0) return badArgs('SPLIT <CALLSIGN…>');
  const members = [];
  for (const w of rest) {
    const m = oneOf(form.values.members.filter(x => up(x.callsign) === w).map(x => x.flightId), w);
    if (isRefusal(m)) return m;
    members.push(m);
  }
  return entry('formation', 'split', { members }, form.id);
}

function visualSep(rest, ctx) {
  const by = { T: 'tower', P: 'pilot' }[rest[1]];
  if (rest.length !== 2 || by === undefined) return badArgs('VS <CALLSIGN> T|P');
  const traffic = flightCalled(rest[0], ctx.world);
  return isRefusal(traffic) ? traffic : entry('visualSep', 'apply', { traffic, by });
}

function follow(rest, ctx) {
  if (rest.length !== 1) return badArgs('FLW <CALLSIGN>');
  const traffic = flightCalled(rest[0], ctx.world);
  if (isRefusal(traffic)) return traffic;
  const field = hatField(ctx);
  if (isRefusal(field)) return field;
  return field === null ? entry('follow', 'issue', { traffic }) : entry('follow', 'issue', { traffic, field });
}

function participation(rest, ctx) {
  if (rest.length === 0) return badArgs('PART <AREA> [T] [PR|UA|JU]');
  const area = areaCalled(rest[0], ctx.world);
  if (isRefusal(area)) return area;
  const args = { area, as: 'PARTICIPANT' };
  let transit = false;
  for (const w of rest.slice(1)) {
    if (w === 'T' && !transit) { transit = true; args.as = 'TRANSIT'; continue; }
    if (Object.hasOwn(PERMISSION, w) && args.by === undefined) { args.by = PERMISSION[w]; continue; }
    return badArgs(`unexpected ${w}: PART <AREA> [T] [PR|UA|JU]`);
  }
  return entry('airspaceParticipation', 'request', args);
}

const BY_TOKEN = Object.freeze({ PO: pointOut, MARSA: marsaRecord, MT: marsaTerminate, FORM: formationJoin,
  SPLIT: formationSplit, VS: visualSep, FLW: follow, PART: participation });

/**
 * @param {string[]} words words[0] matched one of `tokens`
 * @param {object} ctx Ctx with subjectId (the strip's flight), world and lookups
 * @returns {{ relation, relationId?, kind, args } | object} the entry, or a refusal
 */
function parse(words, ctx) {
  const [head, ...rest] = words.map(up);
  const fn = BY_TOKEN[head];
  if (!fn) return refuse('UNKNOWN_TOKEN', { detail: head });
  return fn(rest, ctx);
}

module.exports = {
  // no `fact`: this module parses relation entries; the relation kinds it can answer (for Task 15's router)
  relations: Object.freeze(['pointOut', 'marsa', 'formation', 'visualSep', 'follow', 'airspaceParticipation']),
  tokens: Object.keys(BY_TOKEN).map(t => `^${t}$`),
  parse,
  flightCalled,
  areaCalled,
};
