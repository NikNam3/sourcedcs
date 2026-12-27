'use strict';

/* The airspaces of a run, and bookings of them, sent to the harness's SOT as the website sends them (crc-sync docs/adr/0183:
   areas and bookings live there alone). One area of each kind, the records crc-sync's own tests use. */

const path = require('path');
const { pathToFileURL } = require('url');
const { SYNC_DIR } = require('./harness-env');

const RECORDS = pathToFileURL(path.join(SYNC_DIR, 'tests', 'helpers', 'airspaces.mjs')).href;
const THEATER = 'Syria';
// The unit tests' records name the one Center Position of their old fixture files; the shipped files have its sectors.
const CENTER = { from: 'CTR', to: 'LTAA15L' };
const shipped = (id) => (id === CENTER.from ? CENTER.to : id);

/** Puts every area into a fresh SOT. @param {(body: object) => Promise<{ ok: boolean }>} send to `airspaces.all` */
async function seedAirspaces(send) {
  const { AREAS } = await import(RECORDS);
  // An area goes in after those it excludes; `origin` and `handSet` are the SOT's own to write.
  const ordered = [...AREAS].sort((a, b) => (a.excludes?.length ?? 0) - (b.excludes?.length ?? 0));
  for (const { origin, handSet, ...stored } of ordered) {
    const record = { ...stored, controllingPositionId: shipped(stored.controllingPositionId), ownerPositionIds: stored.ownerPositionIds?.map(shipped) };
    const sent = await send({ op: 'put', key: `${record.theater}/${record.airspaceId}`, record });
    if (!sent.ok) throw new Error(`airspace ${record.airspaceId}: ${sent.status} ${sent.error} ${sent.detail ?? ''}`);
  }
}

/** A booking's op, its times in seconds from now; no block is the whole area. */
const bookingOp = (airspaceId, { fromS, toS, floor = null, ceiling = null, callsigns = [] }, now = Date.now()) => ({ op: 'book', booking: {
  airspaceRef: { theater: THEATER, airspaceId }, startUtc: new Date(now + fromS * 1000).toISOString(), endUtc: new Date(now + toS * 1000).toISOString(),
  floor, ceiling, callsigns, bookedBy: { sub: 'e2e', name: 'E2E' } } });

module.exports = { seedAirspaces, bookingOp };
