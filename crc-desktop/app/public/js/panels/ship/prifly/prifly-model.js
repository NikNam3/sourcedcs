'use strict';

// What PRIFLY shows. Pure.
//   deckOf(look) -> { lands, isGreen, isFoul, isClosed }     the landing area as the lamps show it
//   nextDown(look) -> aircraft or null                       the next one to land
//   nextRecovery(look) -> window or null                     running, else the next one planned
//   launchable(look) -> [catapult]                           those that do not launch and may now, as the server says

import { LANDS, startOf } from '../airplan/airplan-model.js';

export const TYPES = ['F14', 'FA18', 'E2', 'C2', 'S3'];
export const CASES = [[1, 'I'], [2, 'II'], [3, 'III']];
/** The name of the time the deck is ready, by the recovery's Case (CV NATOPS 6.2 to 6.4). */
export const READY_NAME = { 1: 'CHARLIE', 2: 'BREAK', 3: 'RAMP' };
const NEAR_MS = 10 * 60_000;

export const recoveryCase = (look) => Number(look.facts.flyingCase.state.slice(-1));
export const launchCase = (look) => look.facts.flyingCase.values.launch;

export function deckOf(look) {
  const { state } = look.facts.landingArea;
  return { isGreen: state === 'READY', isFoul: state === 'FOUL', isClosed: state === 'CLOSED' };
}

export const nextRecovery = (look) => look.windows.find(w => LANDS.includes(w.kind)) ?? null;

export const launchable = (look) => look.catapults.filter(c => c.state !== 'LAUNCHING' && (look.picture.canLaunch ?? []).includes(c.id));

/** How far it still has to go: one on final by its miles, one in the pattern before the others. */
function wayToGo({ seen }) {
  if (seen?.phase === 'FINAL') return seen.behindNm;
  return seen?.phase === 'PATTERN' ? 10 + seen.rangeNm : 20 + (seen?.rangeNm ?? 100);
}
export const comingDown = (look) => look.aircraft.filter(a => a.facts.recovery.state === 'COMMENCED').sort((a, b) => wayToGo(a) - wayToGo(b));
export const nextDown = (look) => comingDown(look)[0] ?? null;

/** When she turns off this course: the end of the leg of the open window. */
export function turnAt(look) {
  const leg = look.running && look.steering?.legs.find(l => l.windows.includes(look.running.id));
  return leg?.closeAt ?? null;
}
export const isTurnNear = (look) => { const at = turnAt(look); return at !== null && at - look.now < NEAR_MS && comingDown(look).length > 0; };
export const deckReadyAt = (look) => { const w = nextRecovery(look); return w && startOf(look, w); };
export const readKnots = (t) => (/^\d\d$/.test(t) ? Number(t) : null);
export const readEven = (t) => (/^\d{1,2}$/.test(t) && Number(t) >= 4 && Number(t) % 2 === 0 ? Number(t) : null);
