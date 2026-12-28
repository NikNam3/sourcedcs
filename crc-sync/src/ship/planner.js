'use strict';

// The planner: BRIDGE sets the windows, the ship follows (design §5; state page machines W and H; ADR 0228). Pure. It is
// asked again after every change of a window or the wind and whenever she is off her route, always from where she really is, and
// it keeps nothing: what the next plan must know of this one goes through route-reads.js `carryOn`.
//
//   Route { plannedAt, middle, axisDeg, readyDeg, segments, legs, windows, trouble }   plain JSON, mission time in ms, true degrees
//     segments   { kind: 'S'|'R'|'L', fromAt, toAt, from: { lat, lon, courseDeg }, nm, kt, leg, isDeckLeg }, without a gap. A part that
//                `isDeckLeg` is straight, steadyMin before its first window and to the end of its last, or under a jet that holds her
//     legs       { courseDeg, finalDeg, kt, alongKt, crossKt, startAt, steadyAt, closeAt, mustTurnAt, start, lands, windows }
//                `mustTurnAt`: so long the leg could go on. `alongKt` and `crossKt` are the wind down and across the landing area
//     windows    by id: { startAt, endAt, lateMin, cutMin, leg }, or { reason } for one that gets no deck: NO_COURSE, no course gives
//                the wind; NO_WAY, no leg fits
//     trouble    null, or { reason, edgeMin }: EDGE, a jet holds her and she runs out of area; NO_WAY, she has no track at all and
//                keeps course and speed. `edgeMin` until she leaves her sea (state page H4)
//     axisDeg    the course the escorts stood for when it was planned; readyDeg the one they wait on when no window is left
// She never turns while a window runs or a jet holds her. Nothing here says who may land: `lateMin` and `cutMin` are answers.

const { norm } = require('../flight-runtime/nav.js');
const { LIMITS, MINUTE_MS } = require('../flight/ship/limits.js');
const { SHIP } = require('./tuning.js');
const { step, minutesOf } = require('./track.js');
const { coursesIntoWind, deckWind } = require('./wind-course.js');
const { chooseLeg, roomMin, edgeMin, goodStarts } = require('./leg.js');
const { slotsOf, openTimes, takeGroup } = require('./schedule.js');
const { lapsFrom } = require('./idle.js');

const BACK_MIN = Object.freeze({ least: 10, unknown: 45 }); // to a good start for the next window (local)
const wholeLate = (min) => (min < 0.5 ? 0 : Math.ceil(min));

/** The track as it grows: where it has come to, and when. */
function createTrack(pose, now, plane) {
  const segments = [];
  const track = {
    pose, t: 0, segments,
    at: (min) => Math.round(now + min * MINUTE_MS),
    place: ({ x, y }) => plane.toLatLon({ x, y }),
    put(kind, nm, kt, leg, isDeckLeg = false) {
      if (!(nm > 0)) return;
      const to = track.t + minutesOf(nm, kt);
      const from = { ...track.place(track.pose), courseDeg: track.pose.h };
      segments.push({ kind, fromAt: track.at(track.t), toAt: track.at(to), from, nm, kt, leg, isDeckLeg });
      track.pose = step(track.pose, kind, nm);
      track.t = to;
    },
  };
  return track;
}

/** The leg a locked window was promised: the same course, and the same start too where that costs no time. She has sailed on since: with that point a little
 *  too near she would sail a whole circle to it. */
function legKept(q, start) {
  const same = chooseLeg({ ...q, mayCut: false, start });
  if (same && wholeLate(same.lateMin) === 0) return same;
  const near = chooseLeg(q);
  return same && (!near || same.lateMin <= near.lateMin) ? same : near;
}

/**
 * @param {object} q
 * @param {number} q.now mission time, ms
 * @param {{ lat, lon, headingDeg, kt }|null} q.ship the lookup shipPosition's
 * @param {Array} q.windows the air plan's, as they are (flight/ship/windows.js)
 * @param {Wind|null} q.wind wind-course.js's @param {number} q.minWindKt PRIFLY's least wind; a leg already sailed keeps its own
 * @param {number} q.deckDeg @param {Chart|null} q.chart sea-chart.js's
 * @param {boolean} [q.isHeld] a jet is on its way down to her (flight/ship/reads.js holdsShip)
 * @param {object|null} [q.run] @param {object|null} [q.kept] @param {number|null} [q.axisDeg] carryOn's, of the route she is on
 * @returns {Route|null} null while the wind, the ship or her sea is unknown: she keeps the route she has
 */
