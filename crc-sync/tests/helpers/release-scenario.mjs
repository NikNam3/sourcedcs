// Release scenarios (docs/adr/0174): send a release Mutation, walk a departure to the runway.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mustAct, advance } from './efsp-scenario.mjs';

/** One efsp-release-mutation; returns `{ ack, broadcasts }`. */
export function releaseAct(efsp, crewMember, positionId, op, baseRev) {
  return efsp.handleMessage(crewMember.session, {
    version: 1, type: 'efsp-release-mutation', clientMutationId: crypto.randomUUID(), actingPositionId: positionId, baseRev, op,
  });
}

export function mustReleaseAct(efsp, crewMember, positionId, op, baseRev) {
  const r = releaseAct(efsp, crewMember, positionId, op, baseRev);
  assert.equal(r.ack.ok, true, `${op.kind} as ${positionId}: ${JSON.stringify(r.ack)}`);
  return r;
}

/** A DEPARTURE created by OPS, cleared, and walked by NLA to `until` (RUNWAY_QUEUE or LUAW) at INCIRLIK. */
export async function departureTo(efsp, c, callsign, until = 'LUAW', flightData = {}) {
  let strip = mustAct(efsp, c.OPS, 'OPS', null, {
    kind: 'CreateStrip', bayId: 'ops-proposed', rackId: 'main', stripType: 'DEPARTURE',
    flightData: { callsign, aircraftType: 'F16', wakeCategory: 'M', departureAirport: 'LTAG', destinationAirport: 'LTAG', route: 'DCT', requestedAltitude: '250', ...flightData },
  });
  strip = await advance(efsp, c.OPS, 'OPS', strip);
  strip = mustAct(efsp, c.CD, 'CD', strip, { kind: 'SetState', toState: 'CLEARED' });
  for (const pos of ['CD', 'GC', 'GC']) strip = await advance(efsp, c[pos], pos, strip);
  if (until === 'LUAW') strip = await advance(efsp, c.LC, 'LC', strip);
  assert.equal(strip.state, until);
  return strip;
}

/** Every Incirlik runway end ON_REQ, set by `ap` (a release Position). */
export function allOnRequest(efsp, ap, positionId = 'AP') {
  for (const end of ['05', '23']) mustReleaseAct(efsp, ap, positionId, { kind: 'SetReleaseMode', airportIcao: 'LTAG', runwayEnd: end, mode: 'ON_REQ' });
}

/** The frame of `type` among a round trip's broadcasts. */
export const frameOf = (broadcasts, type) => broadcasts.find(f => f.type === type);
