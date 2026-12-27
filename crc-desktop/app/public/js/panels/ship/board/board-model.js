'use strict';

// The STATUS BOARD's lines: one list for all events under way, a line per event with its Cases and times, then a line per aircraft that
// keeps its place. Pure.
//   eventsOf(look) -> [{ event, launch, recovery, toGo, lines }]    three: the first ones with something still to come, then the last ones that are over;
//                                                                   those without an event are the last, `event` null
//   line { id, event, side, callsign, squawk, type, up, offAt, fuelLb, isLow, profile, tone, aboardAt, isGone, canTell, isOffered }
//          up: the pilot is up and ready; false: it stands on the list and he is not yet; null: it does not, or it is a tanker

import { startOf } from '../airplan/airplan-model.js';

const MOST = 3;
/** Under this many pounds a jet's fuel is marked: about two passes and the way to the tanker (local). */
const LOW_LB = 3000;
const HOLDS = ['CHECKED_IN', 'ESTABLISHED'];
const ON_DECK = ['LISTED', 'UP_AND_READY'];
const UP_WORDS = { POPEYE: 'POPEYE', ON_TOP: 'ON TOP', KILO: 'KILO' };

const levelOf = (flight) => flight?.facts.vertical.values.alt ?? null;
export const isEmergency = (a) => ['EMERGENCY', 'DISTRESS', 'URGENCY'].includes(a.flight?.facts.emergency.state);
export const isTanker = (a) => a.facts.tanker.state !== 'NONE';
export const isLow = (a) => a.facts.recovery.values.fuelLb !== null && a.facts.recovery.values.fuelLb < LOW_LB;

/** Where it is now, in the words of the board, and its tone: `ask` somebody has to act, `em` an emergency. */
export function profileOf(a) {
  const { launch, recovery } = a.facts, { zone, wavedOff } = recovery.values, phase = a.seen?.phase;
  if (isEmergency(a)) return ['EMERGENCY', 'em'];
  if (a.mark) return [a.mark.replace('_', ' '), 'ask'];
  if (recovery.state === 'COMMENCED') {
    if (wavedOff) return ['WAVE OFF', ''];
    if (a.flight?.facts.pattern.state === 'GO_AROUND' && phase !== 'FINAL') return ['AGAIN', ''];
    if (phase === 'PATTERN') return ['PATTERN', ''];
    return [a.seen ? `${a.seen.rangeNm.toFixed(1)} NM` : 'COMMENCED', ''];
  }
  if (zone) return ['IN THE ZONE', ''];
  if (HOLDS.includes(recovery.state)) { const level = levelOf(a.flight); return [level === null ? 'INBOUND' : `ANGELS ${Math.round(level / 10)}`, '']; }
  if (ON_DECK.includes(launch.state)) return launch.values.hold ? ['HOLD', 'ask'] : [launch.values.catapult === null ? '' : `CAT ${launch.values.catapult}`, ''];
  return [UP_WORDS[launch.state] ?? (a.facts.tanker.state === 'NONE' ? '' : `TANKER ${a.facts.tanker.state}`.replaceAll('_', ' ')), ''];
}

/** In the air with somebody at her and not on its way out: it comes back, checked in or not. */
export const isReturning = (a) => a.flight?.facts.surface.state === 'AIRBORNE' && a.facts.launch.state === 'NONE' && !isTanker(a);
export const isFlying = (a) => !ON_DECK.includes(a.facts.launch.state) && (a.facts.launch.values.offAt !== null || a.facts.recovery.state !== 'NONE' || isReturning(a));

function lineOf(a) {
  const { launch: { values: out }, recovery: { values: back } } = a.facts, [profile, tone] = profileOf(a);
  return { id: a.id, event: out.event, side: a.side, callsign: a.flight?.callsign ?? null, squawk: a.flight?.facts.clearance?.values.code ?? a.flight?.beacon ?? null, type: a.type, up: ON_DECK.includes(a.facts.launch.state) && !isTanker(a) ? a.facts.launch.state === 'UP_AND_READY' : null, offAt: out.offAt, fuelLb: back.fuelLb, isLow: isLow(a), profile, tone, aboardAt: null, isGone: false, canTell: !a.isVisitor, isOffered: Boolean(a.offer?.request), isUp: isFlying(a) };
}
const goneLine = (g) => ({ ...g, squawk: null, up: null, fuelLb: null, isLow: false, profile: g.reason === 'DIVERTED' ? 'BINGO' : '', tone: '', aboardAt: g.reason === 'ABOARD' ? g.at : null, isGone: true, canTell: false, isOffered: false, isUp: false });

const bySide = (a, b) => String(a.side ?? '~').localeCompare(String(b.side ?? '~'), 'en', { numeric: true });

export function eventsOf(look) {
  const known = new Set(look.aircraft.map(a => a.id));
  const lines = [...[...look.aircraft, ...look.visitors].map(lineOf), ...look.picture.cameBack.filter(g => !known.has(g.id)).map(goneLine)].sort(bySide);
  const events = [...new Set([...look.windows, ...lines].map(x => x.event).filter(e => e !== null))].sort((a, b) => a - b);
  const windowOf = (event, kinds) => look.windows.find(w => w.event === event && kinds.includes(w.kind)) ?? null;
  const time = (w) => (w ? { at: startOf(look, w), isLive: look.running?.id === w.id } : { at: null, isLive: false });
  const group = (event) => {
    const of = lines.filter(l => l.event === event);
    return { event, launch: time(windowOf(event, ['LAUNCH', 'BOTH'])), recovery: time(windowOf(event, ['RECOVERY', 'BOTH'])), toGo: of.filter(l => l.isUp).length, lines: of };
  };
  const others = lines.some(l => l.event === null) || look.windows.some(w => w.event === null), room = others ? MOST - 1 : MOST;
  const isOver = (event) => !look.windows.some(w => w.event === event) && lines.every(l => l.event !== event || l.isGone);
  const open = events.filter(e => !isOver(e)).slice(0, room), rest = room - open.length, over = rest > 0 ? events.filter(isOver).slice(-rest) : [];
  return [...[...over, ...open].sort((a, b) => a - b).map(group), ...(others ? [group(null)] : [])];
}