function planRoute({ now, ship, windows, wind, minWindKt, deckDeg, chart, isHeld = false, run = null, kept = null, axisDeg = null }) {
  if (!ship || !wind || !chart) return null;
  const courses = coursesIntoWind(wind, { deckDeg, minWindKt });
  const starts = courses.length ? goodStarts(chart, courses, deckDeg) : [];
  const here = { ...chart.plane.toXY(ship), h: norm(run ? run.courseDeg : ship.headingDeg) };
  const track = createTrack(here, now, chart.plane);
  const legs = [];
  const answers = {};
  let trouble = null;
  const queue = slotsOf(windows, now);

  /** Books a leg that is sailed from `startMin` to `closeMin`, and the windows on it. */
  function book({ courseDeg, kt }, { startMin, steadyMin, closeMin, times, start }) {
    const isLanding = times.some(x => x.slot.lands);
    const over = deckWind({ courseDeg, kt }, wind, deckDeg);
    for (const { slot, from, to } of times) {
      const end = Math.max(from, Math.min(to, closeMin));
      const lateMin = slot.isOn ? 0 : wholeLate(from - slot.at);
      answers[slot.id] = { startAt: track.at(from), endAt: track.at(end), lateMin, cutMin: wholeLate(to - end), leg: legs.length };
    }
    track.put('S', kt * (closeMin - track.t) / 60, kt, legs.length, true);
    const mustTurnAt = track.at(closeMin + roomMin(chart, track.pose, kt, { lands: isLanding, deckDeg }));
    legs.push({
      courseDeg, finalDeg: norm(courseDeg - deckDeg), kt, alongKt: over.alongKt, crossKt: over.crossKt,
      startAt: track.at(startMin), steadyAt: track.at(steadyMin), closeAt: track.at(closeMin), mustTurnAt,
      start, lands: isLanding, windows: times.map(x => x.slot.id),
    });
  }

  /** She is on a leg already: it goes on for the windows that still fit it, and under a jet on its way down as long as it takes. */
  function sailOn() {
    const min = (at) => (at - now) / MINUTE_MS;
    const roomFor = { false: roomMin(chart, here, run.kt, { lands: false, deckDeg }), true: roomMin(chart, here, run.kt, { lands: true, deckDeg }) };
    const planned = min(run.closeAt); // it was clear so far when it was planned
    const times = [];
    let close = 0;
    let last = Infinity;
    while (queue.length) {
      const slot = queue[0];
      const free = times.length ? times.at(-1).to + LIMITS.gapMin : Math.max(0, min(run.steadyAt));
      const from = slot.isOn ? slot.at : Math.max(slot.at, free);
      const to = Math.max(from + slot.len, slot.isOn && isHeld ? SHIP.heldMin : -Infinity);
      const limit = Math.min(last, Math.max(roomFor[slot.lands], !slot.lands || run.lands ? planned : 0));
      if (!slot.isOn && (from - close >= SHIP.shareMin || to > limit)) break;
      times.push({ slot, from, to });
      last = limit;
      close = Math.max(close, slot.isOn && isHeld ? to : Math.min(to, limit));
      queue.shift();
    }
    if (times.length) book(run, { startMin: min(run.startAt), steadyMin: min(run.steadyAt), closeMin: close, times, start: run.start });
  }

  /** The next leg: the windows at the front of the queue that fit on one, and the way there. */
  function sailToNext() {
    const first = Math.max(queue[0].at, track.t + SHIP.steadyMin);
    const group = takeGroup(queue, first);
    const fixed = legs.length === 0 && kept && group.some(s => s.isLocked && kept.windows.includes(s.id)) ? kept : null;
    let leg = null;
    for (;;) {
      const mins = SHIP.steadyMin + openTimes(group, first).at(-1).to - first;
      const q = {
        chart, from: track.pose, availMin: first - SHIP.steadyMin - track.t, mins, lands: group.some(s => s.lands), deckDeg, courses, starts,
        axisDeg: legs.at(-1)?.courseDeg ?? axisDeg, mayCut: group.length === 1,
        backMin: queue.length ? Math.max(BACK_MIN.least, queue[0].at - first - mins) : BACK_MIN.unknown,
      };
      const onCourse = fixed && { ...q, courses: [{ courseDeg: fixed.courseDeg, kt: fixed.kt, cost: 0 }] };
      leg = fixed ? legKept(onCourse, chart.plane.toXY(fixed.start)) : chooseLeg(q);
      if (leg || group.length === 1) break;
      queue.unshift(group.pop());
    }
    if (!leg) { answers[group[0].id] = { reason: 'NO_WAY' }; return; }
    for (const [kind, nm, kt] of leg.parts) track.put(kind, nm, kt, legs.length);
    const startMin = track.t;
    const times = openTimes(group, Math.max(first, startMin + SHIP.steadyMin));
    const closeMin = Math.min(times.at(-1).to, startMin + leg.mins);
    book(leg.course, { startMin, steadyMin: startMin + SHIP.steadyMin, closeMin, times, start: track.place(leg.start) });
  }

  /** Laps until `untilMin`; false when she has no room for one. */
  function lap(untilMin) {
    const laps = lapsFrom(chart, track.pose, wind.fromDeg);
    if (!laps) return false;
    for (const [kind, nm, kt] of laps.way) track.put(kind, nm, kt, legs.length);
    while (track.t < untilMin) for (const [kind, nm, kt] of laps.lap) if (track.t < untilMin) track.put(kind, nm, kt, legs.length);
    return true;
  }

  if (run) sailOn();
  if (isHeld) {
    if (!track.segments.length) track.put('S', ship.kt * SHIP.heldMin / 60, ship.kt, 0, true);
    const left = edgeMin(chart, here, ship.kt);
    if (left < SHIP.alarmEdgeMin) trouble = { reason: 'EDGE', edgeMin: left };
  }
  if (!courses.length) for (const slot of queue.splice(0)) answers[slot.id] = { reason: 'NO_COURSE' };
  while (queue.length) {
    if (queue[0].at - track.t > SHIP.idleBeforeMin) lap(queue[0].at - SHIP.leaveIdleMin);
    sailToNext();
  }
  if (!lap(track.t + SHIP.idleAfterMin) && track.segments.length === 0) {
    trouble = { reason: 'NO_WAY', edgeMin: edgeMin(chart, here, ship.kt) };
    const kt = Math.max(ship.kt, SHIP.steerageKt);
    track.put('S', kt * SHIP.idleAfterMin / 60, kt, 0);
  }
  const readyDeg = courses[0]?.courseDeg ?? null;
  return { plannedAt: now, middle: chart.middle, axisDeg, readyDeg, segments: track.segments, legs, windows: answers, trouble };
}

module.exports = { planRoute };
