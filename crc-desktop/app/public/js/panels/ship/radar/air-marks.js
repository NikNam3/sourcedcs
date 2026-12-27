'use strict';

// The yellow lines on the ship's air radar: what a Position works with, as places by bearing (true) and miles from her. Places are CV NATOPS'. Pure.
//   marksOf(kind, look, toTrue) -> { toward, rays: [[deg, from, to]], arcs: [[nm, from, to]], ticks: [[deg, nm, name]], loops: [{ dx, dy }][],
//                                    gaps: [{ deg, nm, text, isTight }], ghosts: [{ deg, nm, name }] }     `toward` the bearing worked on, or null

import { recoveryCase } from '../prifly/prifly-model.js';
import { wayOf } from './sea-plane.js';

const NONE = Object.freeze({ toward: null, rays: [], arcs: [], ticks: [], loops: [], gaps: [], ghosts: [] });
const EDGE_NM = 200;
const LOWEST = 6, BEHIND = 15;             // the lowest holds at angels 6, each at its angels and 15 NM (6.4.1)
const IDENTIFIED_NM = 50, OVERHEAD_NM = 5;
const DOWN_NM = [3, 8, 10, 12];            // 12 the arc for one not on the final bearing yet (6.4.7.3), 8 landing configuration (6.4.7.2)
const ARC_NM = 12, ARC_DEG = 30;
const TURN_NM = 1.1, TURNS_AT = 4;         // the bolter pattern (6.4.8)
const OUT_NM = 10;

/** The bolter pattern: up along the final bearing, 2.2 NM abeam down, back at 4 NM. */
function bolterLoop(finalDeg) {
  const half = (ahead, from) => Array.from({ length: 17 }, (_, i) => { const a = (from + i * 11.25) * Math.PI / 180; return [-TURN_NM + TURN_NM * Math.cos(a), ahead + TURN_NM * Math.sin(a)]; });
  return [[0, 0.5], ...half(TURNS_AT, 0), ...half(-TURNS_AT, 180)].map(([right, ahead]) => { const [a, b] = [wayOf(finalDeg, ahead), wayOf(finalDeg + 90, right)]; return { dx: a.dx + b.dx, dy: a.dy + b.dy }; });
}

const MAKE = {
  MARSHAL({ numbers, picture, aircraft }, flyingCase, toTrue) {
    if (flyingCase === 1) return { ...NONE, arcs: [[OVERHEAD_NM, 0, 360]] };
    const arcs = [[IDENTIFIED_NM, 0, 360]];
    if (numbers.marshalDeg === null) return { ...NONE, arcs };
    const deg = toTrue(numbers.marshalDeg), holds = aircraft.map(a => picture.marshalDme[a.id]).filter(Boolean).sort((a, b) => a - b), at = holds.length ? [...new Set(holds)] : [LOWEST + BEHIND];
    return { ...NONE, toward: deg, arcs, rays: [[deg, LOWEST + BEHIND, Math.max(LOWEST + BEHIND + 10, at.at(-1) + 1)]], ticks: at.map(nm => [deg, nm, nm - BEHIND]) };
  },
  APPROACH({ numbers, picture, aircraft }, flyingCase, toTrue) {
    if (flyingCase === 1 || numbers.finalDeg === null) return NONE;
    const final = toTrue(numbers.finalDeg), deg = final + 180;
    return { toward: deg, rays: [[deg, 0.5, 22]], arcs: [[ARC_NM, deg - ARC_DEG, deg + ARC_DEG]], ticks: DOWN_NM.map(nm => [deg, nm, nm]), loops: flyingCase === 3 ? [bolterLoop(final)] : [],
      gaps: picture.gaps.map(g => ({ deg, nm: g.atNm, text: g.nm.toFixed(1), isTight: g.isTight })), ghosts: Object.entries(picture.rejoin).map(([id, nm]) => ({ deg, nm, name: aircraft.find(a => a.id === id)?.side ?? '?' })) };
  },
  DEPARTURE({ numbers, facts }, flyingCase, toTrue) {
    const { departureDeg } = facts.shipNumbers.values, course = numbers.brcDeg;
    const out = departureDeg === null ? null : toTrue(departureDeg);
    if (course === null) return { ...NONE, toward: out, rays: out === null ? [] : [[out, OUT_NM, EDGE_NM]] };
    const ahead = toTrue(course), turn = out === null ? 0 : ((out - ahead + 540) % 360) - 180;
    return { ...NONE, toward: out, rays: [[ahead, 0.5, out === null ? OUT_NM : 7], ...(out === null ? [] : [[out, OUT_NM, EDGE_NM]])], arcs: out === null ? [] : [[OUT_NM, Math.min(ahead, ahead + turn), Math.max(ahead, ahead + turn)]] };
  },
};
export const marksOf = (kind, look, toTrue) => MAKE[kind](look, recoveryCase(look), toTrue);
