'use strict';

// The way an aircraft is about to fly, as points: fly.js's own flight of it, run ahead. DCS flies the leg between two points and
// climbs as steeply as the next one asks (the trial, docs/adr/0197), so there is a point wherever a turn, a climb or a change of
// speed begins and ends, more of them inside a turn and a climb, and one every few minutes on a straight leg. An approach's arc
// (docs/adr/0216) turns too slowly to be a turn; its points stand closer, so that the straight legs between them stay on it. Pure.

const { follow } = require('./fly.js');

const STEP_S = 1;
const FIRST_S = 10;       // DCS is past anything nearer by the time it has the points
const LOOK_S = 20 * 60;
const MOST_POINTS = 90;
const TURN_S = 8;         // between two points of a turn, all alike. An F-16 in DCS banks 41 degrees at most so, 36 in most turns; closer, farther apart or where
                          // one leg is shorter than the last it snaps to 57 (2026-12-27)
const ARC_DEG = 8;        // between two points of an arc: a leg cuts it by 0.04 NM at 15 NM
const CLIMB_S = 30;       // between two points of a climb
const LEG_S = 5 * 60;
const TURNING_DEG = 0.4;  // a second that turns more is part of a turn
const APART_S = 8;        // no other point so near to a turn

const turnBetween = (a, b) => Math.abs(((b - a + 540) % 360) - 180);

/** What the aircraft does in a step: a point stands where it changes. */
const doing = (from, to) => [turnBetween(from.course, to.course) > TURNING_DEG, Math.sign(to.levelFt - from.levelFt), Math.sign(to.kt - from.kt)].join();

/** The place at `deg` of a turn, `turned` what it has turned at each of its places. */
function placeAt(bend, turned, deg) {
  const i = Math.max(1, turned.findIndex(d => d >= deg));
  const [a, b] = [bend[i - 1], bend[i]];
  const part = turned[i] > turned[i - 1] ? Math.min(1, (deg - turned[i - 1]) / (turned[i] - turned[i - 1])) : 1;
  const mix = (key) => a.at[key] + (b.at[key] - a.at[key]) * part;
  return { s: a.s + (b.s - a.s) * part, at: { ...b.at, lat: mix('lat'), lon: mix('lon'), levelFt: mix('levelFt'), kt: mix('kt') } };
}

/** The first and the last place of a turn, and those between that part it evenly, about TURN_S each. */
function evenly(bend) {
  const turned = [0];
  for (let i = 1; i < bend.length; i += 1) turned.push(turned[i - 1] + turnBetween(bend[i - 1].at.course, bend[i].at.course));
  const whole = turned.at(-1);
  const parts = Math.max(1, Math.round((bend.at(-1).s - bend[0].s) / TURN_S));
  return [bend[0], ...Array.from({ length: parts - 1 }, (_v, k) => placeAt(bend, turned, whole * (k + 1) / parts)), bend.at(-1)];
}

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
  let last = { s: 0, course: at.course };
  let bend = null;           // the places of the turn it is in
  let bentAt = -Infinity;    // when the last one ended
  let s = 0;
  const put = (place, atS = s) => {
    last = { s: atS, course: place.course };
    points.push({ s: atS, lat: place.lat, lon: place.lon, levelFt: place.levelFt, kt: place.kt });
  };
  function putTurn() {
    while (points.length && points.at(-1).s > Math.max(bentAt, bend[0].s - APART_S)) points.pop();
    for (const b of evenly(bend)) put(b.at, b.s);
    [bentAt, bend] = [s, null];
  }
  while (s < LOOK_S && points.length < MOST_POINTS) {
    const next = follow(at, facts, env, STEP_S);
    const [turning, climbing] = [turnBetween(at.course, next.course) > TURNING_DEG, next.levelFt !== at.levelFt];
    const then = doing(at, next);
    if (s >= FIRST_S && turning) (bend ??= []).push({ s, at });
    else if (bend) { bend.push({ s, at }); putTurn(); } else {
      const due = (now !== null && then !== now) || s - last.s >= LEG_S || (climbing && s - last.s >= CLIMB_S) || turnBetween(last.course, at.course) >= ARC_DEG;
      if (s >= FIRST_S && (points.length === 0 || (due && s - bentAt >= APART_S))) put(at);
    }
    now = then;
    if (next.flown !== at.flown) over.push({ s, flown: next.flown });
    at = next;
    s += STEP_S;
  }
  if (bend) putTurn();
  put(at);
  return { points, untilS: s, over };
}

module.exports = { lookAhead };
