'use strict';
// The flight deck in metres, `f` ahead of the ship's middle and `r` right of it; headings in degrees from the bow, clockwise. Runway, catapult starts and spots 5 to 16 as DCS has them for its Nimitz ships
// (CoreMods/tech/USS_Nimitz/scripts/USS_Nimitz_RunwaysAndRoutes.lua, GT.RunWays and GT.TaxiForTORoutes); what is painted is in deck-marks.js.
const DeckPlan = (() => {
  const rad = (a) => a * Math.PI / 180, { HULL, ISLAND, LIFTS } = DeckMarks;
  const TAN = Math.tan(rad(9.14)), HALF = 12.4, axis = (f) => -10.5 - (f + 45) * TAN; // the landing area's middle line
  const CATS = [[60, 18, -5.7], [58.8, -3.8, -2], [-37.4, -20.2, -5], [-56.2, -32.9, 0]].map(([f, r, h]) => ({ f, r, h, end: [f + 95 * Math.cos(rad(h)), r + 95 * Math.sin(rad(h))] }));
  /** Where a player can appear: DCS takes the lowest number with nothing on it. Spots 1 to 4 are off once a multiplayer server runs (guide p. 100). */
  const SPOTS = { 5: [-11, 34, -90], 6: [-23, 34, -90], 7: [-96, -34, 90], 8: [-108, -34, 90], 9: [-90, 34, -90], 10: [-102.5, 34, -90], 11: [35, 34, -90], 12: [23, 34, -90], 13: [6, 32.5, -90], 14: [-118, 28, -65], 15: [-129.2, 26.2, -52], 16: [-141.2, 24.2, -35] };
  /** The spots an F-14 can use, and what stands beside each (guide pp. 100-101). */
  const WIDE = [5, 7, 9, 11, 13, 14, 16], BESIDE = { 5: [6], 6: [5], 7: [8], 8: [7], 9: [10], 10: [9], 11: [12], 12: [11], 14: [15], 15: [14, 16], 16: [15] };
  const place = ([f, r, h], n) => ({ f, r, h, ...(n ? { n } : {}) }), on = (...l) => l.map(n => place(SPOTS[n], n));
  /** Where DCS leads a jet after landing, in its order (guide p. 101): the stern, elevator 3, beside the island. */
  const LAND = [...on(16, 15, 14, 10, 9), ...[[-77.8, 26.5, -90], [-63.5, 18.2, -76], [-40.1, 16.8, -90]].map(q => place(q))];
  /** Spots kept clear: for a launch the four where players appear first, for a recovery two for players who join meanwhile. */
  const KEEP = { LAUNCH: [5, 6, 7, 8], RECOVERY: [5, 6] };
  /** Slanted along both sides of the bow, as on USS Abraham Lincoln in the photo. */
  const BOW = [[149, 13.5, -131], [135, 14, -131], [122, 15, -131], [110, 16, -131], [99, 17, -131], [89, 19, -131], [152, -11, 148], [138, -10, 148], [122, -9, 148], [108, -9, 148], [92, -9, 148], [76, -7, 148], [82, 26.5, -122]];
  const HOLE = [[-53, 17, -90], [-81, 26, -90]], EDGE = [66, 33, -90]; // beside the island, where the E-2s stand
  /** The cold jets' places, first choice first; all inside the guide's safe zones. */
  const PLACES = { LAUNCH: [...on(16, 15, 14, 10, 9, 13, 12, 11), place([-134, -15.3, -9]), place([-153, -12.3, -9]), ...HOLE.map(q => place(q)), place(EDGE)], RECOVERY: [...BOW.map(q => place(q)), ...on(11, 12, 13), place([50, 27, -90]), place(EDGE), ...on(7, 8)] };
  const PARK = [...PLACES.LAUNCH, ...PLACES.RECOVERY, ...on(5, 6)];
  const inside = (poly, f, r) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [x, y] = poly[j]; if ((b > r) !== (y > r) && f < (x - a) * (r - b) / (y - b) + a) c = !c; } return c; };
  const near = (p, q) => Math.hypot(p.f - q.f, p.r - q.r), onDeck = (p) => inside(HULL, p.f, p.r) && !inside(ISLAND, p.f, p.r);
  /** A display jet may stand here while the deck is set for `kind`. */
  const fits = (kind, p) => !KEEP[kind].includes(spotOf(p)) && DeckZones[kind].some(z => inside(z, p.f, p.r));
  /** Some of a jet stands in the landing area. */
  const fouls = (p) => { const nose = 8 * Math.sin(rad(p.h)); return p.f < 75 && [-nose, 0, nose].some(n => Math.abs(p.r + n - axis(p.f)) < HALF); };
  /** It stands on a catapult's track or behind its start. */
  const onCat = (p, k) => { const c = CATS[k - 1], d = p.f - c.f; return d > -12 && d < 97 && Math.abs(p.r - c.r - d * Math.tan(rad(c.h))) < 7; };
  const spotOf = (p) => +(Object.keys(SPOTS).find(k => Math.hypot(SPOTS[k][0] - p.f, SPOTS[k][1] - p.r) < 5) ?? 0);
  return { CATS, SPOTS, WIDE, BESIDE, LAND, KEEP, PLACES, PARK, place, axis, near, onDeck, fits, fouls, onCat, spotOf };
})();
