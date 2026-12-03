'use strict';
import { getLatestTrack } from '../../picture.js';
import { correlatedTrackIdForStrip } from './efsp-state.js';
import { carrierOfStrip, isCarrierFacility } from './carrier-state.js';
import { facilityOfPosition } from './facility-topology.js';
import { parSampleFor } from './par-samples.js';

// ── The DIST Block (C17) and the Marshal's DME ──────────────────────────
//
// On a carrier (a Strip owned by a carrier Facility's Position: PriFly, the Marshal, the approach lanes) it is the range from
// that ship (the Strip's own carrier, DES-ROLES §4.3a) to the flight's correlated contact, for every carrier Position (decisions H125, crc-sync docs/adr/0116). The ship's
// position is the banner's, which the server republishes once the ship has moved 0.05 NM (lane CARRIER-FOLLOWUP), so it is
// never more than that out. At an airfield (Incirlik's PAR FINAL Strip, which shares the FINAL Block Map) it is the PAR's
// range to the threshold (docs/adr/0112), blank for a session that is not sent the sample.

const NM_EARTH_R = 3440.065;
const RAD = Math.PI / 180;

/** Nautical miles from the Strip's ship to the flight's correlated contact, or null when either is unknown. */
export function shipDistanceNm(strip) {
  const view = carrierOfStrip(strip);
  const s = view && view.shipState;
  if (!s || !Number.isFinite(s.lat) || !Number.isFinite(s.lon) || !strip) return null;
  const trackId = correlatedTrackIdForStrip(strip);
  const track = trackId ? getLatestTrack(trackId) : null;
  if (!track || !Number.isFinite(track.lat) || !Number.isFinite(track.lon)) return null;
  const dLat = (track.lat - s.lat) * RAD;
  const dLon = (track.lon - s.lon) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(s.lat * RAD) * Math.cos(track.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * NM_EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * True bearing (degrees) and range (nm) from the ship to the flight's correlated contact, or null when either is unknown
 * (crc-sync docs/adr/0156: the Case I circle puts each aircraft there).
 */
export function shipBearingRangeOf(strip) {
  const trackId = strip ? correlatedTrackIdForStrip(strip) : null;
  const track = trackId ? getLatestTrack(trackId) : null;
  return track ? shipBearingRangeTo(track.lat, track.lon, carrierOfStrip(strip)) : null;
}

/** True bearing (degrees) and range (nm) from a ship (a hull view) to a position, or null when either is unknown. */
export function shipBearingRangeTo(lat, lon, view) {
  const s = view && view.shipState;
  if (!s || !Number.isFinite(s.lat) || !Number.isFinite(s.lon) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const track = { lat, lon };
  const dLat = (track.lat - s.lat) * RAD;
  const dLon = (track.lon - s.lon) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(s.lat * RAD) * Math.cos(track.lat * RAD) * Math.sin(dLon / 2) ** 2;
  const rangeNm = 2 * NM_EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
  const y = Math.sin((track.lon - s.lon) * RAD) * Math.cos(track.lat * RAD);
  const x = Math.cos(s.lat * RAD) * Math.sin(track.lat * RAD) - Math.sin(s.lat * RAD) * Math.cos(track.lat * RAD) * Math.cos((track.lon - s.lon) * RAD);
  const bearingDeg = ((Math.atan2(y, x) / RAD) + 360) % 360;
  return { bearingDeg, rangeNm };
}

/** The DIST figure: the ship's range on a carrier Strip, the PAR's range to the threshold elsewhere; null when unknown. */
export function carrierDistanceNm(strip) {
  if (!strip) return null;
  if (isCarrierFacility(facilityOfPosition(strip.ownerPositionId))) return shipDistanceNm(strip);
  const sample = parSampleFor(strip.stripId);
  const nm = sample && sample.plot ? sample.plot.rangeNm : null;
  return Number.isFinite(nm) ? nm : null;
}

/** The same, as the DIST Block shows it; '' when unknown. */
export function carrierFinalDistanceText(strip) {
  const nm = carrierDistanceNm(strip);
  return nm == null ? '' : `${nm.toFixed(1)} NM`;
}
