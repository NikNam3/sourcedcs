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
//   FLW [@<FIELD>] <CALLSIGN>         follow that traffic (3-8-1; local word); `field` is the typed field word, else
//                                     the hat's one field (questions.md Q13: two -> CHOOSE; S2 Q5: `@LTAN` picks);
//                                     a hat with no field sends none, and the writer rules decide (ruling M10: a
//                                     grammar never refuses on authority)
//   PART <AREA> [T] [PR|UA|JU]        airspace participation (T = transit); PR pilot reported, UA using agency (by
//                                     phone), JU joint use: the permission already given (9-3-1; local words)
// The end words (STATE-MODEL-PLAN-S2 questions.md Q8; DES §5.5, §11b: short, local): each is X and the creating word,
// on the strip's own relations of that kind that are still open:
//   XVS [<CALLSIGN>]                  visual separation ended (7-2-1); the traffic's callsign picks among several
//   XFLW [@<FIELD>] [<TRAFFIC>]       follow ended (3-8-1), the strip's flight the follower; the field as FLW's; the
//                                     traffic's callsign picks among several (mid review R1 M2)
//   XPART <AREA> LEFT|RCL             participation ended: left the area, or recalled (9-3-1; H208); the reason is typed
//   MT                                stays MARSA's (above)
// A callsign is matched over ACTIVE flights, exact and upper case (SPLIT: over the formation's members); none is
// UNKNOWN_SUBJECT naming it, several is CHOOSE with their ids. An area is an airspace place's id. Never a first match.
// Several open relations an end word could mean (MT, XVS, XFLW) are CHOOSE with the other flights' callsigns, sorted:
// the word the end token takes, so the CHOOSE is answered by typing (S2 Q5; mid review R1 M2). A relation with no
// other flight (XPART: the area picked it already) keeps its id.

const { refuse, isRefusal } = require('../refusal.js');
const { compareIds } = require('../requests.js');
const { hatField, fieldWord } = require('./runway-token.js');

const up = (w) => String(w).toUpperCase();
const PERMISSION = Object.freeze({ PR: 'PILOT_REPORTED', UA: 'USING_AGENCY', JU: 'JOINT_USE' });
const PART_ENDS = Object.freeze({ LEFT: 'LEFT', RCL: 'RECALLED' });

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

/** The one of the strip's open relations `open`, the other flight `word` (when typed) a party: its id, or a refusal. */
function oneWith(open, word, ctx, none) {
  let list = open;
  if (word !== undefined) {
    const other = flightCalled(word, ctx.world);
    if (isRefusal(other)) return other;
    list = list.filter(r => r.parties.some(p => p.flightId === other));
  }
  if (list.length === 0) return refuse('UNKNOWN_SUBJECT', { detail: none });
  if (list.length > 1) return refuse('CHOOSE', { candidates: pickWords(list, ctx) });
  return list[0].id;
}

/** The words that pick one of `list` (see the head): the other flights' callsigns, else the relation ids. */
function pickWords(list, ctx) {
  const callsigns = list.flatMap(r => r.parties.filter(p => p.flightId !== undefined && p.flightId !== ctx.subjectId)
    .map(p => ctx.world.flights[p.flightId]?.callsign).filter(c => typeof c === 'string' && c.length > 0));
  return callsigns.length > 0 ? [...new Set(callsigns)].sort() : list.map(r => r.id);
}

function marsaTerminate(rest, ctx) {
  if (rest.length > 1) return badArgs('MT [<CALLSIGN>]');
  const id = oneWith(mine(ctx, 'marsa', ['RECORDED']), rest[0], ctx, 'no MARSA recorded');
  return isRefusal(id) ? id : entry('marsa', 'terminate', {}, id);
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

/** The words after the token without a typed field word, and the field: typed, else the hat's (or a refusal). */
function followField(rest, ctx) {
  const fw = fieldWord(['', ...rest], ctx);
  if (isRefusal(fw)) return fw;
  const field = fw.field ?? hatField(ctx);
  return isRefusal(field) ? field : { rest: fw.words.slice(1), field };
}

const withField = (args, field) => (field === null ? args : { ...args, field });

function follow(words, ctx) {
  const got = followField(words, ctx);
  if (isRefusal(got)) return got;
  if (got.rest.length !== 1) return badArgs('FLW [@<FIELD>] <CALLSIGN>');
  const traffic = flightCalled(got.rest[0], ctx.world);
  return isRefusal(traffic) ? traffic : entry('follow', 'issue', withField({ traffic }, got.field));
}

function visualSepEnd(rest, ctx) {
  if (rest.length > 1) return badArgs('XVS [<CALLSIGN>]');
  const id = oneWith(mine(ctx, 'visualSep', ['APPLIED']), rest[0], ctx, 'no visual separation applied');
  return isRefusal(id) ? id : entry('visualSep', 'end', {}, id);
}

function followEnd(words, ctx) {
  const got = followField(words, ctx);
  if (isRefusal(got)) return got;
  if (got.rest.length > 1) return badArgs('XFLW [@<FIELD>] [<TRAFFIC>]');
  const id = oneWith(mine(ctx, 'follow', ['ISSUED'], 'follower'), got.rest[0], ctx, 'follows nothing');
  return isRefusal(id) ? id : entry('follow', 'end', withField({}, got.field), id);
}

function participationEnd(rest, ctx) {
  if (rest.length !== 2 || !Object.hasOwn(PART_ENDS, rest[1])) return badArgs('XPART <AREA> LEFT|RCL');
  const area = areaCalled(rest[0], ctx.world);
  if (isRefusal(area)) return area;
  const open = mine(ctx, 'airspaceParticipation', ['REQUESTED', 'AUTHORISED'])
    .filter(r => r.parties.some(p => p.role === 'area' && p.placeId === area));
  const id = oneWith(open, undefined, ctx, `no participation in ${area}`);
  return isRefusal(id) ? id : entry('airspaceParticipation', 'end', { reason: PART_ENDS[rest[1]] }, id);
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
  SPLIT: formationSplit, VS: visualSep, FLW: follow, PART: participation, XVS: visualSepEnd, XFLW: followEnd,
  XPART: participationEnd });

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
