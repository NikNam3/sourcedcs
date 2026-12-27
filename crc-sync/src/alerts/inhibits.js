'use strict';

// Pairs the alerts never compare (STATE-MODEL-PLAN-S4-ALERTS Task 4; H207). The effect of a standing ERAM Group
// Suppression / STARS inhibit (JO 7110.65BB 5-13-1 c.1(b), 5-14-6 c.2), from the relations the controllers record,
// never from the radar picture (H207: no formation detection):
//   - a formation is one aircraft to ATC (2-1-13): the tracks of a JOINED formation's members (each member identity the
//     relation stores, flight/relations/formation.js, with the track it was bound to when it joined) belong to the
//     lead's flight. They are tracked as part of it (5-5-8, the periphery) and alert against everyone outside it from
//     their own positions. Split, a member's track is no flight's until it is bound again.
//   - the flights of a RECORDED MARSA (2-1-11, 9-2-13) are never compared with each other; terminated, they are.
//   - a flight that proceeds with due regard (1-2-1) keeps its own distance from everybody.
// One flight's own tracks are one aircraft too (`inhibitedPair(a, a)`).
// Per-target inhibits (ASDE-X's tower command, STARS's LA inhibit) are their kinds' own (runway-safety.js,
// low-altitude.js).

/**
 * @param {{ world: () => { flights: object, relations: object } }} store the flight store (or anything answering world())
 * @returns {{ formationMemberTracks: () => Map<string, string>, inhibitedPair: (a:string, b:string) => boolean }}
 */
function createInhibits(store) {
  const relations = () => Object.values(store.world().relations || {});

  /** trackId -> the lead's flightId, for every member track of a JOINED formation whose lead is ACTIVE. */
  function formationMemberTracks() {
    const { flights } = store.world();
    const out = new Map();
    for (const r of relations()) {
      if (r.kind !== 'formation' || r.state !== 'JOINED') continue;
      const lead = r.parties.find(p => p.role === 'lead')?.flightId;
      if (!lead || flights?.[lead]?.life?.state !== 'ACTIVE') continue;
      for (const m of r.values?.members || []) {
        const t = m.bindings?.track;
        if (t !== undefined && t !== null) out.set(String(t), lead);
      }
    }
    return out;
  }

  const isDueRegard = (id) => store.world().flights?.[id]?.facts?.dueRegard?.state === 'DUE_REGARD';

  /** Whether two flights are never compared: one flight, both in one RECORDED MARSA, or one of them with due regard. */
  function inhibitedPair(a, b) {
    if (a === b || isDueRegard(a) || isDueRegard(b)) return true;
    return relations().some(r => r.kind === 'marsa' && r.state === 'RECORDED'
      && r.parties.some(p => p.flightId === a) && r.parties.some(p => p.flightId === b));
  }

  return { formationMemberTracks, inhibitedPair };
}

module.exports = { createInhibits };
