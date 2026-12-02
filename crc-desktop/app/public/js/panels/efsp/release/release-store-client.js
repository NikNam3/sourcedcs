'use strict';

// The release store the client holds (crc-sync docs/adr/0174, docs/wip/RELEASE2-PLAN-S.md "The wire"): the snapshot's
// `releases` and the efsp-release-delta. `airfields` is one entry per Facility whose tower works a field (its runway ends,
// each end's switch AUTO or ON_REQ, its release and tower Positions); `requests` one per flight data id (OPEN and HOLD
// are departure's cards, RELEASED and RELEASE_TIME its lines "Released, not yet airborne"). Kept as sent: every rule
// is the server's. A leaf: it imports nothing.

let _airfields = [];
const _requests = new Map(); // flightDataId -> request record
let _switchChanges = [];     // what the last delta moved: [{ facilityId, airportIcao, runwayEnd, mode }]

const _list = (v) => (Array.isArray(v) ? v : []);

/** A snapshot's or a resync slice's `releases`: everything replaced. Not a switch change (nobody moved a switch). */
export function replaceReleases(slice) {
  _airfields = _list(slice && slice.airfields).filter(a => a && a.facilityId);
  _requests.clear();
  for (const r of _list(slice && slice.requests)) if (r && r.flightDataId) _requests.set(r.flightDataId, r);
  _switchChanges = [];
}

/** The ends whose switch differs between two airfield lists, as `{ facilityId, airportIcao, runwayEnd, mode }`. */
export function switchChangesBetween(before, after) {
  const out = [];
  for (const a of _list(after)) {
    const old = _list(before).find(b => b.facilityId === a.facilityId);
    if (!old) continue; // a field first named now changed nothing anybody saw
    for (const [end, mode] of Object.entries(a.modes || {})) {
      if ((old.modes || {})[end] !== undefined && old.modes[end] !== mode) out.push({ facilityId: a.facilityId, airportIcao: a.airportIcao, runwayEnd: end, mode });
    }
  }
  return out;
}

/** An efsp-release-delta: requests updated and gone, and the airfields whole when a switch moved. */
export function applyReleaseDelta(msg) {
  _switchChanges = [];
  if (msg && Array.isArray(msg.airfields)) {
    const next = msg.airfields.filter(a => a && a.facilityId);
    _switchChanges = switchChangesBetween(_airfields, next);
    _airfields = next;
  }
  const requests = (msg && msg.requests) || {};
  for (const r of _list(requests.updated)) if (r && r.flightDataId) _requests.set(r.flightDataId, r);
  for (const id of _list(requests.gone)) _requests.delete(id);
}

/** An ack's own record (a request it opened or answered): kept before its delta lands. */
export function noteReleaseRecord(request) {
  if (request && request.flightDataId) _requests.set(request.flightDataId, request);
}

export function getReleaseAirfields() { return _airfields; }
export function getReleaseAirfield(facilityId) { return _airfields.find(a => a.facilityId === facilityId) || null; }
export function getReleaseRequests() { return [..._requests.values()]; }
export function getReleaseRequest(flightDataId) { return _requests.get(flightDataId) || null; }
/** The switch changes the last delta made (release-notice.js reads them once). */
export function lastSwitchChanges() { return _switchChanges; }

export function _resetReleaseStoreForTest() { _airfields = []; _requests.clear(); _switchChanges = []; }
