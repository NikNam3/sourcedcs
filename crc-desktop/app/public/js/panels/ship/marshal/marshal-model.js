'use strict';

// MARSHAL's board: who comes back to the ship, in the order they come down. Pure.
//   linesOf(look) -> [{ a, isDown, isGone, dme, angels, approachAt, proposedAt, isTimeOff, remark, tone }]
//     isDown    on its way down · isGone  another Position has it · proposedAt  what the system proposes, null when it has a time that fits

import { recoveryCase } from '../prifly/prifly-model.js';
import { isEmergency, isReturning } from '../board/board-model.js';

const RANK = { COMMENCED: 0, ESTABLISHED: 1, CHECKED_IN: 1, NONE: 2 };
const MARKS = { UNIDENTIFIED: 'WHO', MAYBE_ABOARD: 'ABOARD?' };

const levelOf = (a) => a.flight?.facts.vertical.values.alt ?? null;
export const comesBack = (a) => a.facts.recovery.state !== 'NONE' || a.facts.recovery.values.friendly || a.mark === 'UNIDENTIFIED' || isReturning(a);

/** What the board says without anybody writing it: `[words, tone]`. */
function remarkOf(a) {
  const { zone, wavedOff, hookUp, passes } = a.facts.recovery.values, missed = passes.bolter + passes.waveOff;
  if (isEmergency(a)) return ['EMERGENCY', 'em'];
  if (MARKS[a.mark]) return [MARKS[a.mark], 'ask'];
  const words = [wavedOff ? 'WAVE OFF' : missed ? `AGAIN ${missed}` : '', zone ? 'ZONE' : '', hookUp ? 'T+G' : '', a.remark].filter(Boolean);
  return [words.join(', '), ''];
}

export function linesOf(look) {
  const isByEye = recoveryCase(look) === 1, { marshalDme, proposed } = look.picture;
  const key = (a) => [RANK[a.facts.recovery.state], isByEye ? 0 : a.facts.recovery.values.approachAt ?? proposed.approachAt[a.id] ?? Infinity, levelOf(a) ?? Infinity];
  const before = (p, q) => { const [x, y] = [key(p), key(q)], i = x.findIndex((v, k) => v !== y[k]); return i < 0 ? String(p.side).localeCompare(String(q.side)) : x[i] - y[i]; };
  return look.aircraft.filter(comesBack).sort(before).map((a) => {
    const { state, values } = a.facts.recovery, isDown = state === 'COMMENCED', [remark, tone] = remarkOf(a);
    return { a, isDown, isGone: a.holder !== null && !a.isMine, dme: marshalDme[a.id] ?? null, level: levelOf(a), approachAt: isByEye ? null : values.approachAt,
      proposedAt: isDown || isByEye ? null : proposed.approachAt[a.id] ?? null, isTimeOff: a.mark === 'TIME_OFF', isWaiting: ['CHECKED_IN', 'ESTABLISHED'].includes(state), remark, tone };
  });
}

/** The angels that can be given, those somebody else holds at marked. */
export function levelsFor(look, a) {
  const lowest = recoveryCase(look) === 1 ? 2 : 6, taken = new Set(linesOf(look).filter(l => l.a.id !== a.id && l.isWaiting).map(l => l.level));
  return Array.from({ length: 9 }, (_, i) => ({ text: lowest + i, value: String((lowest + i) * 10).padStart(3, '0'), off: taken.has((lowest + i) * 10), on: levelOf(a) === (lowest + i) * 10 }));
}
