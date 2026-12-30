'use strict';

// The tanker on its way home (docs/adr/0225), from the moment it is to go until DCS has the order to land it. Case I DCS flies well by itself. In Case II
// and III it is flown onto the final (ship/tanker/home.js) and told to land there. DCS has a Case of its own, by its weather: in I it goes on to the initial and
// the break, in II and III it would fly to a marshal 21 miles out first, unless its approach is begun at once.
//   use(hook)               src/ground/hook.js, once it is there; without it DCS brings it home its own way
//   next(slot, s) -> { land: true } | { way } | null     s: pilot.js's, with `deckDeg` and `flyingCase`, the controllers'; `way` is flown at TANKER.final.ft
//   again(slot, s) -> boolean                            it did not trap: round again. In Case I DCS flies the pattern itself
//   landed(slot, ids, deck) it was told to land: { id, shipId } as DCS answered. In every Case the hook holds it on the line to the wires (deck: the facility
//                           file's, `landingAreaDeg` and `shape`); on the final in Case II and III the approach is set, again until it is
// slot.homing { recoveryCase: undefined while it is asked for, askedAt, since, isInLine: told to land on the final }; null before it goes home

const { homeWay, isOnFinal, hasPassed } = require('../../../ship/tanker/home.js');
const { TANKER } = require('../../../ship/tanker/tuning.js');
const { holds } = require('../flown/keep-way.js');

const SEC = 1000;
const ANSWER_MS = 10 * SEC;
const TRIES = 5;
const MOST_MS = 25 * 60 * SEC; // she turns and turns, and it never gets behind her: DCS may try
const ROLLOUT_MS = 60 * SEC; // so near the final there is no other way onto it: it flies the one it has
const WAY = Object.freeze({ offNm: 0.5, lateSec: 60, againMs: 30 * SEC, endsMs: 0, movedNm: 0.3, movedDeg: 5 });

function createHoming({ wallClock, log }) {
  let hook = null;

  function caseOf(slot) {
    const { homing, inDcs } = slot;
    if (homing.recoveryCase !== undefined) return homing.recoveryCase;
    if (inDcs === null || !hook?.canSetApproach()) return (homing.recoveryCase = null);
    if (homing.askedAt === null) {
      homing.askedAt = wallClock.now();
      hook.askCase(inDcs.shipId, (is) => { if (slot.homing === homing) homing.recoveryCase = is; });
    }
    if (homing.recoveryCase === undefined && wallClock.now() - homing.askedAt >= ANSWER_MS) homing.recoveryCase = null;
    return homing.recoveryCase;
  }

  function approach(slot, ids, left) {
    hook.setApproach({ ...ids, angels: TANKER.final.ft / 1000, nm: TANKER.final.gateNm }, (isSet) => {
      if (isSet) log.info('the recovery tanker is on its approach', { ship: slot.ship, side: slot.side });
      else if (left > 1) approach(slot, ids, left - 1);
      else log.warn('DCS flies the recovery tanker to its own marshal', { ship: slot.ship, side: slot.side });
    });
  }

  /** DCS's own last mile ends a few metres off, and an S-3B floats over the wires (ADR 0225). */
  function hold(slot, ids, { landingAreaDeg, shape: { restM, landingArea } }, left) {
    if (!hook?.canHoldFinal()) return;
    const order = { ...ids, line: { f: landingArea.aheadM, r: landingArea.rightM, deg: landingAreaDeg }, touchF: landingArea.aheadM - TANKER.touch.asternM, upM: restM, slope: TANKER.touch.slope };
    hook.holdFinal(order, (isHeld) => {
      if (!isHeld && left > 1) hold(slot, ids, { landingAreaDeg, shape: { restM, landingArea } }, left - 1);
      else if (!isHeld) log.warn('nobody holds the recovery tanker on its final', { ship: slot.ship, side: slot.side });
    });
  }

  return {
    use(groundHook) { hook = groundHook; },
    next(slot, s) {
      slot.homing ??= { recoveryCase: undefined, askedAt: null, since: s.now, isInLine: false };
      const is = caseOf(slot);
      if (is === undefined) return null;
      const frame = s.frameAt(s.now);
      if ((is ?? 1) === 1 && s.flyingCase === 1) return { land: true };
      slot.homing.isInLine = frame !== null && isOnFinal({ place: s.place, frame, deckDeg: s.deckDeg });
      if (slot.homing.isInLine || frame === null || s.now - slot.homing.since > MOST_MS) return { land: true };
      const its = slot.way?.kind === 'HOME' ? slot.way : null;
      if (its && s.now >= its.points[its.goal].at - ROLLOUT_MS && s.now <= its.points.at(-1).at) return null;
      if (its && holds(slot, s, WAY)) return null;
      const way = homeWay({ from: s.place, now: s.now, frameAt: s.frameAt, deckDeg: s.deckDeg });
      return way ? { way } : { land: true };
    },
    again(slot, s) {
      const frame = slot.homing?.recoveryCase > 1 ? s.frameAt(s.now) : null;
      if (frame === null || !hasPassed({ place: s.place, frame, deckDeg: s.deckDeg })) return false;
      log.info('the recovery tanker did not trap and goes round again', { ship: slot.ship, side: slot.side });
      Object.assign(slot, { homeAt: null, homing: null, way: null });
      return true;
    },
    landed(slot, { id, shipId } = {}, deck) {
      const { homing } = slot;
      if (!Number.isInteger(id) || !Number.isInteger(shipId)) return;
      hold(slot, { id, shipId }, deck, TRIES);
      if (!homing?.isInLine || !hook?.canSetApproach()) return; // set for one that is not, it would fly out past it first
      const begin = (is) => { if (is > 1) approach(slot, { id, shipId }, TRIES); };
      if (homing.recoveryCase !== null) begin(homing.recoveryCase);
      else hook.askCase(shipId, (is) => { homing.recoveryCase = is; begin(is); }); // it is flown on after a restart: only now her id is known
    },
  };
}

module.exports = { createHoming };
