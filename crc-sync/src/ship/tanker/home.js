'use strict';

// The recovery tanker's way home in Case II and III (docs/adr/0225): downwind, a left turn and level on the final, where DCS takes it over for the landing alone.
// Told sooner it would first fly to a marshal of its own, 21 miles out. CV NATOPS 5.10.4: 1,200 ft, level in the turn, through 6 NM on the final. Pure.
//   homeWay({ from, now, frameAt, deckDeg, kt? }) -> Way | null    `frameAt` flown/frames.js's, `deckDeg` how far her landing area points left of her bow;
//                                                                  `goal` the place on the final from which it may be handed over
//   isOnFinal({ place, frame, deckDeg }) -> boolean                it is there, whatever way brought it
//   hasPassed({ place, frame, deckDeg }) -> boolean                it was to land and is ahead of her: a bolter or a wave-off

const { angleDiff } = require('../../flight-runtime/nav.js');
const { planeAt } = require('../plane.js');
const { placing, stepOn } = require('../flown/round-ship.js');
const { meeting } = require('./pattern.js');
const { TANKER } = require('./tuning.js');

const { fromNm, toNm, handNm, offNm, offDeg, passedNm } = TANKER.final;
const TURNS = TANKER.joinTurnsNm;
const LEGS = 2;
const LEG_SEC = (fromNm - toNm) / LEGS / TANKER.kt * 3600;
const RAD = Math.PI / 180;

const FINAL = Object.freeze({ nm: Infinity, at: (s) => ({ aheadNm: s - fromNm, rightNm: 0 }) });

function homeWay({ from, now, frameAt, deckDeg, kt = TANKER.kt }) {
  const plane = planeAt(from);
  const onto = (at) => { const f = frameAt(at); return f && { ...f, courseDeg: f.courseDeg - deckDeg }; };
  const place = placing(FINAL, onto, plane);
  const met = TURNS.map(r => meeting({ from: { x: 0, y: 0, h: from.courseDeg }, now, place, s: 0, r, kt })).filter(Boolean).sort((a, b) => a.at - b.at)[0];
  if (!met) return null;
  const points = [...met.points];
  let on = { s: met.s, p: place(met.at, met.s) };
  for (let i = 1; i <= LEGS && on?.p; i++) { // down the final, as she sails on
    on = stepOn(place, met.at + (i - 1) * LEG_SEC * 1000, on.s, on.p, kt, LEG_SEC);
    if (on) points.push({ ...on.p, at: met.at + i * LEG_SEC * 1000 });
  }
  if (points.length === met.points.length) return null;
  const placed = points.map(({ x, y, at }) => ({ ...plane.toLatLon({ x, y }), at, kt }));
  return { kind: 'HOME', points: [{ lat: from.lat, lon: from.lon, at: now, kt }, ...placed], goal: met.points.length };
}

/** From her, along the final and across it: { asternNm, rightNm, turnedDeg }. */
function onFinal({ place, frame, deckDeg }) {
  const { x, y } = planeAt(frame).toXY(place);
  const final = (frame.courseDeg - deckDeg) * RAD;
  return {
    asternNm: -(x * Math.sin(final) + y * Math.cos(final)), rightNm: x * Math.cos(final) - y * Math.sin(final), turnedDeg: angleDiff(place.courseDeg, frame.courseDeg - deckDeg),
  };
}

function isOnFinal(q) {
  const { asternNm, rightNm, turnedDeg } = onFinal(q);
  return asternNm <= handNm && asternNm >= toNm && Math.abs(rightNm) <= offNm && turnedDeg <= offDeg;
}

function hasPassed(q) {
  const { asternNm, rightNm } = onFinal(q);
  return -asternNm >= passedNm && -asternNm <= handNm && Math.abs(rightNm) <= handNm;
}

module.exports = { homeWay, isOnFinal, hasPassed };
