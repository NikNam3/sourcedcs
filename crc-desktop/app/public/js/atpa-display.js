'use strict';

// What ATPA shows (STATE-MODEL-PLAN-S4-ALERTS Task 20; crc-sync alerts/atpa-kind.js): the distance to the leader on
// line 3 of the follower's block, and a cone from the follower toward the leader as long as the required minimum;
// yellow for CAUTION, red for WARNING. Pure: the palette and the positions are passed in.

const M_PER_DEG = 111320;
const M_PER_NM = 1852;
const CONE_HALF_NM = 0.25; // SOURCE-DEFINED: STARS publishes no cone width we could cite

const colourOf = (level, palette) => (level === 'WARNING' ? palette.alert : palette.sa);
const followed = (alerts, trackId) => alerts.find(a => a.kind === 'ATPA' && String(a.follower) === String(trackId) && !a.suppressed) ?? null;

/** @returns {{ text: string, color: string }|null} line 3's ATPA segment of `trackId`'s block, null if it follows nobody */
export function atpaBlockSeg(alerts, trackId, palette) {
  const a = followed(alerts, trackId);
  return a ? { text: Number(a.distanceNm).toFixed(1), color: colourOf(a.level, palette) } : null;
}

/**
 * @param {object[]} alerts the ATPA alerts
 * @param {(trackId) => {lat, lon}|null} posOf
 * @returns {object} a FeatureCollection of cones, each with its `color`
 */
export function atpaFeatures(alerts, posOf, palette) {
  const features = [];
  for (const a of alerts) {
    if (a.kind !== 'ATPA' || a.suppressed) continue;
    const [f, l] = [posOf(a.follower), posOf(a.leader)];
    if (!f || !l) continue;
    const kx = M_PER_DEG * Math.cos((f.lat * Math.PI) / 180);
    const [dx, dy] = [(l.lon - f.lon) * kx, (l.lat - f.lat) * M_PER_DEG];
    const d = Math.hypot(dx, dy);
    if (!d) continue;
    const [ux, uy] = [dx / d, dy / d];
    const len = a.requiredNm * M_PER_NM;
    const half = CONE_HALF_NM * M_PER_NM;
    const at = (along, side) => [f.lon + (ux * along - uy * side) / kx, f.lat + (uy * along + ux * side) / M_PER_DEG];
    features.push({ type: 'Feature', properties: { follower: String(a.follower), level: a.level, color: colourOf(a.level, palette) },
      geometry: { type: 'Polygon', coordinates: [[at(0, 0), at(len, half), at(len, -half), at(0, 0)]] } });
  }
  return { type: 'FeatureCollection', features };
}
