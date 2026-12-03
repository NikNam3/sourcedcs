'use strict';
import { isTransitAirspace, transitDeciders } from './airspace-capabilities.js';
import { isVfrStrip } from './vfr.js';

// Transit through active SUA (crc-sync docs/adr/0128, H151): what a Strip and an airspace card offer and show. Pure: the
// caller passes the airspaces, the flight data and the Positions this controller holds. The server decides every op; this
// only keeps a controller from being offered what will be refused, and words the grey marks (H151 MT-Q7 b: grey only).

const OPEN = new Set(['REQUESTED', 'APPROVED']);

/** The one Position of `candidates` this controller holds (`held`), or null for none or several (DES-ROLES §8b: no first pick). */
function _onlyHeld(held, candidates) {
  const mine = [...new Set((held || []).filter(p => (candidates || []).includes(p)))];
  return mine.length === 1 ? mine[0] : null;
}

/** The transit of this flight on this airspace record, or null. */
export function transitOn(airspace, flightDataId) {
  return ((airspace && airspace.transits) || []).find(t => t.flightDataId === flightDataId) || null;
}

/** Every transit of this flight: [{airspace, transit}], in the airspaces' order. */
export function transitsOfFlight(flightDataId, airspaces) {
  const out = [];
  for (const airspace of airspaces || []) {
    const transit = transitOn(airspace, flightDataId);
    if (transit) out.push({ airspace, transit });
  }
  return out;
}

const _name = (airspace) => (airspace && airspace.definition && airspace.definition.name) || (airspace && airspace.airspaceId) || '?';

/**
 * The grey mark on the transit's Strip: `TRANSIT <name>` once approved, with `REQ` while asked, `DECLINED` until the
 * Position holding the flight acknowledges the decline (crc-sync ADR 0136). `title` says who asked and who decided.
 * None (null) once COMPLETED (crc-sync ADR 0144): the flight has passed.
 * @returns {{text:string, title:string, state:string}|null}
 */
export function transitMark(airspace, transit) {
  if (transit.state === 'COMPLETED') return null; // crc-sync ADR 0144: the holder's side is done; only the decider's card says so
  const name = _name(airspace);
  const text = transit.state === 'APPROVED' ? `TRANSIT ${name}` : transit.state === 'REQUESTED' ? `TRANSIT ${name} REQ` : `TRANSIT ${name} DECLINED`;
  const bits = [];
  if (transit.requestedPositionId) bits.push(`requested by ${transit.requestedPositionId}`);
  if (transit.state === 'APPROVED') bits.push(`approved by ${transit.decidedPositionId}${transit.selfCoordinated ? ' (self-coordinated)' : ''}`);
  if (transit.state === 'DECLINED') bits.push(`declined by ${transit.decidedPositionId}${transit.reason ? `: ${transit.reason}` : ''}`);
  if (transit.state === 'REQUESTED') bits.push(`waiting for ${transitDeciders(airspace.definition || {}).join(' or ') || 'the decider'}`);
  return { text, title: `Transit of ${name}: ${bits.join(', ')}`, state: transit.state };
}

/**
 * The grey mark on a Strip whose flight is filed through an ACTIVE MOA, warning or restricted area with no transit and no
 * approved entry for it (crc-sync docs/adr/0136, H156 MTB-Q3): `COORD <name>`. The fact is the server's; this only words it.
 * @returns {{text:string, title:string}}
 */
export function coordinateMark(airspace, airspaceId) {
  const name = airspace ? _name(airspace) : airspaceId;
  const state = (airspace && airspace.state) || 'ACTIVE';
  return { text: `COORD ${name}`, title: `Filed through ${name} (${state}): no transit or entry approval` };
}

/**
 * The airspaces this controller may ask a transit of for this Strip's flight: it holds the Strip's owner, the flight is
 * IFR (vfr.js), and the airspace is an ACTIVE transit type with no open transit of this flight. Each choice names the
 * Position the request is sent as (the owner) and, when this controller also holds a decider, that decider: the request
 * is then approved by the same controller at once (self-coordination, crc-sync `_approveTransit`).
 * @returns {{airspace:object, positionId:string, deciderPositionId:string|null}[]}
 */
export function requestTransitChoices(strip, flightData, airspaces, held) {
  if (!strip || strip.state === 'DROPPED' || !(held || []).includes(strip.ownerPositionId)) return [];
  if (!flightData || isVfrStrip(strip)) return []; // crc-sync docs/adr/0146: a VFR strip's flight asks no transit
  const out = [];
  for (const airspace of airspaces || []) {
    if (airspace.state !== 'ACTIVE' || !isTransitAirspace(airspace)) continue;
    const t = transitOn(airspace, strip.flightDataId);
    if (t && OPEN.has(t.state)) continue;
    const deciders = transitDeciders(airspace.definition || {});
    // A held decider self-approves only when it is the only one held (DES-ROLES §8b); else the request waits for a decider.
    const deciderPositionId = deciders.includes(strip.ownerPositionId) ? null : _onlyHeld(held, deciders);
    out.push({ airspace, positionId: strip.ownerPositionId, deciderPositionId });
  }
  return out;
}

