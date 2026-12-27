'use strict';

// The way an aircraft is about to fly, as points: fly.js's own flight of it, run ahead. DCS flies the leg between two points and
// climbs as steeply as the next one asks (the trial, docs/adr/0197), so there is a point wherever a turn, a climb or a change of
// speed begins and ends, more of them inside a turn and a climb, and one every few minutes on a straight leg. An approach's arc
// (docs/adr/0216) turns too slowly to be a turn; its points stand closer, so that the straight legs between them stay on it. Pure.

const { follow } = require('./fly.js');

const STEP_S = 2;
const FIRST_S = 10;       // DCS is past anything nearer by the time it has the points
const LOOK_S = 20 * 60;
const MOST_POINTS = 90;
const TURN_DEG = 9;       // between two points of a turn. An F-16 in DCS banks 25 to 33 degrees where they are 10 to 15 apart; closer or much farther, it snaps to 50 and more (2026-12-27)
const ARC_DEG = 8;        // between two points of an arc: a leg cuts it by 0.04 NM at 15 NM
const CLIMB_S = 30;       // between two points of a climb
const LEG_S = 5 * 60;
const TURNING_DEG = 0.8;  // a step that turns more is part of a turn

const turnBetween = (a, b) => Math.abs(((b - a + 540) % 360) - 180);

/** What the aircraft does in a step: a point stands where it changes. */
const doing = (from, to) => [turnBetween(from.course, to.course) > TURNING_DEG, Math.sign(to.levelFt - from.levelFt), Math.sign(to.kt - from.kt)].join();

/**
 * @param {object} ac fly.js's Aircraft @param {object} facts its flight's @param {object} env fly.js's
 * @returns {{ points: { s, lat, lon, levelFt, kt }[], untilS: number, over: { s, flown }[] }} `s` seconds from now; `untilS`
 *   where the points end; `over` what it has flown over from when on
 */
function lookAhead(ac, facts, env) {
  const points = [];
  const over = [];
  let at = { ...ac, course: ac.course ?? ac.hdg };
  let now = null;
  let wasTurning = false;
  let last = { s: 0, course: at.course };
  let s = 0;
  const put = (place) => {
    last = { s, course: place.course };
    points.push({ s, lat: place.lat, lon: place.lon, levelFt: place.levelFt, kt: place.kt });
  };
  while (s < LOOK_S && points.length < MOST_POINTS) {
    const next = follow(at, facts, env, STEP_S);
    const [turning, climbing] = [turnBetween(at.course, next.course) > TURNING_DEG, next.levelFt !== at.levelFt];
    const then = doing(at, next);
    const isInTurn = turning && wasTurning; // a point more there, close to the last, is one sharp corner to DCS
    const changes = now !== null && then !== now && !isInTurn;
    const turned = turnBetween(last.course, at.course);
    const due = changes || s - last.s >= LEG_S || (climbing && !isInTurn && s - last.s >= CLIMB_S) || turned >= (turning ? TURN_DEG : ARC_DEG);
    if (s >= FIRST_S && (points.length === 0 || due)) put(at);
    now = then;
    wasTurning = turning;
    if (next.flown !== at.flown) over.push({ s, flown: next.flown });
    at = next;
    s += STEP_S;
  }
  put(at);
  return { points, untilS: s, over };
}

module.exports = { lookAhead };
