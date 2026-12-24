'use strict';

// The controller's relation to a contact, from its flight (STATE-MODEL-PLAN-S3 Task 11; crc-sync docs/adr/0088). Pure:
// the record, its requests and relations are the server's (panels/flight/flight-store.js), and nothing here decides who
// may do what. atc-scope.js turns a relation into a STARS block.

/**
 * The OWNER is who holds control, and from the accept of a handoff on its receiver, also while control is still to move
 * (at a fix, a time): STARS gives the track its new position symbol at the accept. An agency outside has no scope here,
 * so a flight agreed to one stays the holder's until control moves.
 */
function ownerOf({ holder, receiving }) { return receiving?.position ?? holder ?? null; }

const positionOf = (relation, role) => relation.parties.find(p => p.role === role)?.positionId;

/** One per point-out: what is waiting first, then what was approved, then the last refusal. */
function pointOuts(requests, relations) {
  const asked = requests.filter(r => r.relation?.kind === 'pointOut');
  const of = (r, state) => ({ id: r.relation.id, state, from: r.from, to: r.to, request: r });
  return [
    ...asked.filter(r => r.state !== 'REFUSED').map(r => of(r, 'PROPOSED')),
    ...relations.filter(r => r.kind === 'pointOut' && r.state === 'APPROVED')
      .map(r => ({ id: r.id, state: r.state, from: positionOf(r, 'transferring'), to: positionOf(r, 'receiver'), request: null })),
    ...asked.filter(r => r.state === 'REFUSED').map(r => of(r, 'REFUSED')),
  ];
}

/**
 * @param {object|null} record the flight this session sees for the contact, or null
 * @param {{ requests?: object[], relations?: object[] }} around its open requests (a refused point-out may be among
 *   them) and its relations
 * @param {Set<string>} acting the Positions this controller acts as
 * @param {(positionId: string) => string|null} letterOf what the scope draws for a Position (panels/efsp/scope-symbol.js),
 *   never one made up
 * @param {(positionId: string) => 'OWN'|'TAKEN'|'ASIDE'} [placeAt] what the map is to the flights of a Position this controller works
 *   (maps/top-down.js): an offer to one worked on another map is not shown on this one
 * @returns {{ associated: boolean, flightId: string|null, owner: string|null, ownerLetter: string|null, mine: boolean, place: 'OWN'|'TAKEN'|'ASIDE'|null,
 *   handoffIn: object|null, handoffOut: { recipientLetter: string }|null,
 *   poIn: { id, state: 'PROPOSED'|'APPROVED', request }|null,
 *   poOut: { id, state: 'PROPOSED'|'APPROVED'|'REFUSED', recipientLetter: string }|null }} `handoffIn` is the request
 */
export function atcRelation(record, { requests = [], relations = [] } = {}, acting, letterOf, placeAt = () => 'OWN') {
  const rel = { associated: record !== null, flightId: record?.id ?? null, owner: null, ownerLetter: null, mine: false, place: null,
    handoffIn: null, handoffOut: null, poIn: null, poOut: null };
  if (!record) return rel;
  rel.owner = ownerOf(record.facts.control.values);
  rel.mine = acting.has(rel.owner);
  if (rel.mine) rel.place = placeAt(rel.owner);
  rel.ownerLetter = rel.owner && letterOf(rel.owner);

  const offers = requests.filter(r => r.fact === 'control');
  const isHere = (p) => acting.has(p) && placeAt(p) !== 'ASIDE';
  rel.handoffIn = offers.find(r => isHere(r.to)) ?? null;
  const out = offers.find(r => acting.has(r.from) && !acting.has(r.to));
  if (out) rel.handoffOut = { recipientLetter: letterOf(out.to) ?? '' };

  const points = pointOuts(requests, relations);
  const asked = points.find(p => isHere(p.to) && p.state !== 'REFUSED');
  if (asked) rel.poIn = { id: asked.id, state: asked.state, request: asked.request };
  const sent = points.find(p => acting.has(p.from) && !acting.has(p.to));
  if (sent) rel.poOut = { id: sent.id, state: sent.state, recipientLetter: letterOf(sent.to) ?? '' };
  return rel;
}
