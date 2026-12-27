'use strict';

// The route each ship is on, and when it is made again (docs/adr/0224): at once when what it was made for has changed (the windows, the
// wind, the least wind, her sea, who steers), else at most every AGAIN_MS: when she is off it, when it runs out, when a window it
// promised never opened, and while she must sail straight on and it would soon let her turn. Without a new one she keeps the old.
//
// Into every plan goes where she really is and what the plan before promised (route-reads.js carryOn), after a course by hand what the
// last one before it did. When a window runs and she is on no leg of it (a restart without its file, a clock that jumped, the helm given
// back), the course she sails is the leg if it gives the jets their wind; else she sails to one, as after a leg that was too short for
// the window. A jet on its way down holds her on a leg, not on her way to it: it comes for the leg (local; CV NATOPS has her into the
// wind before the first jet is down, not before it leaves the stack). With no window left it holds her where she is.

const { planRoute } = require('../../../ship/planner.js');
const { handRoute } = require('../../../ship/hand-route.js');
const { carryOn, poseAt, offTrack } = require('../../../ship/route-reads.js');
const { deckWind, isWindRight } = require('../../../ship/wind-course.js');
const { SHIP } = require('../../../ship/tuning.js');
const { MINUTE_MS } = require('../../../flight/ship/limits.js');
const { runningWindow, windowsOf } = require('../../../flight/ship/reads.js');
const { isOver, isAhead, lands } = require('../../../flight/ship/windows.js');
const { angleDiff, norm } = require('../../nav.js');

const AGAIN_MS = 30_000;
const LOOK_MS = 60_000; // she must sail straight on for at least so long

/**
 * What a ship is steered by this second.
 * @typedef {object} Situation
 * @property {string} ship @property {number} now mission time @property {object} her shipPosition's @property {object} world
 * @property {Chart|null} chart @property {Wind|null} wind at her deck @property {number} deckDeg
 * @property {boolean} isHeld a jet is on its way down to her
 */

const orderOf = ({ world, ship }) => world.places[ship].facts.shipOrder;
const isByHand = (s) => orderOf(s).state === 'MANUAL';
const waiting = (s) => windowsOf(s.world, s.ship).filter(w => !isOver(w));
const minWindOf = ({ world, ship }) => world.places[ship].facts.landingArea.values.minWindKt;

/** What a route is made for; by hand the windows only say when the escorts keep clear of the approach. */
function reasonsOf(s) {
  const windows = waiting(s).map(w => [w.id, w.kind, w.startAt, w.minutes, w.openedAt, w.state]);
  const { courseDeg, kt } = orderOf(s).values;
  return JSON.stringify(isByHand(s) ? [courseDeg, kt, windows] : [windows, s.wind, minWindOf(s)]);
}

/** Do the jets have their wind as she sails now? */
const isOnTheWind = (s) => isWindRight(deckWind({ courseDeg: s.her.headingDeg, kt: s.her.kt }, s.wind, s.deckDeg), minWindOf(s), SHIP.windLeaveKt) === true;

/** The leg she is on although no route says so. */
function legOnTheWind({ her, now, deckDeg }, window) {
  const courseDeg = her.headingDeg;
  return { courseDeg, finalDeg: norm(courseDeg - deckDeg), kt: Math.max(SHIP.steerageKt, her.kt), startAt: now, steadyAt: now, closeAt: now,
    start: { lat: her.lat, lon: her.lon }, lands: lands(window), windows: [window.id] };
}

/** Its leg was too short for the window, and is over: she is on her way to another. */
const isCutOff = (route, window, now) => route?.windows[window.id]?.cutMin > 0 && route.windows[window.id].endAt <= now;

