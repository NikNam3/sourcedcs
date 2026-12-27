'use strict';

// The tanker in the air: whether an order is due, and which (docs/adr/0225; the rules are measured, design §5). It decides only; the ways are ship/tanker/'s,
// and index.js sends. Few orders: a way is 25 minutes long, and a new one throws a jet off the hose.
//   nextOrder(slot, s) -> { way } | { kt } | null
//     slot   what is remembered of it (slots.js): the way it has and since when. `pastHawk` is written here
//     s      { place: { lat, lon, courseDeg, kt }, frameAt, altFt, tankings: those of its flight, deckAt(flightId): when that jet is at the deck or null, now }
//   planOf(s) -> what a way depends on, to see later that it has changed
// A pattern: CIRCLE while nobody is sent to it, RACETRACK as soon as somebody is: it has to be flown before the jet connects.
// A hawk: the way to the jet's 2 o'clock; then only its speed is changed, and a new way when it is off or would have to hurry. Once it was there the
// jet joins on it as it flies on. A jet that does not come down any more is met on the racetrack.

const { haversineM } = require('../../../geo.js');
const { angleDiff } = require('../../nav.js');
const { MINUTE_MS } = require('../../../flight/ship/limits.js');
const { offWay } = require('../../../ship/tanker/way.js');
const { patternWay } = require('../../../ship/tanker/pattern.js');
const { goalOf, hawkWay } = require('../../../ship/tanker/hawk.js');
const { TANKER } = require('../../../ship/tanker/tuning.js');

const SEC = 1000;
const M_PER_NM = 1852;
const PATTERN = Object.freeze({ offNm: 0.5, lateSec: 90, againMs: 2 * MINUTE_MS, endsMs: 5 * MINUTE_MS, movedNm: 0.5, movedDeg: 10 });
const HAWK = Object.freeze({ offNm: 0.3, leftMs: 90 * SEC, againMs: 30 * SEC, tryMs: 10 * SEC, speedEveryMs: 15 * SEC, speedLeftMs: 20 * SEC, minKt: 210, maxKt: 265, spareKt: 2, stepKt: 4 });
const LOOKS_MIN = Object.freeze([5, 10, 15, 20]);

const nmBetween = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) / M_PER_NM;

const planOf = ({ frameAt, altFt, now }) => ({ altFt, frames: LOOKS_MIN.map(min => ({ at: now + min * MINUTE_MS, frame: frameAt(now + min * MINUTE_MS) })).filter(l => l.frame) });

/** The ship will be elsewhere than the way takes her to be, or it is to fly at another altitude. */
function hasChanged(plan, { frameAt, altFt, now }) {
  return plan.altFt !== altFt || plan.frames.some(({ at, frame }) => {
    const is = at > now ? frameAt(at) : null;
    return is !== null && (nmBetween(is, frame) > PATTERN.movedNm || angleDiff(is.courseDeg, frame.courseDeg) > PATTERN.movedDeg);
  });
}

function patternOrder(slot, s, kind) {
  const { way } = slot;
  const isIts = way?.kind === kind || (way?.kind === 'HAWK' && kind === 'RACETRACK' && s.now >= way.points[way.goal].at);
  if (isIts) {
    if (way.kind === 'HAWK' && slot.speedKt !== null && slot.speedKt !== TANKER.hawk.beyondKt) return { kt: TANKER.hawk.beyondKt };
    if (s.now - slot.wayAt < PATTERN.againMs) return null;
    const { offNm, lateSec } = offWay(way, s.place, s.now);
    const isOn = offNm <= PATTERN.offNm && Math.abs(lateSec) <= PATTERN.lateSec && way.points.at(-1).at - s.now > PATTERN.endsMs;
    if (isOn && !hasChanged(slot.plan, s)) return null;
  }
  const next = patternWay({ kind, from: s.place, now: s.now, frameAt: s.frameAt });
  return next && { way: next };
}

/** On its way to the goal: undefined when no way gets it there. */
function hawkOrder(slot, s, deckAt) {
  const frame = s.frameAt(deckAt);
  if (!frame) return undefined;
  const goal = goalOf(frame, deckAt);
  const plan = () => { const way = hawkWay({ from: s.place, goal, now: s.now, frameAt: s.frameAt }); return way && { way }; };
  if (slot.way === null) return plan() ?? undefined;
  const leftMs = deckAt - s.now;
  const { offNm, leftNm } = offWay(slot.way, s.place, s.now);
  const needKt = leftNm / leftMs * 3600 * SEC;
  const isOff = offNm > HAWK.offNm || nmBetween(goal, slot.way.points[slot.way.goal]) > HAWK.offNm || needKt < HAWK.minKt + HAWK.spareKt || needKt > HAWK.maxKt - HAWK.spareKt;
  const again = isOff && leftMs > HAWK.leftMs && s.now - slot.wayAt > HAWK.againMs ? plan() : null;
  if (again) return again;
  const kt = Math.round(Math.max(HAWK.minKt, Math.min(HAWK.maxKt, needKt)));
  const flies = slot.speedKt ?? slot.way.points[0].kt;
  return leftMs > HAWK.speedLeftMs && s.now - Math.max(slot.speedAt, slot.wayAt) >= HAWK.speedEveryMs && Math.abs(kt - flies) > HAWK.stepKt ? { kt } : null;
}

function nextOrder(slot, s) {
  const hawked = s.tankings.find(r => r.state === 'HAWKED') ?? null;
  if (!hawked) slot.pastHawk = null;
  if (hawked && slot.pastHawk?.id !== hawked.id) slot.pastHawk = { id: hawked.id, isPast: false, triedAt: -Infinity };
  const hawk = slot.pastHawk;
  if (hawk && !hawk.isPast) {
    const isPlanned = slot.way?.tanking === hawked.id;
    const deckAt = s.deckAt(hawked.parties.find(p => p.role === 'receiver').flightId);
    if (deckAt === null || deckAt <= s.now || (isPlanned && s.now >= slot.way.points[slot.way.goal].at)) hawk.isPast = true;
    else if (isPlanned || s.now - hawk.triedAt >= HAWK.tryMs) {
      hawk.triedAt = s.now;
      const order = hawkOrder(isPlanned ? slot : { ...slot, way: null }, s, deckAt);
      if (order !== undefined) return order?.way ? { way: { ...order.way, tanking: hawked.id } } : order;
    }
  }
  return patternOrder(slot, s, s.tankings.length > 0 ? 'RACETRACK' : 'CIRCLE');
}

module.exports = { nextOrder, planOf };
