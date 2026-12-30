'use strict';

// What is said over the flight deck's loudspeaker (the 5MC, PRIFLY's voice) and shouted on deck. Pure: each call belongs to a change of the deck, one is said at a time.
//   CALLS { id: { text, isUrgent, staleMs, to } }   `to` DECK: everybody who sits on deck · NEAR: a pilot close by, `heardM` how far
//   callsFor(before, after)      [{ id, about }] what changed between two pictures of the deck that is worth a call
//     picture { landingArea, recoveryInMin, launching: [no], isTurning, startInMin, wires: null or 'PUMP' | 'STUFF', foul: [who] }
//   ask(line, calls, now) · next(line, now)   { line, say }   the line of calls: urgent ones first and at once, old ones are dropped, the same one is not repeated at once
// "Man all recovery stations", "Land aircraft", "Foul deck": CV NATOPS (NAVAIR 00-80T-120) 6.3; "Pump the wire", "Stuff the wire": as heard on CVN-73. The others are our own words.

const S = 1000, REPEAT_MS = 20 * S, MAN_MIN = 15, START_MIN = 45;
const deck = (text, more = {}) => ({ text, isUrgent: false, staleMs: 30 * S, to: 'DECK', ms: 5 * S, ...more });
const near = (text, heardM, more = {}) => ({ text, isUrgent: true, staleMs: 2 * S, to: 'NEAR', heardM, ms: 1 * S, ...more });
const CALLS = Object.freeze({
  FOUL: deck('Foul deck! Foul deck!', { isUrgent: true, staleMs: 5 * S, ms: 2 * S }),
  LAND: deck('Land aircraft. Land aircraft.', { ms: 3 * S }),
  MAN: deck('On the flight deck. Aircraft recovery in fifteen minutes. Man all recovery stations.', { staleMs: 60 * S }),
  START: deck('On the flight deck. Time to start the go aircraft. Check your chocks and tie downs. Start them up.', { staleMs: 120 * S, ms: 8 * S }),
  LAUNCH: deck('Stand clear of the catapults. Launch aircraft.', { ms: 4 * S }),
  TURN: deck('On the flight deck. The ship is coming into a turn. Hold on to your aircraft.', { isUrgent: true, staleMs: 20 * S }),
  PUMP: deck('Pump the wire.', { staleMs: 10 * S, ms: 2 * S }),
  STUFF: deck('Stuff the wire.', { staleMs: 10 * S, ms: 2 * S }),
  WHISTLE: near(null, 40), CLEAR: near('Clear!', 25), BACK: near('Get back!', 25),
});

const came = (before, after, at) => after !== null && after <= at && (before === null || before > at);
function callsFor(before, after) {
  const has = (id, isTrue, about = null) => (isTrue ? [{ id, about }] : []);
  return [
    ...has('FOUL', after.landingArea === 'FOUL' && before.landingArea === 'READY'),
    ...has('TURN', after.isTurning && !before.isTurning),
    ...has('LAND', after.landingArea === 'READY' && before.landingArea !== 'READY' && before.landingArea !== 'FOUL'),
    ...has('MAN', came(before.recoveryInMin, after.recoveryInMin, MAN_MIN)),
    ...has('START', came(before.startInMin, after.startInMin, START_MIN)),
    ...has('LAUNCH', after.launching.length > 0 && before.launching.length === 0),
    ...has(after.wires, after.wires !== null && before.wires === null),
  ];
}

const EMPTY = Object.freeze({ waiting: Object.freeze([]), said: null, saidAt: null, until: 0 });
const ask = (line, calls, now) => ({ ...line, waiting: [...line.waiting, ...calls.filter(c => !line.waiting.some(w => w.id === c.id) && !(line.said === c.id && now - line.saidAt < REPEAT_MS)).map(c => ({ ...c, askedAt: now }))] });
function next(line, now) {
  const waiting = line.waiting.filter(w => now - w.askedAt <= CALLS[w.id].staleMs), urgent = waiting.find(w => CALLS[w.id].isUrgent), isBusy = now < line.until;
  const say = isBusy ? (urgent && !CALLS[line.said].isUrgent ? urgent : null) : urgent ?? waiting[0] ?? null;
  return say ? { line: { waiting: waiting.filter(w => w !== say), said: say.id, saidAt: now, until: now + CALLS[say.id].ms }, say } : { line: { ...line, waiting }, say: null };
}

module.exports = { CALLS, EMPTY, callsFor, ask, next };
