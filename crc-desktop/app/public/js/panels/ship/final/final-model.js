'use strict';

// FINAL: where each jet on the final bearing is against the glidepath, and what the controller says of the one that is followed (CV NATOPS
// 6.4.7.8). Pure; all of it is measured, nothing here is decided.
//   createPast()                      keeps where the jets were: note(look), of(id) -> [{ nm, ft, deg, m }]
//   jetsOnFinal(look, past)           [{ id, side, type, approach, nm, ft, deg, elDeg, isHigh, isWide, trail }], the nearest first
//   followed(jets, { lane, picked })  the picked one of this approach, else its nearest; one without an approach is in both
//   headingsOf(jet, look)             { now, hold } magnetic: its own, and the one that holds the final bearing in this wind
//   lampOf(look)                      the lamp that is lit

import { FT_PER_NM } from '../../par/par-model.js';

export const FAR_NM = 10, BALL_NM = 0.75, SLOPE_DEG = 3.5, LEVEL_FT = 1200;
export const TOLERANCE = Object.freeze({ high: 1, low: 0.5, az: 1 });
const HOOK_FT = 60, M_PER_NM = 1852, RAD = Math.PI / 180;
const WATCHED_NM = 8, WIDEST_DEG = 12, STEP_NM = 0.1, KEPT = 14;

const slopeFt = (nm, off = 0) => HOOK_FT + nm * FT_PER_NM * Math.tan((SLOPE_DEG + off) * RAD);
export const TIP_NM = (LEVEL_FT - HOOK_FT) / (FT_PER_NM * Math.tan(SLOPE_DEG * RAD));
/** The height wanted so far out: level at 1,200 ft, then down the glidepath; `off` degrees for a tolerance line. */
export const wantedFt = (nm, off = 0) => (off ? slopeFt(Math.min(nm, TIP_NM), off) : Math.min(LEVEL_FT, slopeFt(nm)));

const placeOf = ({ behindNm, altFt, acrossM }) => ({ nm: Math.max(0, behindNm), ft: altFt, m: acrossM, deg: Math.atan2(acrossM / M_PER_NM, Math.max(0.01, behindNm)) / RAD });
const isOnFinal = ({ seen, facts }) => seen !== null && (seen.phase === 'FINAL' || facts.recovery.state === 'COMMENCED') && seen.behindNm > 0 && seen.behindNm <= FAR_NM && Math.abs(placeOf(seen).deg) <= WIDEST_DEG;

export function createPast() {
  const past = new Map();
  return {
    note(look) {
      const on = look.aircraft.filter(isOnFinal), ids = new Set(on.map(a => a.id));
      for (const id of past.keys()) if (!ids.has(id)) past.delete(id);
      for (const a of on) {
        const now = placeOf(a.seen), before = past.get(a.id)?.at(-1);
        if (!before || before.nm < now.nm - 0.5) past.set(a.id, [now]); // it goes round again
        else if (before.nm - now.nm >= STEP_NM) past.set(a.id, [...past.get(a.id), now].slice(-KEPT));
      }
    },
    of: (id) => past.get(id) ?? [],
  };
}

export function jetsOnFinal(look, past) {
  return look.aircraft.filter(isOnFinal).map((a) => {
    const at = placeOf(a.seen), isWatched = at.nm > BALL_NM && at.nm <= WATCHED_NM;
    return { ...at, id: a.id, side: a.side ?? '?', type: a.type, approach: a.facts.recovery.values.approach, seen: a.seen, elDeg: Math.atan2(at.ft - wantedFt(at.nm), Math.max(0.01, at.nm) * FT_PER_NM) / RAD,
      isHigh: isWatched && (at.ft > wantedFt(at.nm, TOLERANCE.high) || at.ft < wantedFt(at.nm, -TOLERANCE.low)), isWide: isWatched && Math.abs(at.deg) > TOLERANCE.az, trail: past.of(a.id) };
  }).sort((a, b) => a.nm - b.nm);
}

export const isOf = (lane) => (jet) => jet.approach === null || jet.approach === lane;
export function followed(jets, { lane, picked }) {
  const mine = jets.filter(isOf(lane));
  return mine.find(j => j.id === picked) ?? mine[0] ?? null;
}

const compass = (deg) => ((deg % 360) + 360) % 360;
/** Its way across the bearing since a few looks ago, in degrees of its own. */
function driftOf(trail) {
  const [a, b] = [trail.at(-3) ?? trail[0], trail.at(-1)], ahead = a && b ? a.nm - b.nm : 0;
  return ahead > 0.05 ? Math.atan2((b.m - a.m) / M_PER_NM, ahead) / RAD : 0;
}
export function headingsOf(jet, look) {
  const { at, overDeck, deckDeg } = look.picture;
  if (!jet || !at || !overDeck) return null;
  const hold = at.magneticDeg - deckDeg + Math.asin(Math.max(-1, Math.min(1, overDeck.acrossKt / Math.max(60, jet.seen.relKt + overDeck.alongKt)))) / RAD;
  return { hold: compass(hold), now: compass(hold + driftOf(jet.trail)) };
}

export function lampOf(look) {
  if (look.picture.motion?.state === 'TURNING') return 'TURN';
  const { state } = look.facts.landingArea;
  return state === 'CLOSED' && look.catapults.some(c => c.state === 'LAUNCHING') ? 'LAUNCH' : state;
}
