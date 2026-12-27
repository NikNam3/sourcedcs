'use strict';

// What the label of each aircraft says on the ship's air radar, by what the Position does (CV NATOPS 6.4; NAVEDTRA 14342, departure control's
// duties). Pure.
//   KINDS   MARSHAL works with time, APPROACH with distance, DEPARTURE with fuel
//   labelOf(contact, { kind, look }) -> { side, fuel, altitude, notes, late, isLow, isBright, isMine }     the first line is side and fuel
//   tankerOf(a, contacts)       the contact it is to refuel from, or null

import { isLow, isTanker } from '../board/board-model.js';
import { DASH, fuel, hhmm } from '../values.js';

const signed = (minutes) => (minutes > 0 ? `+${minutes}` : `\u2212${Math.abs(minutes)}`);
const hundreds = (ft) => (ft === null ? DASH : String(Math.max(0, Math.round(ft / 100))).padStart(3, '0'));
export const tens = (kt) => Math.round(kt / 10) * 10;
/** The Position that has it, without its Facility: CV_MARSHAL is MARSHAL. */
const nameOf = (holder) => holder.split('_').slice(1).join(' ');

const NOTES = {
  MARSHAL(c, { late }) {
    const { state, values } = c.a.facts.recovery, isDue = state !== 'NONE' && values.approachAt !== null, minutes = late[c.a.id] ?? 0;
    return { notes: isDue && state !== 'COMMENCED' ? [`E${hhmm(values.approachAt).slice(-2)}`] : [], late: isDue && minutes ? signed(minutes) : '', isBright: c.a.mark === 'UNIDENTIFIED' };
  },
  /** The other approach's jets are as bright as one's own: the next one ahead is often theirs. */
  APPROACH: (c) => ({ notes: c.a.facts.recovery.state === 'COMMENCED' ? [tens(c.kt)] : [], isBright: c.a.facts.recovery.values.approach !== null }),
  DEPARTURE: (c) => ({ fuel: isLow(c.a) || c.a.tanking ? fuel(c.a.facts.recovery.values.fuelLb) : '', isBright: isTanker(c.a) || c.a.tanking !== null }),
};
export const KINDS = Object.freeze(Object.keys(NOTES));

export function labelOf(c, { kind, look }) {
  const plain = { side: '', fuel: '', altitude: hundreds(c.altFt), notes: [], late: '', isLow: false, isBright: false, isMine: false };
  if (!c.a) return plain;
  const { notes = [], ...more } = NOTES[kind](c, look.picture), holder = c.a.holder && !c.a.isMine ? [nameOf(c.a.holder)] : [];
  return { ...plain, side: c.a.side ?? '?', isLow: isLow(c.a), isMine: c.a.isMine, ...more, notes: [...notes, ...holder] };
}

export const tankerOf = (a, contacts) => (a?.tanking ? contacts.find(c => c.a && c.a.flightId === a.tanking.tanker) ?? null : null);
