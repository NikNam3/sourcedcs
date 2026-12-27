'use strict';

// Conflict Alert (CA) and Mode C Intruder (MCI): the prediction and the pair kind (docs/adr/0058, 0118).
//
// [SOURCE-DEFINED] (docs/adr/0058, 0059): the straight-line prediction model and the thresholds (config/alerting.json
// `conflictAlert`) are ours, not read from the guide or a cited FAA figure.
//
// Every tick, every eligible pair of airborne tracks is projected forward in a straight line (course over ground, ground
// speed and vertical speed, as DCS reports them) for `lookAheadSec`. If at some moment in that window they are within
// `lateralNm` AND `verticalFt` of each other at the same time, the pair is a conflict, reported with the time to their
// closest point and how close. Straight lines, a flat earth around the pair, true altitudes (both aircraft get the same
// pressure correction, so the difference is what matters): good enough for two minutes; turns and level-offs make the
// prediction go away on the next tick, which is how the alert clears itself.
//
// WHICH PAIRS (docs/adr/0118, H134 LT-RQ16 a). P/CG CONFLICT ALERT: "between tracked targets (known IFR or VFR
// aircraft)"; MODE C INTRUDER ALERT: "between a tracked target (known IFR or VFR aircraft) and an untracked target
// (unknown IFR or VFR aircraft)". The roles come from conflict-roles.js. So:
//   - two tracked:       CA (`kind: 'CA'`), IFR or VFR alike, unless the pair is inhibited (inhibits.js);
//   - tracked/untracked: MCI (`kind: 'MCI'`), only when the untracked one reports altitude (H136 VQ8 a) and is not
//                        where MCI is inhibited (inside Class D);
//   - two untracked:     nothing.
// Two aircraft at one ship have her minima (`minimaFor`, ship/measured/minima.js, docs/adr/0223).
// Callsigns are the Strip's when the track is correlated to one, else the track's own. Not alerted: anything slower
// than `minGroundSpeedKt`, and a track younger than `minTrackAgeSec`.

const { MS_PER_KT } = require('../units');
const M_PER_NM = 1852;
const FT_PER_M = 3.28084;
const AIRBORNE_CATEGORIES = new Set([1, 2]); // airplane, helicopter

const TRACKED = 'TRACKED';
const MEMBER = 'MEMBER';
const UNTRACKED = 'UNTRACKED';

/** East/north metres of `p` from `origin` on a flat earth. Plenty for a few tens of miles. */
function toLocal(p, origin) {
  const cosLat = Math.cos(origin.lat * Math.PI / 180);
  return { x: (p.lon - origin.lon) * 111320 * cosLat, y: (p.lat - origin.lat) * 110540 };
}

function fromLocal(q, origin) {
  const cosLat = Math.cos(origin.lat * Math.PI / 180);
  return { lat: origin.lat + q.y / 110540, lon: origin.lon + q.x / (111320 * cosLat) };
}

function velocityOf(track) {
  const rad = track.course * Math.PI / 180;
  return { vx: track.groundSpeed * Math.sin(rad), vy: track.groundSpeed * Math.cos(rad), vz: track.verticalSpeed || 0 };
}

/**
 * The predicted conflict between two tracks, or null.
 * @returns {null|{timeToCpaSec:number, minNm:number, vertFt:number, aAt:{lat,lon}, bAt:{lat,lon}}}
 */
function predictConflict(a, b, cfg) {
  const origin = { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 };
  const pa = toLocal(a, origin);
  const pb = toLocal(b, origin);
  const va = velocityOf(a);
  const vb = velocityOf(b);
  let best = null;
  for (let t = 0; t <= cfg.lookAheadSec; t += cfg.stepSec) {
    const dx = (pa.x + va.vx * t) - (pb.x + vb.vx * t);
    const dy = (pa.y + va.vy * t) - (pb.y + vb.vy * t);
    const nm = Math.hypot(dx, dy) / M_PER_NM;
    const vertFt = Math.abs((a.alt + va.vz * t) - (b.alt + vb.vz * t)) * FT_PER_M;
    if (nm < cfg.lateralNm && vertFt < cfg.verticalFt && (!best || nm < best.minNm)) {
      best = {
        timeToCpaSec: t, minNm: nm, vertFt,
        aAt: fromLocal({ x: pa.x + va.vx * t, y: pa.y + va.vy * t }, origin),
        bAt: fromLocal({ x: pb.x + vb.vx * t, y: pb.y + vb.vy * t }, origin),
      };
    }
  }
  return best;
}