/** The REQUESTED transits of this Strip's flight this controller may cancel (it holds the Strip's owner). */
export function cancelableTransits(strip, airspaces, held) {
  if (!strip || strip.state === 'DROPPED' || !(held || []).includes(strip.ownerPositionId)) return [];
  return transitsOfFlight(strip.flightDataId, airspaces)
    .filter(({ transit }) => transit.state === 'REQUESTED')
    .map(({ airspace }) => ({ airspace, positionId: strip.ownerPositionId }));
}

/**
 * The DECLINED transits of this Strip's flight this controller may acknowledge (crc-sync ADR 0136, H156 MTB-Q2 b): it holds
 * the Strip's owner, whoever asked. The decline stays on the Strip and the card until then.
 */
export function acknowledgeableTransits(strip, airspaces, held) {
  if (!strip || strip.state === 'DROPPED' || !(held || []).includes(strip.ownerPositionId)) return [];
  return transitsOfFlight(strip.flightDataId, airspaces)
    .filter(({ transit }) => transit.state === 'DECLINED')
    .map(({ airspace }) => ({ airspace, positionId: strip.ownerPositionId }));
}

/**
 * The APPROVED transits of this Strip's flight this controller may mark complete (crc-sync ADR 0144, H171 SUA-Q1 b): it
 * holds the Strip's owner. Sent as a decider this controller also holds (the transit then goes at once, nothing for the
 * decider to acknowledge), else as the owner (it stays on the decider's card as `transit complete` until acknowledged).
 */
export function completableTransits(strip, airspaces, held) {
  if (!strip || strip.state === 'DROPPED' || !(held || []).includes(strip.ownerPositionId)) return [];
  return transitsOfFlight(strip.flightDataId, airspaces)
    .filter(({ transit }) => transit.state === 'APPROVED')
    .map(({ airspace }) => {
      const deciders = transitDeciders(airspace.definition || {});
      return { airspace, positionId: _onlyHeld(held, deciders) || strip.ownerPositionId }; // several deciders held: as the owner
    });
}

/**
 * What one card row offers (crc-sync docs/adr/0124 §1 list, docs/adr/0128): the decider approves or declines; the Position
 * holding one of the flight's live Strips requests or cancels, and acknowledges a decline (ADR 0136). `deciders` is the server's list for the card
 * (`transitDeciders` on the traffic group), else the mirror's. Null fields: not offered. `vfr` (the flight is worked on a VFR
 * strip, vfr.js, crc-sync docs/adr/0146) keeps it from being offered a request or an approval (H151 MT-Q5 b); a decline stays.
 * @param {{transit:object|null, strips:{positionId:string}[]}} row
 * crc-sync ADR 0144: the decider or the holder marks an approved transit complete (`completeAs`, the decider first); a
 * completed one is the grey `transit complete` until the decider acknowledges it, and the holder may ask again (a re-entry).
 * @returns {{text:string|null, approveAs:string|null, declineAs:string|null, requestAs:string|null, cancelAs:string|null, acknowledgeAs:string|null, completeAs:string|null}}
 */
export function transitRowOffer(row, airspace, held, deciders, vfr = false) {
  const none = { text: null, approveAs: null, declineAs: null, requestAs: null, cancelAs: null, acknowledgeAs: null, completeAs: null };
  if (!airspace || !isTransitAirspace(airspace)) return none;
  const t = row.transit || null;
  const text = t ? (t.state === 'APPROVED' ? 'transit approved' : t.state === 'REQUESTED' ? `transit requested by ${t.requestedPositionId}`
    : t.state === 'COMPLETED' ? 'transit complete' : `transit declined${t.reason ? `: ${t.reason}` : ''}`) : null;
  if (airspace.state !== 'ACTIVE') return { ...none, text };
  const decide = deciders && deciders.length ? deciders : transitDeciders(airspace.definition || {});
  // The only held decider and the only held holder (DES-ROLES §8b): two of either offer that side nothing, never the first.
  const decidersHeld = (held || []).filter(p => decide.includes(p));
  const decider = decidersHeld.length === 1 ? decidersHeld[0] : null;
  const holder = _onlyHeld((row.strips || []).map(s => s.positionId), held || []);
  const deciding = decidersHeld.length > 0; // a held decider, even one of several, means this controller does not request
  const state = t ? t.state : null;
  return {
    text,
    approveAs: decider && !vfr && (!t || (state !== 'APPROVED' && state !== 'COMPLETED')) ? decider : null,
    declineAs: decider && t && OPEN.has(state) ? decider : null,
    requestAs: !deciding && holder && !vfr && (!t || state === 'DECLINED' || state === 'COMPLETED') ? holder : null,
    cancelAs: !deciding && holder && t && state === 'REQUESTED' ? holder : null,
    acknowledgeAs: state === 'DECLINED' ? holder : state === 'COMPLETED' ? decider : null,
    completeAs: state === 'APPROVED' ? (deciding ? decider : holder) : null,
  };
}
