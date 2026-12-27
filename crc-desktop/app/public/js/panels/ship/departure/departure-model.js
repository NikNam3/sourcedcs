'use strict';

// DEPARTURE's lists: who leaves in the events under way, the tankers, and who is low on fuel. Pure.

import { LAUNCHES } from '../airplan/airplan-model.js';
import { isTanker } from '../board/board-model.js';

const ON_DECK = ['LISTED', 'UP_AND_READY'];
const MOST_RECEIVERS = 6;
const REPORTS = { POPEYE: 'POPEYE', ON_TOP: 'ON TOP', KILO: 'KILO' };
/** What a tanker does, short for the column. */
const DOES = { COMING_UP: 'DECK', ON_DECK: 'DECK', STARTED: 'DECK', CLIMB: 'CLIMB', CIRCLE: 'OVHD', RACETRACK: 'TRACK', HAWK: 'HAWK', HOME: 'HOME', ABOARD: 'DOWN' };

export const onDeck = (a) => ON_DECK.includes(a.facts.launch.state);
/** A tanker that is off is under TANKERS. */
const isLeaving = (a) => onDeck(a) || (a.facts.launch.state !== 'NONE' && !isTanker(a));

/** The launch the head names: the one running, else the next. */
export const launchOf = (look) => look.windows.find(w => LAUNCHES.includes(w.kind) && w.openedAt !== null) ?? look.windows.find(w => LAUNCHES.includes(w.kind)) ?? null;

export function leavingLines(look) {
  const by = (a) => [a.facts.launch.values.event ?? 99, a.facts.launch.values.order ?? 99];
  return look.aircraft.filter(isLeaving).sort((a, b) => by(a)[0] - by(b)[0] || by(a)[1] - by(b)[1] || String(a.side).localeCompare(String(b.side)))
    .map(a => ({ a, event: a.facts.launch.values.event, offAt: a.facts.launch.values.offAt, report: REPORTS[a.facts.launch.state] ?? '', isGone: !onDeck(a) && !a.isMine, isMine: a.isMine && !onDeck(a),
      level: a.flight?.facts.vertical.values.alt ?? null, proposed: look.picture.proposed.level[a.id] ?? null, next: a.isMine ? look.picture.proposed.next?.[a.id] ?? null : null, isDue: a.flight?.facts.dueRegard.state === 'DUE_REGARD' }));
}
/** How many are still to go, and whether the last one is off. */
export function toGo(look) {
  const lines = leavingLines(look), left = lines.filter(l => onDeck(l.a)).length;
  return { left, isComplete: left === 0 && lines.some(l => l.offAt !== null) && launchOf(look)?.openedAt != null };
}

export function tankerLines(look) {
  return (look.tankers?.tankers ?? []).map((t) => {
    const a = look.aircraft.find(x => x.id === t.aircraft) ?? null, fact = a?.facts.tanker;
    return { side: t.side, callsign: t.callsign, a, state: fact?.state ?? null, fuelLb: fact?.values.fuelLb ?? null, giveLb: fact?.values.giveLb ?? null, does: DOES[t.phase] ?? '', altFt: a?.seen?.altFt ?? null,
      tip: `${t.callsign} ${t.mhz.toFixed(3)} ${t.tacan.channel}${t.tacan.band}` };
  });
}

export function receiverLines(look) {
  const flightOf = (id) => look.aircraft.find(a => a.flightId === id)?.tag ?? '?', isDue = (a) => a.tanking !== null || a.facts.recovery.values.fuelLb !== null;
  return look.aircraft.filter(a => isDue(a) && !isTanker(a) && !onDeck(a)).sort((a, b) => (a.facts.recovery.values.fuelLb ?? Infinity) - (b.facts.recovery.values.fuelLb ?? Infinity)).slice(0, MOST_RECEIVERS)
    .map(a => ({ a, fuelLb: a.facts.recovery.values.fuelLb, fuelAt: a.facts.recovery.values.fuelAt, tanker: a.tanking && flightOf(a.tanking.tanker), isOnHose: a.tanking?.state === 'RECEIVING', isHawked: a.tanking?.state === 'HAWKED' }));
}
export const remarksOf = (look) => look.aircraft.filter(a => a.remark).map(a => ({ a, text: `${a.tag} ${a.remark}` }));
