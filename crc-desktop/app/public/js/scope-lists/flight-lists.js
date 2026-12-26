'use strict';

// The flight lists: who is in each, and its columns (crc-sync docs/superpowers/specs/2026-12-26-center-lists-design.md §4, §6, §12). A row is flight-rows.js's. Pure.
// The approach's two are about the airfields of the map's Facility, whichever map the flight is worked on.

export const FLIGHT_LISTS = {
  sectorIn: {
    title: 'Sector Inbound', sort: 'etn',
    columns: ['cs', 'atyp', 'w', 'pssr', 'afl', 'cfl', 'copn', 'etn', 'copx', 'etx', 'adep', 'ades', 'eta', 'fr', 'assr', 'si'],
    off: ['w', 'pssr', 'copx', 'etx', 'adep', 'eta', 'fr', 'assr'],
    has: (r) => !r.isMine && r.isHere,
  },
  sectorOut: {
    title: 'Sector Exit', sort: 'etx',
    columns: ['cs', 'atyp', 'w', 'pssr', 'afl', 'cfl', 'rfl', 'copx', 'etx', 'adep', 'ades', 'eta', 'fr', 'assr', 'si'],
    off: ['w', 'pssr', 'rfl', 'adep', 'eta', 'fr', 'assr'],
    has: (r) => r.isMine && r.isHere,
  },
  arrivals: {
    title: 'Arrival List', sort: 'eta',
    columns: ['cs', 'atyp', 'w', 'afl', 'cfl', 'rwy', 'app', 'nm', 'eta', 'adep', 'si', 'assr'],
    off: ['adep', 'assr'],
    has: (r, fields) => fields.includes(r.lands?.field) && !r.departs && (r.isMine || r.enters !== null || r.offered !== null),
  },
  departures: {
    title: 'Departure List', sort: 'sts',
    columns: ['cs', 'sts', 'atyp', 'w', 'rwy', 'rel', 'afl', 'cfl', 'rfl', 'copx', 'ades', 'si', 'assr'],
    off: ['rfl', 'assr'],
    has: (r, fields) => fields.includes(r.departs),
  },
};
