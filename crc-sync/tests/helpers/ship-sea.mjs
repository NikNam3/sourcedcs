// A carrier at sea for the measuring tests: her deck, and jets put where a test says, in her own coordinates.
//   DECK                       the test carrier's deck (the facility fixture's)
//   shipAt({ headingDeg, kt }) the ship at 34 N 34 E
//   deckJet(ship, aheadM, rightM, more)     a jet standing at a spot, moving with her
//   finalJet(ship, nm, more)   a jet `nm` out on her final, on the glidepath, 135 kt
//   patternJet(ship, more)     a jet abeam on the downwind, 600 ft
import { carrierFile, SHIP } from './ship-kit.mjs';

const RAD = Math.PI / 180;
const M_PER_NM = 1852;
export const DECK = carrierFile().ships[SHIP].deck;
export const REST_M = DECK.shape.restM;
const M_PER_LAT = 60 * M_PER_NM;

export const shipAt = ({ headingDeg = 0, kt = 20, lat = 34, lon = 34 } = {}) => ({ lat, lon, headingDeg, courseDeg: headingDeg, kt });

/** A place `ahead` and `right` of her middle, metres. */
export function offset(ship, aheadM, rightM) {
  const h = ship.headingDeg * RAD;
  const north = aheadM * Math.cos(h) - rightM * Math.sin(h);
  const east = aheadM * Math.sin(h) + rightM * Math.cos(h);
  return { lat: ship.lat + north / M_PER_LAT, lon: ship.lon + east / (M_PER_LAT * Math.cos(ship.lat * RAD)) };
}

export const deckJet = (ship, aheadM, rightM, more = {}) => ({ ...offset(ship, aheadM, rightM), altM: REST_M, courseDeg: ship.courseDeg, kt: ship.kt, climbMs: 0, ...more });

/** A place `m` metres behind the landing strip's middle on its line. */
export function onFinal(ship, m) {
  const { aheadM, rightM } = DECK.shape.landingArea;
  const a = DECK.landingAreaDeg * RAD;
  return offset(ship, aheadM - m * Math.cos(a), rightM + m * Math.sin(a));
}
export const finalJet = (ship, nm, more = {}) => ({ ...onFinal(ship, nm * M_PER_NM), altM: REST_M + nm * M_PER_NM * Math.tan(3.5 * RAD),
  courseDeg: ship.headingDeg - DECK.landingAreaDeg, kt: 135, climbMs: -3.5, ...more });
export const patternJet = (ship, more = {}) => ({ ...offset(ship, 0, -1.2 * M_PER_NM), altM: 183, courseDeg: ship.headingDeg + 180, kt: 150, climbMs: 0, ...more });
