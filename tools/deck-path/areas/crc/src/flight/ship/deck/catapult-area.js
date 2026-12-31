'use strict';

// The ground a jet needs that is launched: no part of another may be in it (docs/adr/0233). Pure, by outlines (way-room.js).
//   isInCatapultArea(plan, p, no, type)   a jet of that type, its wings folded, is in it at p { f, r, h }; without `h` only its middle is looked at. A type nobody knows is as
//                                         wide as an F-14
//   isLaunchArea(plan, setFor, p, type)   it is in that of a catapult in use while the deck is set for that: all for LAUNCH, those clear of the landing area for BOTH
//   catapultsUsed(plan, setFor)           their numbers
//   clearCatapults(plan)                  the numbers of the latter
// The area runs from behind the jet's place to the edge of the deck its track leads over, as wide as the widest that is launched there with its wings open.

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { circlesOf } = require('./way-room.js');

const MARGIN_M = 0.5;
const WINGS_FROM_M = -3;                              // from its middle
const BODY = Object.freeze({ fromM: -12, halfM: 3 }); // and behind that its tail
const OPEN_M = Math.max(...Object.values(TYPES).filter(t => t.isFlown).map(t => t.halfSpreadM)) + MARGIN_M;

const rad = (deg) => deg * Math.PI / 180;

const lengths = new WeakMap(); // plan -> number -> from its place to the edge of the deck
function lengthFor(plan, no) {
  if (!lengths.has(plan)) lengths.set(plan, {});
  const known = lengths.get(plan), [f, r, h] = plan.catapults[no];
  if (known[no] === undefined) {
    let m = 0;
    while (G.isOnDeck(plan, { f: f + m * Math.cos(rad(h)), r: r + m * Math.sin(rad(h)) })) m += 1;
    known[no] = m;
  }
  return known[no];
}

function isInCatapultArea(plan, p, no, type) {
  const [f, r, h] = plan.catapults[no], long = lengthFor(plan, no), reach = (TYPES[type] ?? TYPES.F14).halfWidthM;
  return (Number.isFinite(p.h) ? circlesOf(p) : [p]).some((c) => {
    const along = (c.f - f) * Math.cos(rad(h)) + (c.r - r) * Math.sin(rad(h)), aside = Math.abs((c.r - r) * Math.cos(rad(h)) - (c.f - f) * Math.sin(rad(h)));
    const from = (start, half) => Math.hypot(Math.max(start - along, 0, along - long), Math.max(0, aside - half));
    return from(WINGS_FROM_M, OPEN_M) < reach || from(BODY.fromM, BODY.halfM) < reach;
  });
}

const clear = new WeakMap();
function clearCatapults(plan) {
  if (!clear.has(plan)) {
    const isClear = (no) => { const [f, r, h] = plan.catapults[no]; return Array.from({ length: lengthFor(plan, no) }, (_, m) => ({ f: f + m * Math.cos(rad(h)), r: r + m * Math.sin(rad(h)), h })).every(p => !G.isInLandingArea(plan, p)); };
    clear.set(plan, Object.keys(plan.catapults).filter(isClear));
  }
  return clear.get(plan);
}
const catapultsUsed = (plan, setFor) => ({ LAUNCH: () => Object.keys(plan.catapults), BOTH: () => clearCatapults(plan), RECOVERY: () => [] })[setFor]();
const isLaunchArea = (plan, setFor, p, type) => catapultsUsed(plan, setFor).some(no => isInCatapultArea(plan, p, no, type));

module.exports = { isInCatapultArea, isLaunchArea, catapultsUsed, clearCatapults };
