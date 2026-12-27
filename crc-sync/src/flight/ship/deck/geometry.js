'use strict';

// Questions about a point of a flight deck (plans/*.js: metres `f` ahead and `r` right of the ship's middle, `h` degrees from the bow). Pure.
//   placeAt(plan, name)      a parking place as { f, r, h }, or null
//   nameAt(plan, p)          the place within reach of p, or null · spotAt(plan, p) DCS's number there, or null
//   isOnDeck · isInLandingArea (any part of a jet there) · isOnCatapult(plan, p, no) its track or behind its start
//   isAllowed(plan, setFor, p)   a display object may stand there while the deck is set for that
//   gap(p, q)                metres between two · wayTo(p, q) the tow's way, points · lengthOf(way) · along(way, metres) · stepsOf(way)

const rad = (deg) => deg * Math.PI / 180;
const REACH_M = 5;
const HALF_JET_M = 8;
const STRAIGHT_M = 30;       // a short tow goes straight
const STEP_M = 4;
const LANE_R = 0;            // a longer one along the middle of the deck
const CATAPULT = Object.freeze({ behindM: 12, halfWidthM: 7 });

const at = ([f, r, h]) => ({ f, r, h });
const gap = (p, q) => Math.hypot(p.f - q.f, p.r - q.r);

const placeAt = (plan, name) => (Object.hasOwn(plan.places, name) ? at(plan.places[name]) : null);
const nameAt = (plan, p) => Object.keys(plan.places).find(k => gap(at(plan.places[k]), p) < REACH_M) ?? null;
const spotAt = (plan, p) => { const no = Object.keys(plan.spots).find(k => gap(at(plan.spots[k]), p) < REACH_M); return no === undefined ? null : Number(no); };

function isInside(outline, { f, r }) {
  let is = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [a, b] = outline[i], [x, y] = outline[j];
    if ((b > r) !== (y > r) && f < (x - a) * (r - b) / (y - b) + a) is = !is;
  }
  return is;
}

const isOnDeck = (plan, p) => isInside(plan.hull, p) && !isInside(plan.island, p);

function isInLandingArea({ landingArea: a }, p) {
  const middle = a.r - (p.f - a.f) * Math.tan(rad(a.deg)), nose = HALF_JET_M * Math.sin(rad(p.h ?? 0));
  return p.f < a.untilF && [-nose, 0, nose].some(n => Math.abs(p.r + n - middle) < a.halfWidth);
}

function isOnCatapult(plan, p, no) {
  const [f, r, h] = plan.catapults[no], ahead = p.f - f;
  return ahead > -CATAPULT.behindM && ahead < plan.catapultLength && Math.abs(p.r - r - ahead * Math.tan(rad(h))) < CATAPULT.halfWidthM;
}

/** Launching and landing at once is inside the zones of both. */
const zonesFor = (plan, setFor) => (setFor === 'BOTH' ? ['LAUNCH', 'RECOVERY'] : [setFor]).map(k => plan.zones[k]);
const isAllowed = (plan, setFor, p) => !plan.keep[setFor].includes(spotAt(plan, p)) && zonesFor(plan, setFor).every(zones => zones.some(z => isInside(z, p)));

const wayTo = (p, q) => [p, ...(gap(p, q) < STRAIGHT_M ? [] : [{ f: p.f, r: LANE_R }, { f: q.f, r: LANE_R }]), q].map(({ f, r }) => ({ f, r }));
const lengthOf = (way) => way.slice(1).reduce((sum, q, i) => sum + gap(way[i], q), 0);

/** The point so far along it, looking the way it goes; its end when it is shorter. */
function along(way, metres) {
  let left = metres;
  for (let i = 1; i < way.length; i += 1) {
    const [p, q] = [way[i - 1], way[i]], long = gap(p, q);
    if (left <= long && long > 0) {
      return { f: p.f + (q.f - p.f) * left / long, r: p.r + (q.r - p.r) * left / long, h: Math.round(Math.atan2(q.r - p.r, q.f - p.f) * 180 / Math.PI) };
    }
    left -= long;
  }
  return { ...way.at(-1), h: 0 };
}

/** Its points, a few metres apart, no heading: a jet on a tow is as wide as it is long. */
const stepsOf = (way) => Array.from({ length: Math.ceil(lengthOf(way) / STEP_M) + 1 }, (_, i) => { const { f, r } = along(way, i * STEP_M); return { f, r }; });

module.exports = { placeAt, nameAt, spotAt, isInside, isOnDeck, isInLandingArea, isOnCatapult, isAllowed, gap, wayTo, lengthOf, along, stepsOf };
