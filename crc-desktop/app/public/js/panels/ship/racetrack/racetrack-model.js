'use strict';

// Who is where on the way to the deck, out of what is measured. Pure.
//   stretchOf(aircraft, look) -> { track, name, share } or null    its place on the lines (track-lines.js); null: farther out
//   sortedOut(look) -> { onLines: [{ a, spot }], stack: [a], waiting: [a], toGo }

import { turnOf } from '../dial.js';
import { recoveryCase } from '../prifly/prifly-model.js';
import { isFlying } from '../board/board-model.js';
import { AGAIN, FAR_NM, FINAL, VISUAL } from './track-lines.js';

const HOLDS = ['CHECKED_IN', 'ESTABLISHED'];
const AHEAD_NM = 2, DOWNWIND_NM = 3;

const share = (v) => Math.max(0, Math.min(1, v));

/** On which leg of the way round it is, by the way it goes against the ship's course and by where it is. */
export function stretchOf({ seen, flight }, look) {
  const her = look.picture.at;
  if (!seen || !her) return null;
  const { behindNm, rangeNm, phase } = seen, isByEye = recoveryCase(look) !== 3;
  const off = Math.abs(turnOf((seen.headingDeg ?? her.headingDeg) - her.headingDeg)), isBack = off > 135, isAcross = off > 45 && !isBack;
  const hasMissed = flight?.facts.pattern.state === 'GO_AROUND';
  if (phase === 'FINAL') return isByEye ? on(VISUAL, 'GROOVE', 1 - behindNm / 4.3) : on(FINAL, 'FINAL', 1 - behindNm / FAR_NM);
  if (rangeNm > FAR_NM) return null;
  if (!isByEye && !hasMissed) return behindNm > 0 ? on(FINAL, 'FINAL', 1 - rangeNm / FAR_NM) : null;
  const track = isByEye ? VISUAL : AGAIN, isAhead = behindNm < 0;
  if (isBack) return on(track, isByEye ? 'DOWNWIND' : 'DOWN', (behindNm + AHEAD_NM) / (AHEAD_NM + (isByEye ? 1 : DOWNWIND_NM + AHEAD_NM)));
  if (isAcross) return isAhead ? on(track, isByEye ? 'BREAK' : 'UP', 0.6) : on(track, isByEye ? '180' : 'TURN', 0.5);
  if (!isByEye) return on(AGAIN, 'UP', share(-behindNm / AHEAD_NM) * 0.4);
  return on(VISUAL, 'INITIAL', 1 - (behindNm + AHEAD_NM + 1) / (FAR_NM + AHEAD_NM + 1));
}
const on = (track, name, part) => ({ track, name, share: share(part) });

const angelsOf = (a) => a.flight?.facts.vertical.values.alt ?? Infinity;

export function sortedOut(look) {
  const down = look.aircraft.filter(a => a.facts.recovery.state === 'COMMENCED');
  const holding = look.aircraft.filter(a => HOLDS.includes(a.facts.recovery.state));
  return {
    onLines: down.map(a => ({ a, spot: stretchOf(a, look) })).filter(x => x.spot !== null),
    stack: holding.filter(a => !a.facts.recovery.values.zone).sort((a, b) => angelsOf(a) - angelsOf(b)),
    waiting: [...look.aircraft.filter(a => a.mark === 'UNIDENTIFIED' && a.facts.recovery.state !== 'COMMENCED'), ...holding.filter(a => a.facts.recovery.values.zone)],
    toGo: look.aircraft.filter(a => isFlying(a) && a.facts.recovery.state !== 'NONE').length,
  };
}
