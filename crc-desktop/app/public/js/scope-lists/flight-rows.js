'use strict';

// The flights the lists of one map are about, each as the row its columns read: the strip, or for a flight without one what crc-sync says of it, its
// times (crc-sync flight-runtime/lists/list-rows.js), its contact in this client's own picture, and whose it is. Who is in which list is flight-lists.js's.

import { atcRelation } from '../atc-relation.js';
import { verticalFpm } from '../geo.js';
import { standpointOf } from '../maps/top-down.js';
import { lookOf, visibleViews } from '../maps/views.js';
import { facilityTopology } from '../panels/efsp/facility-topology.js';
import { scopeSymbolOf } from '../panels/efsp/scope-symbol.js';
import { aroundOf } from '../panels/flight/contact-facts.js';
import { flightHats, flightRecord, flightRecords, flightWays, openRequestsFor } from '../panels/flight/flight-store.js';
import { asksRelease } from '../panels/flight/strip-marks.js';
import { history, tracks } from '../picture.js';
import { EMPTY } from './flight-columns.js';

const NO_TIMES = { enters: null, exits: null, lands: null, departs: null };

/** The contact of the flight in this client's picture, or its coasting one; null when it sees none. */
function contactOf(flight) {
  const id = [flight.bindings.track, flight.coast?.contact].map(String).find(i => tracks.has(i));
  return id === undefined ? null : id;
}

/** Whose the flight is, in a word: to whom it is offered, who gets it from me, else who has it. */
function sectorOf(rel, isMine, exits, record, letterOf) {
  if (rel.handoffOut) return `→${rel.handoffOut.recipientLetter}`;
  if (!isMine) return rel.ownerLetter ?? '';
  const next = exits?.position ?? record?.ahead?.position ?? null;
  return (next && letterOf(next)) || EMPTY;
}

/** @param {object} view the map (maps/views.js) @returns {{ rows: object[], fields: string[] }} `fields`: the airfields of the map's Facility */
export function rowsOf(view) {
  const hats = flightHats(), acting = new Set(hats);
  const placeAt = standpointOf(lookOf(view), visibleViews());
  const letterOf = (position) => scopeSymbolOf(position, hats);
  const ways = new Map(flightWays().map(w => [w.id, w]));

  function rowOf(flight, record) {
    const way = ways.get(flight.id) ?? NO_TIMES;
    const { holder } = flight.facts.control.values;
    const isMine = acting.has(holder);
    const rel = atcRelation(flight, aroundOf(record), acting, letterOf, placeAt);
    const trackId = contactOf(flight);
    return { id: flight.id, flight, record, trackId, track: trackId && tracks.get(trackId), fpm: trackId && verticalFpm(history.get(trackId) ?? []),
      enters: way.enters, exits: way.exits, lands: way.lands, departs: way.departs, isMine, offered: rel.handoffIn,
      isHere: isMine ? placeAt(holder) !== 'ASIDE' : (way.enters?.positions ?? []).some(p => placeAt(p) !== 'ASIDE') || rel.handoffIn !== null,
      isReleaseAsked: record !== null && asksRelease(openRequestsFor(flight.id), hats), sector: sectorOf(rel, isMine, way.exits, record, letterOf) };
  }

  const rows = [...flightRecords().map(r => rowOf(r, r)), ...[...ways.values()].filter(w => w.strip && !flightRecord(w.id)).map(w => rowOf(w.strip, null))];
  const airports = facilityTopology().find(f => f.facilityId === view.facility)?.airports ?? [];
  return { rows, fields: airports.map(a => a.field) };
}
