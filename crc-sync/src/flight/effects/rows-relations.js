'use strict';

// Effect rows of the relations (docs/wip/DES-STATE-MODEL.md §5.5, §5.10, §11; STATE-MODEL-PLAN-S1 Task 13; H207, H208;
// questions.md Q24; carry.md M2, M3). A relation change is `{ subjectId, relation: kind, kind, args, from: Relation |
// null (created), to: Relation, input }`.
//   18  an IFR participant authorised in an area is cleared IN AREA (M3: the step into AUTHORISED, the direct record too);
//       a TRANSIT keeps its route through the area (9-3-4: it complies with the using agency's instructions; DES §5.10
//       "needed now for IFR participants"; final review 2 #11)
//   19  a join ends the members' own records, reason JOINED, linked to the lead (DES §11), and closes a member's ACTIVE
//       or AWAITING_CANCEL plan first, in the same item (2-1-13 a: the formation is one flight on the lead's plan; local,
//       DES §5.1, as engine/end.js closes it; a FILED plan stays the pilot's to delete)
//   20  a split makes the leaving members' records again (`create`; split-record.js builds them, Q24)
//   22  an area going cold ends its open participations (M2)
//   32  a follow instruction ends when the follower or its traffic lands (3-8-1: the sequence is complete; local, follow.js;
//       STATE-MODEL-PLAN-S2 Task 1, questions.md Q8)

const { stateOf, factOf, factChange, relationChange, input, relationInput, partyWith, firstFlight, relationsWhere, flightOf,
  row } = require('./kit.js');

/** A member's plan ATC holds, which the join closes (row 19). */
const OPEN_PLAN = Object.freeze(['ACTIVE', 'AWAITING_CANCEL']);
const CLOSE_CITE = '2-1-13 a (the formation is one flight on the lead\'s plan); local (DES §5.1: the member\'s record ends)';

module.exports = [
  row('18', '9-3-1; DES §5.10; M3', (c, world) => {
    if (!relationChange(c, 'airspaceParticipation') || c.to.state !== 'AUTHORISED' || c.from?.state === 'AUTHORISED') return [];
    if (c.to.values.as !== 'PARTICIPANT') return [];
    const id = firstFlight(c.to);
    const area = partyWith(c.to, 'area')?.placeId;
    if (!id || !area || stateOf(world, id, 'rules') !== 'IFR') return [];
    const lateral = factOf(world, id, 'lateral');
    if (!lateral || (lateral.state === 'IN_AREA' && lateral.values.area === area)) return [];
    return [input(id, 'lateral', 'inArea', { area })];
  }),

  row('19', 'DES §11; 2-1-13', (c, world) => {
    if (!relationChange(c, 'formation', ['join']) || c.to.state !== 'JOINED') return [];
    const lead = partyWith(c.to, 'lead')?.flightId;
    return c.to.values.members.map(m => m.flightId)
      .filter(id => flightOf(world, id)?.life?.state === 'ACTIVE')
      .flatMap(id => [...(OPEN_PLAN.includes(stateOf(world, id, 'plan')) ? [{ cite: CLOSE_CITE, ...input(id, 'plan', 'close') }] : []),
        { life: { subjectId: id, state: 'ENDED', reason: 'JOINED', lead } }]);
  }),

  row('20', 'DES §11; Q24', (c) => {
    if (!relationChange(c, 'formation', ['split']) || !c.from) return [];
    const lead = partyWith(c.from, 'lead')?.flightId;
    const members = c.args.members.map(id => c.from.values.members.find(m => m.flightId === id)).filter(Boolean);
    return lead && members.length > 0 ? [{ create: { from: lead, members } }] : [];
  }),

  row('22', '14 CFR 73.15; H208; M2', (c, world) => {
    if (!factChange(c, 'suaStatus', ['deactivate'])) return [];
    return relationsWhere(world, 'airspaceParticipation', ['REQUESTED', 'AUTHORISED'], r => partyWith(r, 'area')?.placeId === c.subjectId)
      .map(r => relationInput(firstFlight(r), 'airspaceParticipation', r.id, 'end', { reason: 'COLD' }));
  }),

  row('32', '3-8-1; local (follow.js: it ends when the flight lands)', (c, world) => {
    if (!factChange(c, 'surface', ['landed'])) return [];
    return relationsWhere(world, 'follow', ['ISSUED'], r => r.parties.some(p => p.flightId === c.subjectId))
      .map(r => relationInput(firstFlight(r), 'follow', r.id, 'end', {}));
  }),
];
