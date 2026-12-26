'use strict';
// The flight deck in metres, `f` ahead of the ship's middle and `r` right of it; headings in degrees from the bow, clockwise. Runway, catapults and spots 5 to 16 as DCS has them for its Nimitz ships
// (CoreMods/tech/USS_Nimitz/scripts/USS_Nimitz_RunwaysAndRoutes.lua, GT.RunWays and GT.TaxiForTORoutes); hull, island and elevators drawn by us round them.
const DeckPlan = (() => {
  const rad = (a) => a * Math.PI / 180, HULL = [[166, -13], [166, 13], [150, 18], [105, 21], [92, 36], [60, 38], [-98, 38], [-118, 30], [-166, 24], [-166, -20], [-128, -26], [-88, -42], [58, -42], [78, -30], [84, -20], [150, -18]];
  const ISLAND = [[-39, 25], [-39, 38], [-72, 38], [-72, 25]], LIFTS = [[18, 40, 26, 41], [-28, -6, 26, 41], [-108, -85, 26, 41], [-113, -90, -45, -27]]; // f from, to, r from, to
  const TAN = Math.tan(rad(9.14)), HALF = 12.5, axis = (f) => -10.5 - (f + 45) * TAN; // the landing area's middle line
  const CATS = [[60, 18, -5.7], [58.8, -3.8, -2], [-37.4, -20.2, -5], [-56.2, -32.9, 0]].map(([f, r, h]) => ({ f, r, h, end: [f + 95 * Math.cos(rad(h)), r + 95 * Math.sin(rad(h))] }));
  /** Where a player can appear: DCS takes the lowest number with nothing on it. */
  const SPOTS = { 5: [-11, 34, -90], 6: [-23, 34, -90], 7: [-96, -34, 90], 8: [-108, -34, 90], 9: [-90, 34, -90], 10: [-102.5, 34, -90], 11: [35, 34, -90], 12: [23, 34, -90], 13: [6, 32.5, -90], 14: [-118, 28, -65], 15: [-129.2, 26.2, -52], 16: [-141.2, 24.2, -35] };
  const row = (n, f, step, r, h) => Array.from({ length: n }, (_, i) => [f + i * step, r, h]), spots = Object.values(SPOTS);
  /** The two ways the deck is set: jets aft for a launch, on the bow for a recovery (CV NATOPS 5.10). The places are ours. */
  const LAYOUT = { LAUNCH: [[-131, 4, 0], [-131, -7, 0], [-131, -18, 0], [-150, 10, 0], [-150, -1, 0], [-150, -12, 0], ...spots], RECOVERY: [...row(6, 142, -12.5, 9.5, -90), ...row(6, 142, -12.5, -9.5, 90), ...spots] };
  const PARK = [...LAYOUT.LAUNCH, ...LAYOUT.RECOVERY.slice(0, 12), [24.5, 9.5, -50], [7.6, 10.5, -50], [-9.9, 10.8, -50], [-26, 12, -50]];
  const inside = (poly, f, r) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [x, y] = poly[j]; if ((b > r) !== (y > r) && f < (x - a) * (r - b) / (y - b) + a) c = !c; } return c; };
  const near = (p, q) => Math.hypot(p.f - q.f, p.r - q.r), onDeck = (p) => (inside(HULL, p.f, p.r) || LIFTS.some(([a, b, c, d]) => p.f > a && p.f < b && p.r > c && p.r < d)) && !inside(ISLAND, p.f, p.r);
  /** Some of a jet stands in the landing area. */
  const fouls = (p) => { const nose = 8 * Math.sin(rad(p.h)); return p.f < 75 && [-nose, 0, nose].some(n => Math.abs(p.r + n - axis(p.f)) < HALF); };
  /** It stands on a catapult's track or behind its start. */
  const onCat = (p, k) => { const c = CATS[k - 1], d = p.f - c.f; return d > -12 && d < 97 && Math.abs(p.r - c.r - d * Math.tan(rad(c.h))) < 7; };
  const spotOf = (p) => +(Object.keys(SPOTS).find(k => Math.hypot(SPOTS[k][0] - p.f, SPOTS[k][1] - p.r) < 5) ?? 0);
  return { HULL, ISLAND, LIFTS, CATS, SPOTS, LAYOUT, PARK, HALF, axis, near, onDeck, fouls, onCat, spotOf };
})();