function isEligible(track, now, cfg) {
  if (!AIRBORNE_CATEGORIES.has(track.category)) return false;
  if (!Number.isFinite(track.course) || !Number.isFinite(track.groundSpeed)) return false;
  if (track.groundSpeed < cfg.minGroundSpeedKt * MS_PER_KT) return false;
  if (track.firstSeenAt && now - track.firstSeenAt < cfg.minTrackAgeSec * 1000) return false;
  return true;
}

/**
 * Which kind of alert a pair can raise, or null.
 * @param {{role:string, flightId:string|null}} ra @param {{role:string, flightId:string|null}} rb
 * @param {(a:string, b:string) => boolean} inhibitedPair two flights never compared (inhibits.js)
 * @returns {'CA'|'MCI'|null}
 */
function pairKind(ra, rb, inhibitedPair) {
  const known = (r) => r.role === TRACKED || r.role === MEMBER;
  if (known(ra) && known(rb)) return ra.flightId != null && rb.flightId != null && inhibitedPair(ra.flightId, rb.flightId) ? null : 'CA';
  if (known(ra) || known(rb)) return 'MCI';
  return null;
}

/**
 * Every conflict among `tracks` right now.
 * @param {object[]} tracks @param {object} cfg @param {number} [now]
 * @param {object} [opts]
 * @param {(track:object) => {role:'TRACKED'|'MEMBER'|'UNTRACKED', flightId:string|null}} [opts.roleOf] default: every
 *   track tracked and a flight of its own (the geometry alone)
 * @param {(a:string, b:string) => boolean} [opts.inhibitedPair] two flights never compared (default: one flight)
 * @param {(a:object, b:object) => {lateralNm:number, verticalFt:number}|'NONE'|null} [opts.minimaFor] a pair's own minima, no wider than `cfg`'s;
 *   'NONE': never compared; null: `cfg`'s
 * @param {(track:object) => boolean} [opts.reportsAltitude] whether an untracked target reports Mode C (MCI needs it)
 * @param {(track:object) => boolean} [opts.mciInhibited] whether an intruder is where MCI is inhibited (Class D)
 * @param {(track:object) => string|null} [opts.callsignFor] the correlated Strip's callsign, if any
 */
function findConflicts(tracks, cfg, now = Date.now(), opts = {}) {
  const roleOf = opts.roleOf || ((t) => ({ role: TRACKED, flightId: `T:${t.id}` }));
  const inhibitedPair = opts.inhibitedPair || ((x, y) => x === y);
  const reportsAltitude = opts.reportsAltitude || (() => true);
  const mciInhibited = opts.mciInhibited || (() => false);
  const callsignFor = opts.callsignFor || (() => null);
  const minimaFor = opts.minimaFor || (() => null);
  const eligible = tracks.filter(t => isEligible(t, now, cfg));
  const roles = new Map(eligible.map(t => [t, roleOf(t)]));
  const out = [];
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const a = eligible[i];
      const b = eligible[j];
      // Cheap rejection before projecting: further apart than the window of closing at 1,200 kt plus the minimum.
      const reach = (cfg.lateralNm + (1200 / 3600) * cfg.lookAheadSec) * M_PER_NM;
      const d = toLocal(b, a);
      if (Math.hypot(d.x, d.y) > reach) continue;
      const ra = roles.get(a);
      const rb = roles.get(b);
      const kind = pairKind(ra, rb, inhibitedPair);
      if (!kind) continue;
      const intruder = kind === 'MCI' ? (ra.role === UNTRACKED ? a : b) : null;
      if (intruder && !reportsAltitude(intruder)) continue; // H136 VQ8 a: no MCI for a primary-only target
      if (intruder && mciInhibited(intruder)) continue; // inside Class D
      const minima = minimaFor(a, b);
      const c = minima === 'NONE' ? null : predictConflict(a, b, { ...cfg, ...minima });
      if (!c) continue;
      const [first, second] = String(a.id) < String(b.id) ? [a, b] : [b, a];
      out.push({
        id: `${first.id}|${second.id}`,
        kind,
        a: String(first.id), b: String(second.id),
        aCallsign: callsignFor(first) || first.callsign || String(first.id),
        bCallsign: callsignFor(second) || second.callsign || String(second.id),
        ...(intruder ? { intruder: String(intruder.id) } : {}),
        timeToCpaSec: Math.round(c.timeToCpaSec), minNm: Math.round(c.minNm * 10) / 10, vertFt: Math.round(c.vertFt / 100) * 100,
        aAt: first === a ? c.aAt : c.bAt, bAt: first === a ? c.bAt : c.aAt,
      });
    }
  }
  return out;
}

module.exports = { findConflicts, predictConflict, pairKind, isEligible, TRACKED, MEMBER, UNTRACKED, FT_PER_M };