/** @param {Situation} s @param {{ route: Route, planned: Route|null }|null} was the one she is on, and the last the planner made */
function planFor(s, was) {
  const { now, her } = s;
  const window = runningWindow(s.world, s.ship);
  let { run, kept } = carryOn(was?.planned ?? null, now);
  const { axisDeg } = carryOn(was?.route ?? null, now);
  if (run && angleDiff(her.headingDeg, run.courseDeg) > SHIP.onLegDeg) [run, kept] = [null, run];
  const isGivenBack = was !== null && was.route !== was.planned;
  if (run && s.isHeld && isGivenBack) run = null; // straight on under the jet, not back to the leg's own course
  if (!run && window && !isCutOff(was?.route, window, now) && (!was || isOnTheWind(s))) run = legOnTheWind(s, window);
  return planRoute({ now, ship: her, windows: windowsOf(s.world, s.ship), wind: s.wind, minWindKt: minWindOf(s), deckDeg: s.deckDeg, chart: s.chart,
    isHeld: s.isHeld && (run !== null || waiting(s).length === 0), run, kept: run ? null : kept, axisDeg });
}

function handFor(s, was) {
  const running = waiting(s).map(w => ({ id: w.id, startAt: w.openedAt ?? w.startAt, endAt: (w.openedAt ?? w.startAt) + w.minutes * MINUTE_MS }));
  return handRoute({ now: s.now, ship: s.her, order: orderOf(s).values, axisDeg: carryOn(was?.route ?? null, s.now).axisDeg, running });
}

/** Must she sail straight on, and would the route let her turn within LOOK_MS? */
function isTurningEarly(route, s) {
  const at = (when) => route.segments.find(g => when >= g.fromAt && when < g.toAt);
  if (at(s.now + LOOK_MS)?.isDeckLeg) return false;
  if (s.isHeld && (at(s.now)?.isDeckLeg || waiting(s).length === 0)) return true;
  const window = runningWindow(s.world, s.ship);
  const answer = window && route.windows[window.id];
  return Boolean(answer) && answer.startAt <= s.now && !(answer.cutMin > 0 && answer.endAt > s.now);
}

/** Does the route no longer fit, with nothing new to plan for? */
function isWorn(route, s) {
  const { now, her } = s;
  const off = offTrack(route, her, now);
  if (!off || Math.max(Math.abs(off.rightNm), Math.abs(off.behindNm)) > SHIP.offRouteNm) return true;
  if (route.segments.at(-1).toAt - now < SHIP.leastRouteMin * MINUTE_MS) return true;
  if (isByHand(s)) return false;
  if (isTurningEarly(route, s)) return true;
  return windowsOf(s.world, s.ship).some(w => isAhead(w) && route.windows[w.id]?.endAt < now);
}

/** @param {{ kept: Object<string, Route> }} d the routes of before the restart (route-file.js) */
function createRouteKeeper({ kept }) {
  const routes = new Map(Object.entries(kept).map(([ship, route]) => [ship, { route, planned: route, reasons: null, chart: null }]));
  const routeOf = (ship) => routes.get(ship)?.route ?? null;
  return {
    routeOf,
    /** @param {Situation} s @returns {Route|null} null: none could be made yet */
    keep(s) {
      const was = routes.get(s.ship) ?? null;
      const reasons = reasonsOf(s);
      const isSame = was !== null && was.reasons === reasons && was.chart === s.chart;
      if (isSame && (Math.abs(s.now - was.route.plannedAt) < AGAIN_MS || !isWorn(was.route, s))) return was.route;
      const route = isByHand(s) ? handFor(s, was) : planFor(s, was);
      if (!route) return was?.route ?? null;
      routes.set(s.ship, { route, planned: isByHand(s) ? was?.planned ?? null : route, reasons, chart: s.chart });
      return route;
    },
    /** What the planner would sail from here: is there a way? Changes nothing. */
    tryPlan: (s) => planFor(s, routes.get(s.ship) ?? null),
    clear: () => routes.clear(),
    /** @returns {Object<string, Route>} */
    all: () => Object.fromEntries([...routes].filter(([, r]) => poseAt(r.route, r.route.plannedAt)).map(([ship, r]) => [ship, r.route])),
  };
}

module.exports = { createRouteKeeper };
