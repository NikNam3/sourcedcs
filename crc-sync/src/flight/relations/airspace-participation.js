'use strict';

// airspaceParticipation (14 CFR 73.15, 73.17; 7110.65 9-3-1, 9-3-4; DES §5.5, §6.4b; H208): the strip's flight and a
// special use airspace (a place party, role `area`), recording who permitted flight within it (PARTICIPANT) or through
// it (TRANSIT). Not a separation regime (H208).
//   REQUESTED   `request { area, as }` by the control holder: asks the area's using agency (requestFor); an area that
//               names none asks nobody, and the holder records the permission instead
//   AUTHORISED  `request { area, as, by }` (the permission already happened: 9-3-1 a "the pilot informs you", b "the
//               using agency informs you") or `authorise { as, by }`
//   ENDED       `end { reason }`: LEFT, RECALLED (after authorisation), COLD (any time), NOT_AUTHORISED (the request
//               closed without a grant), FLIGHT_ENDED (the flight's record ended, questions.md Q10); local, H208
// Who may authorise (questions.md Q25): the using agency, with any `by`; the control holder relaying PILOT_REPORTED or
// USING_AGENCY (by phone); JOINT_USE only by the controlling agency, and only with the area released to it (suaStatus
// `releasedTo`; ruling M5 over Q25's "or": 7400.2 23-1-5 a "controlled by the using agency except when the area has
// been returned to the controlling agency", 14 CFR 73.15 (b), 73.17, 9-3-1 c). The `jointUse` flag alone is not
// enough: it says the area may be returned, not that it was. Otherwise NOT_WRITER naming who may. With no hat (a grant already checked by the request, or the world) nothing is asked here.

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { flight, place, partyWith } = require('./parties.js');

const AS = Object.freeze(['PARTICIPANT', 'TRANSIT']);
const BY = Object.freeze(['PILOT_REPORTED', 'USING_AGENCY', 'JOINT_USE']);
const ENDS = Object.freeze({ LEFT: ['AUTHORISED'], RECALLED: ['AUTHORISED'], COLD: ['REQUESTED', 'AUTHORISED'],
  NOT_AUTHORISED: ['REQUESTED'], FLIGHT_ENDED: ['REQUESTED', 'AUTHORISED'] });

function areaOf(world, placeId) {
  const p = typeof placeId === 'string' ? world.places[placeId] : undefined;
  return p && p.placeKind === 'airspace' ? p : null;
}

/** null when `hat` may record permission `by` for `area`, else the refusal. */
function authority(area, hat, by) {
  if (!BY.includes(by)) return refuse('BAD_ARGS', { detail: `unknown permission ${by}` });
  const { usingAgency, controllingAgency } = area.values;
  if (!hat || hat === usingAgency) return null;
  if (by !== 'JOINT_USE') return null;
  if (hat !== controllingAgency) return refuse('NOT_WRITER', controllingAgency ? { by: controllingAgency } : {});
  const sua = area.facts.suaStatus;
  const released = sua !== undefined && sua.values.releasedTo === controllingAgency;
  if (released) return null;
  return refuse('NOT_WRITER', usingAgency ? { by: usingAgency } : { detail: 'not released to the controlling agency' });
}

function request(args, ctx) {
  const bad = checkArgs(args, { required: ['area', 'as'], optional: ['by'] });
  if (bad) return bad;
  const area = areaOf(ctx.world, args.area);
  if (!area) return refuse('UNKNOWN_SUBJECT', { detail: String(args.area) });
  if (!AS.includes(args.as)) return refuse('BAD_ARGS', { detail: `unknown participation ${args.as}` });
  const parties = [flight('flight', ctx.subjectId), place('area', area.id)];
  if (args.by === undefined) return { state: 'REQUESTED', values: { as: args.as, by: null }, parties };
  const no = authority(area, ctx.hat, args.by);
  if (no) return no;
  return { state: 'AUTHORISED', values: { as: args.as, by: args.by }, parties };
}

function authorise(relation, args, ctx) {
  const bad = checkArgs(args, { required: ['as', 'by'] });
  if (bad) return bad;
  if (relation.state === 'ENDED') return refuse('BAD_TRANSITION', { detail: 'authorise from ENDED' });
  if (!AS.includes(args.as)) return refuse('BAD_ARGS', { detail: `unknown participation ${args.as}` });
  const area = areaOf(ctx.world, partyWith(relation, 'area').placeId);
  if (!area) return refuse('UNKNOWN_SUBJECT', { detail: partyWith(relation, 'area').placeId });
  const no = authority(area, ctx.hat, args.by);
  if (no) return no;
  return { state: 'AUTHORISED', values: { ...relation.values, as: args.as, by: args.by } };
}

function end(relation, args) {
  const bad = checkArgs(args, { required: ['reason'] });
  if (bad) return bad;
  if (!Object.hasOwn(ENDS, args.reason)) return refuse('BAD_ARGS', { detail: `unknown reason ${args.reason}` });
  if (!ENDS[args.reason].includes(relation.state)) return refuse('BAD_TRANSITION', { detail: `${args.reason} from ${relation.state}` });
  return { state: 'ENDED', values: { ...relation.values, reason: args.reason } };
}

function requestFor(relation, ctx) {
  if (relation.state !== 'REQUESTED') return null;
  const area = areaOf(ctx.world, partyWith(relation, 'area').placeId);
  const to = area && area.values.usingAgency;
  if (typeof to !== 'string' || !to) return null;
  return { to, transition: { kind: 'authorise', args: { as: relation.values.as, by: 'USING_AGENCY' } } };
}

function check(next) {
  const { as, by, reason } = next.values;
  if (!AS.includes(as)) return `unknown participation ${as}`;
  if (by !== null && !BY.includes(by)) return `unknown permission ${by}`;
  if (next.state === 'AUTHORISED' && by === null) return 'an authorisation says who permitted it';
  if ((reason !== undefined) !== (next.state === 'ENDED')) return 'only an ENDED participation has a reason';
  if (!next.parties.some(p => p.role === 'area' && p.placeId)) return 'participation names its area';
  return null;
}

const ctl = { by: 'controlHolder' };

module.exports = defineRelation({
  kind: 'airspaceParticipation',
  states: ['REQUESTED', 'AUTHORISED', 'ENDED'],
  creates: 'request',
  initial: request,
  transitions: { authorise, end },
  writers: { request: ctl, authorise: [{ by: 'usingAgency' }, ctl], end: [ctl, { by: 'world' }] },
  cites: {
    request: '14 CFR 73.15; 9-3-1; 9-3-4; H208',
    authorise: '14 CFR 73.15 (b), (c)(2); 73.17; 9-3-1 a-c; 9-3-4; H208',
    end: '9-3-1; H208; local (ends)',
  },
  persist: { version: 1, check },
  requestFor,
  onFlightEnded: (relation) => (ENDS.FLIGHT_ENDED.includes(relation.state) ? { kind: 'end', args: { reason: 'FLIGHT_ENDED' } } : null),
});
