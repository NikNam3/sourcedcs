'use strict';
// The flight deck in metres, `f` ahead of the ship's middle and `r` right of it; headings in degrees from the bow, clockwise. Runway, catapult starts and spots 5 to 16 as DCS has them for its Nimitz ships
// (CoreMods/tech/USS_Nimitz/scripts/USS_Nimitz_RunwaysAndRoutes.lua, GT.RunWays and GT.TaxiForTORoutes); what is painted is in deck-marks.js.
const DeckPlan = (() => {
  const rad = (a) => a * Math.PI / 180, { HULL, ISLAND, LIFTS } = DeckMarks;
  const TAN = Math.tan(rad(9.14)), HALF = 12.4, axis = (f) => -10.5 - (f + 45) * TAN; // the landing area's middle line
  const CATS = [[60, 18, -5.7], [58.8, -3.8, -2], [-37.4, -20.2, -5], [-56.2, -32.9, 0]].map(([f, r, h]) => ({ f, r, h, end: [f + 95 * Math.cos(rad(h)), r + 95 * Math.sin(rad(h))] }));
  /** Where a player can appear: DCS takes the lowest number with nothing on it. */
  const SPOTS = { 5: [-11, 34, -90], 6: [-23, 34, -90], 7: [-96, -34, 90], 8: [-108, -34, 90], 9: [-90, 34, -90], 10: [-102.5, 34, -90], 11: [35, 34, -90], 12: [23, 34, -90], 13: [6, 32.5, -90], 14: [-118, 28, -65], 15: [-129.2, 26.2, -52], 16: [-141.2, 24.2, -35] };
  const spots = Object.values(SPOTS);
  /** The two ways the deck is set: jets aft for a launch, on the bow for a recovery (CV NATOPS 5.10). Both patterns as the jets stand in the photo: along the stern, and slanted along both sides of the bow. */
  const AFT = [[-152, 19, 0], [-151, 8, 0], [-152, -2, 0], [-153, -12.5, 0], [-137, -14, 57], [-127, -15, 57], [-118, -29, 90]], BOW = [[149, 13.5, -131], [135, 14, -131], [122, 15, -131], [110, 16, -131], [99, 17, -131], [89, 19, -131], [82, 26.5, -122], [152, -11, 148], [138, -10, 148], [122, -9, 148], [108, -9, 148], [92, -9, 148], [76, -7, 148]];
  const LAYOUT = { LAUNCH: [...AFT, ...spots], RECOVERY: [...BOW, ...spots] };
  const PARK = [...LAYOUT.LAUNCH, ...BOW, [24.5, 9.5, -50], [7.6, 10.5, -50], [-9.9, 10.8, -50], [-26, 12, -50]];
  const inside = (poly, f, r) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [x, y] = poly[j]; if ((b > r) !== (y > r) && f < (x - a) * (r - b) / (y - b) + a) c = !c; } return c; };
  const near = (p, q) => Math.hypot(p.f - q.f, p.r - q.r), onDeck = (p) => inside(HULL, p.f, p.r) && !inside(ISLAND, p.f, p.r);
  /** Some of a jet stands in the landing area. */
  const fouls = (p) => { const nose = 8 * Math.sin(rad(p.h)); return p.f < 75 && [-nose, 0, nose].some(n => Math.abs(p.r + n - axis(p.f)) < HALF); };
  /** It stands on a catapult's track or behind its start. */
  const onCat = (p, k) => { const c = CATS[k - 1], d = p.f - c.f; return d > -12 && d < 97 && Math.abs(p.r - c.r - d * Math.tan(rad(c.h))) < 7; };
  const spotOf = (p) => +(Object.keys(SPOTS).find(k => Math.hypot(SPOTS[k][0] - p.f, SPOTS[k][1] - p.r) < 5) ?? 0);
  return { CATS, SPOTS, AFT, BOW, LAYOUT, PARK, HALF, axis, near, onDeck, fouls, onCat, spotOf };
})();
