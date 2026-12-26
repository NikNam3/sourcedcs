'use strict';

// formation (7110.65 2-1-13, 5-5-8, 9-2-21; DES §5.5, §11; H207): a formation is one aircraft to ATC (2-1-13), so it is
// one flight record, the lead's (the strip's flight); the relation is the membership and its type. Never detected from
// the radar picture; a nonstandard formation is declared and cleared to its breakup fix as the clearance limit (9-2-21
// e). Joining stores each member's identity in the values (questions.md Q24), because the engine ends the members' own
// records (reason JOINED, Task 13); a split hands that identity back to the records it makes for the leavers.
//   JOINED  `join { members, type: STANDARD|NONSTANDARD, breakupFix? }`; `split { members }` with some members stays
//           JOINED without them (new version)
//   SPLIT   `split { members }` naming every member
//   ENDED   `end`, the world: the lead's record ended (questions.md Q10). No records are made; the members' records stay
//           ENDED JOINED, since they were the one flight (2-1-13)

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { flight, otherFlights, plainStep } = require('./parties.js');

const TYPES = Object.freeze(['STANDARD', 'NONSTANDARD']);

const identity = (fl) => ({ flightId: fl.id, callsign: fl.callsign, aircraft: { ...fl.aircraft }, beacon: fl.beacon,
  bindings: { ...fl.bindings } });
const partiesOf = (leadId, members) => [flight('lead', leadId), ...members.map((m, i) => flight('member', m.flightId, i + 1))];

/** The JOINED formation `flightId` is in (as lead, or as a member when `role` is undefined), or undefined. */
function joinedIn(world, flightId, role) {
  return Object.values(world.relations).find(r => r.kind === 'formation' && r.state === 'JOINED'
    && r.parties.some(p => p.flightId === flightId && (role === undefined || p.role === role)));
}

function join(args, ctx) {
  const bad = checkArgs(args, { required: ['members', 'type'], optional: ['breakupFix'] }) || otherFlights(args.members, ctx);
  if (bad) return bad;
  const { type, breakupFix } = args;
  if (!TYPES.includes(type)) return refuse('BAD_ARGS', { detail: `unknown formation type ${type}` });
  if (type === 'NONSTANDARD' && breakupFix === undefined) return refuse('BAD_ARGS', { detail: 'a nonstandard formation needs its breakup fix' });
  if (type === 'STANDARD' && breakupFix !== undefined) return refuse('BAD_ARGS', { detail: 'a breakup fix is for a nonstandard formation' });
  if (breakupFix !== undefined && !ctx.lookups.isFix(breakupFix)) return refuse('UNKNOWN_FIX', { detail: String(breakupFix) });
  const already = joinedIn(ctx.world, ctx.subjectId, 'lead');
  if (already) return refuse('BAD_TRANSITION', { detail: `already leads formation ${already.id}` });
  // one aircraft to ATC (2-1-13): a member already flying in a formation is not joined into a second one
  for (const id of args.members) {
    const other = joinedIn(ctx.world, id);
    if (other) return refuse('BAD_TRANSITION', { detail: `${id} is in formation ${other.id}` });
  }
  const members = args.members.map(id => identity(ctx.world.flights[id]));
  return { state: 'JOINED', values: { type, breakupFix: breakupFix ?? null, members }, parties: partiesOf(ctx.subjectId, members) };
}

function split(relation, args) {
  const bad = checkArgs(args, { required: ['members'] });
  if (bad) return bad;
  if (relation.state !== 'JOINED') return refuse('BAD_TRANSITION', { detail: `split from ${relation.state}` });
  const leaving = args.members;
  if (!Array.isArray(leaving) || leaving.length === 0 || new Set(leaving).size !== leaving.length) {
    return refuse('BAD_ARGS', { detail: 'name each leaving member once' });
  }
  const now = relation.values.members;
  const unknown = leaving.find(id => !now.some(m => m.flightId === id));
  if (unknown !== undefined) return refuse('BAD_ARGS', { detail: `${unknown} is not a member` });
  if (leaving.length === now.length) return { state: 'SPLIT', values: relation.values };
  const stay = now.filter(m => !leaving.includes(m.flightId));
  const lead = relation.parties.find(p => p.role === 'lead').flightId;
  return { state: 'JOINED', values: { ...relation.values, members: stay }, parties: partiesOf(lead, stay) };
}

function check(next) {
  const { type, breakupFix, members } = next.values;
  if (Object.keys(next.values).sort().join() !== 'breakupFix,members,type') return 'formation values are { type, breakupFix, members }';
  if (!TYPES.includes(type)) return `unknown formation type ${type}`;
  if ((type === 'NONSTANDARD') !== (typeof breakupFix === 'string' && breakupFix.length > 0)) return 'a breakup fix exactly for a nonstandard formation';
  if (!Array.isArray(members) || members.length === 0) return 'a formation has members';
  if (next.parties.filter(p => p.role === 'lead').length !== 1) return 'a formation has one lead';
  return null;
}

module.exports = defineRelation({
  kind: 'formation',
  states: ['JOINED', 'SPLIT', 'ENDED'],
  creates: 'join',
  initial: join,
  transitions: { split, end: plainStep('end', ['JOINED'], 'ENDED') },
  // join: the hat instructs every flight joined, since the join ends the members' records (H205; 2-1-13: one aircraft to
  // one controller). split: any party's controller (the leavers get records again, nothing is taken from anyone).
  writers: { join: { by: 'party', every: true }, split: { by: 'party' }, end: { by: 'world' } },
  cites: { join: '2-1-13; 5-5-8; 9-2-21; H207', split: '2-1-13; 9-2-21 e; H207', end: '2-1-13; questions.md Q10 (the lead ended)' },
  // only the lead's record can end while JOINED: the members' records ended when they joined (row 19)
  onFlightEnded: (relation) => (relation.state === 'JOINED' ? { kind: 'end', args: {} } : null),
  pilot: { split: 'NOTHING', end: 'NOTHING', join: 'CANNOT' },
  persist: { version: 1, check },
});
