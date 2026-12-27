'use strict';

// What a pilot says (docs/adr/0196). Pure: the text is worked out from the strip's facts when it is wanted, so it is never
// older than the strip.
//   readbackOf   the difference between the facts the pilot last heard and the facts now, in the order a controller gives them:
//                runway, clearance, route or heading, altitude, speed, code, frequency; then the identification (AIM 4-4-7 b). A change
//                that was undone is no difference and is not said.
//   fixReportOf  AIM 5-3-3 a 6
//   checkInOf    AIM 5-3-1 b 2: "(Name) CENTER, (identification), LEVEL (altitude)", or "LEAVING (exact altitude), CLIMBING TO /
//                DESCENDING TO (altitude)"; the word "level" is left out (human): nobody says it. An arrival's to an approach control:
//                position, altitude, ATIS code, request (AIM 4-2-3 a 1, 4-1-13; in one call, human), to a tower: position, approach, landing.
//                After landing: where it is, and to ground control what it wants (AIM 4-2-3 a 1), no altitude
//   requestOf    a departure on the ground: its clearance, to taxi, the runway (AIM 4-2-3 a 1)
//   announcementOf   its own words with nobody at the tower
//   goingAroundOf, clearOf, establishedOf, unableOf   P/CG GO AROUND, ESTABLISHED, UNABLE; "CLEAR OF RUNWAY" is the human's, AIM 4-3-21 asks for none
// A new altitude starts at once (AIM 4-4-10 d), so its readback also reports leaving the old one (AIM 5-3-3 a 1): the altitude it was
// assigned, when it is at it.
// The words of each instruction are the order's: 4-2-1, 4-4-6, 5-6-2, 4-6-1, 4-6-4 (route), 4-5-7, 4-3-2 e 3 (altitude), 5-7-2, 5-7-4
// (speed), 5-2-1 (code), 2-1-17 (frequency), 4-8-1 (approach), 3-10-5, 3-10-8, 3-8-1 (landing, going around, sequence). The runway comes first:
// AIM 4-3-18, 4-4-7. What has no words here is named in `wordless`, never made up: climb-outs, VFR-on-top, "descend via" (the strip does not name the arrival).
//
//   Ctx { transitionAltFt, altFt: number|null, unable: string[] (the fixes it cannot cross as told), leavingFix: string|null (a hold or
//         limit it reported reaching and is cleared on from), callsign: string, nameOf(pos): string, mhzOf(pos): number|null,
//         placeName(name): string, a fix, an airway, or an airport by its name,
//         beacon: string|null (the strip's code), roleOf(pos): string|null, inbound: object|null (inbound.js `of`), landed: object|null (`landedOn`) }

const { ROLES } = require('../facility/roles.js');
const { sameValues } = require('../flight/facts/values-check.js');
const { ESTABLISHED } = require('../flight/facts/pattern-reports.js');
const { ADVISORY } = require('../flight/grammar/handoff-words.js');
const W = require('./words.js');

/** Facts whose changes nobody says to a pilot, or that ask for no answer. */
const QUIET = Object.freeze(['control', 'separation', 'radarId', 'plan', 'emergency']);
const DIRECTIONS = Object.freeze({ N: 'NORTH', NE: 'NORTHEAST', E: 'EAST', SE: 'SOUTHEAST', S: 'SOUTH', SW: 'SOUTHWEST', W: 'WEST', NW: 'NORTHWEST' });
const MODES = Object.freeze({ AT: 'AT', AT_OR_ABOVE: 'AT OR ABOVE', AT_OR_BELOW: 'AT OR BELOW' });
const TURNS = Object.freeze({ L: 'TURN LEFT HEADING', R: 'TURN RIGHT HEADING' });
const APPROACHES = Object.freeze({ TAC: 'TACAN', ILS: 'I L S', LOC: 'LOCALIZER' });
const STARTS = Object.freeze({ HI: 'HIGH ', LO: 'LOW ' });
const NEAR_HUNDREDS = 2;

const known = (x) => x !== null && x !== undefined;

/** "AT KEMER", "AT ONE NINER TWO ZERO", "AT FLIGHT LEVEL TWO FIVE ZERO", or nothing. */
function when(at, ctx) {
  if (!known(at)) return '';
  if (known(at.atFix)) return ` AT ${ctx.placeName(at.atFix)}`;
  if (known(at.atTime)) return ` AT ${W.spokenTime(at.atTime)}`;
  if (known(at.atAltFt)) return ` AT ${W.spokenAltitude(Math.round(at.atAltFt / 100), ctx.transitionAltFt)}`;
  return ` ${W.spokenNumber(at.afterDepartureMin)} MINUTES AFTER DEPARTURE`;
}

/** A departure's first clearance, however short it was typed: where to and the strip's code, and it asks for an altitude nobody gave (4-3-2; human, 2026-12-27). */
function departureItems(before, { limit, code, asFiled }, { vertical }, ctx) {
  const isFirst = ctx.outbound && asFiled && (!before || before.state === 'NONE');
  if (!isFirst) return { limit, code, asks: false };
  const { alt, lo, hi } = vertical?.values ?? {};
  return { limit: limit ?? ctx.outbound.to, code: code ?? ctx.beacon ?? null, asks: vertical?.state === 'ASSIGNED' && ![alt, lo, hi].some(known) };
}

function clearanceWords(before, now, said, ctx, facts) {
  const v = { ...now.values, ...departureItems(before, now.values, facts, ctx) };
  if (!sameValues(before?.values?.code ?? null, v.code) && known(v.code)) said.code.push(`SQUAWK ${W.spokenName(v.code)}`);
  if (v.asks) said.asks.push('REQUEST ALTITUDE');
  const to = known(v.limit) ? [`TO ${ctx.placeName(v.limit)}`] : [];
  const isSameLimit = v.limit === before?.values.limit;
  if (before && v.asFiled === before.values.asFiled && sameValues(v.route, before.values.route) && (to.length || isSameLimit)) {
    if (!isSameLimit) { said.route.push(`CLEARED ${to[0]}`); said.isLimitOnly = true; }
    return;
  }
  const over = v.asFiled ? ['AS FILED'] : known(v.route) ? [`VIA ${v.route.map(ctx.placeName).join(', ')}`] : [];
  if (to.length + over.length) said.route.push(`CLEARED ${[...to, ...over].join(' ')}`);
}

function holdWords({ fix, dir, legNm, legMin, turns, efc, noDelay }, ctx) {
  const leg = known(legNm) ? `${W.spokenNumber(legNm)} MILE LEG` : known(legMin) ? `${W.spokenNumber(legMin)} MINUTE LEG` : null;
  return [`HOLD${dir ? ` ${DIRECTIONS[dir]}` : ''} AT ${ctx.placeName(fix)}`, leg, turns === 'L' ? 'LEFT TURNS' : null,
    noDelay ? 'NO DELAY EXPECTED' : known(efc) ? `EXPECT FURTHER CLEARANCE ${W.spokenTime(efc)}` : null].filter(Boolean).join(', ');
}

/** "TACAN RUNWAY TWO THREE APPROACH", "I L S RUNWAY ..." (4-8-1): the letters by their names, not the phonetic alphabet. */
function approachName(type, runwayEnd) {
  return `${APPROACHES[type] ?? [...type].join(' ')} ${W.spokenRunway(runwayEnd)} APPROACH`;
}

/** 4-8-1: "CLEARED (type) RUNWAY (number) APPROACH", with the altitude to keep until established. */
function approachWords({ type, start, runwayEnd, maintainUntilEstablished: alt }, ctx) {
  return [`CLEARED ${STARTS[start] ?? ''}${approachName(type, runwayEnd)}`,
    known(alt) ? `MAINTAIN ${W.spokenAltitude(alt, ctx.transitionAltFt)} UNTIL ESTABLISHED` : null].filter(Boolean).join(', ');
}

/** The way to the approach when it came with the clearance; one the pilot had before is not said again. */
function wayWords(before, joins, ctx) {
  const had = (state, key) => before?.state === state && before.values[key] === joins[key];
  if (known(joins?.fix) && !had('DIRECT', 'fix')) return [`CLEARED DIRECT ${ctx.placeName(joins.fix)}`];
  if (known(joins?.heading) && !had('VECTORED', 'heading')) return [`FLY HEADING ${W.spokenHeading(joins.heading)}`];
  return [];
}

const ON_THE_WAY = Object.freeze(['TAXIING', 'HOLDING_SHORT']);

/** What ground control said (3-7-2; read back: AIM 4-3-18 a 9): what is new in it. */
function taxiWords(before, { state, values: v }, said) {
  const was = { taxiRoute: null, holdShort: [], crossing: [], held: false, stand: null, ...before?.values };
  if (v.held !== was.held) { said.runway.push(v.held ? 'HOLDING POSITION' : 'CONTINUE TAXIING'); return; }
  const crossed = v.crossing.filter(e => !was.crossing.includes(e));
  const isNew = !ON_THE_WAY.includes(before?.state) || !sameValues(v.taxiRoute, was.taxiRoute);
  if (isNew && !crossed.length) said.runway.push(v.taxiRoute?.length ? `TAXI VIA ${v.taxiRoute.map(W.spelled).join(', ')}` : 'TAXI');
  for (const end of crossed) said.runway.push(`CROSS ${W.spokenRunway(end)}`);
  const short = state === 'HOLDING_SHORT' ? [v.runwayEnd] : v.holdShort.filter(e => isNew || !was.holdShort.includes(e));
  for (const end of short) said.runway.push(`HOLD SHORT OF ${W.spokenRunway(end)}`);
  if (v.stand && v.stand !== was.stand) said.runway.push(`PARKING ${W.spelled(v.stand)}`);
}

/** What the tower and ground control said. The runway left, landed on or taken away needs no words of its own: whatever did it has them. */
function surfaceWords(before, now, said) {
  const { state, values: v } = now;
  if (before?.state === 'CLEARED_FOR_TAKEOFF' && [...ON_THE_WAY, 'LUAW'].includes(state)) { said.runway.push('CANCEL TAKEOFF CLEARANCE'); return; } // 3-9-11
  if (ON_THE_WAY.includes(state)) { taxiWords(before, now, said); return; }
  if (state === 'LUAW') said.runway.push(`${W.spokenRunway(v.runwayEnd)}, LINE UP AND WAIT`); // 3-9-4
  if (state === 'CLEARED_FOR_TAKEOFF') said.runway.push(`${W.spokenRunway(v.runwayEnd)}, CLEARED FOR TAKEOFF`); // 3-9-10
  if (state === 'CLEARED_TO_LAND') said.runway.push(`${W.spokenRunway(v.runwayEnd)}, CLEARED TO LAND`);
  else if (state === 'AIRBORNE' && v.continue) said.runway.push(`CONTINUE, ${W.spokenRunway(v.runwayEnd)}`);
}

function patternWords(before, { state, values: v }, said) {
  if (v.reports?.includes(ESTABLISHED) && !before?.values.reports?.includes(ESTABLISHED)) said.route.push('REPORT ESTABLISHED');
  if (state === 'GO_AROUND') { if (before?.state !== state) said.runway.push('GOING AROUND'); } else if (known(v.seq) && v.seq !== before?.values.seq) said.runway.push(`NUMBER ${W.spokenNumber(v.seq)}`);
}

function lateralWords(before, { state, values: v }, said, ctx, now) {
  const kind = v.instruction?.kind ?? null;
  if (kind === 'direct') said.route.push(`CLEARED DIRECT ${ctx.placeName(v.instruction.fix)}`);
  else if (kind === 'heading') said.route.push(`${TURNS[v.instruction.turn] ?? 'FLY HEADING'} ${W.spokenHeading(v.heading)}`);
  else if (kind === 'runwayHeading') said.route.push('FLY RUNWAY HEADING');
  else if (kind === 'hold') said.route.push(holdWords(v.hold, ctx));
  else if (kind === 'approach') said.route.push(...wayWords(before, v.approach.joins, ctx), approachWords(v.approach, ctx));
  else if (kind === 'cancelApproach') said.route.push('CANCEL APPROACH CLEARANCE');
  else if (kind === 'missed') { if (now.pattern?.state !== 'GO_AROUND') said.route.push('MISSED APPROACH'); } else if (kind !== null || state !== 'ROUTE') said.wordless.push(`lateral ${kind ?? state}`);
  else if (before && ['VECTORED', 'DIRECT'].includes(before.state) && sameValues(before.values.route, v.route)) said.route.push('RESUME OWN NAVIGATION');
  else if (v.route.length && (!said.route.length || said.isLimitOnly)) {
    said.route = [`${said.route[0] ?? 'CLEARED'} VIA ${v.route.map(ctx.placeName).join(', ')}`]; // 4-2-1: the limit, then the route
  }
}

/** CLIMB, DESCEND or neither, from where the aircraft is. */
function direction(to, { altFt }) {
  const by = altFt === null ? 0 : to - altFt / 100;
  if (Math.abs(by) <= NEAR_HUNDREDS) return null;
  return by > 0 ? 'CLIMB' : 'DESCEND';
}

const ASSIGNED = Object.freeze({
  ASSIGNED: (v, say, ctx) => [direction(v.alt, ctx), `MAINTAIN ${say(v.alt)}`].filter(Boolean).join(' AND '),
  BLOCK: (v, say) => `MAINTAIN BLOCK ${say(v.lo)} THROUGH ${say(v.hi)}`,
  CRUISE: (v, say) => `CRUISE ${say(v.alt)}`,
  CLIMB_VIA: (v, say) => `CLIMB VIA SID${known(v.alt) ? ` EXCEPT MAINTAIN ${say(v.alt)}` : ''}`,
  PILOT_DISCRETION: (v, say, ctx) => `${direction(v.alt, ctx) ? `${direction(v.alt, ctx)} AT PILOT'S DISCRETION, ` : ''}MAINTAIN ${say(v.alt)}`,
});

/** The altitude it was assigned and is at, null when it has none, is not at it, or does not leave it. */
function leftAlt(before, { alt }, ctx) {
  const old = before?.values.alt;
  if (!known(old) || !known(alt) || ctx.altFt === null || direction(alt, ctx) === null) return null;
  return Math.abs(ctx.altFt / 100 - old) <= NEAR_HUNDREDS ? old : null;
}

function verticalWords(before, { state, values: v }, said, ctx) {
  const say = (alt) => W.spokenAltitude(alt, ctx.transitionAltFt);
  const was = before?.values ?? {};
  const isAssigned = !before || state !== before.state || ['alt', 'lo', 'hi'].some(k => v[k] !== was[k]);
  for (const c of v.crossings) { // before the altitude, 4-5-7 d
    if (!(was.crossings ?? []).some(o => sameValues(o, c))) said.altitude.push(`${ctx.unable.includes(c.fix) ? 'UNABLE TO CROSS' : 'CROSS'} ${ctx.placeName(c.fix)} ${MODES[c.mode]} ${say(c.alt)}`);
  }
  if (isAssigned && ctx.limited?.altitude && (known(v.alt) || known(v.lo))) {
    said.altitude.push(`UNABLE ${say(v.alt ?? v.lo)}`, `MINIMUM ALTITUDE ${say(Math.ceil(ctx.limited.altitude.floorFt / 100))}`);
  } else if (isAssigned && !ASSIGNED[state]) said.wordless.push(`vertical ${state}`);
  else if (isAssigned && (known(v.alt) || known(v.lo) || state === 'CLIMB_VIA')) said.altitude.push(ASSIGNED[state](v, say, ctx));
  const left = isAssigned && !ctx.limited?.altitude ? leftAlt(before, v, ctx) : null;
  if (left !== null) said.altitude.push(`LEAVING ${say(left)}`);
  if (v.expectAlt === (was.expectAlt ?? null) && sameValues(v.expectAt, was.expectAt ?? null)) return;
  if (known(v.expectAlt)) said.altitude.push(`EXPECT ${say(v.expectAlt)}${when(v.expectAt, ctx)}`);
}

function speedWords(before, { state, values: v }, said, { limited }, now, changed) {
  const isEndedBy = (fact, states) => changed.includes(fact) && states.includes(now[fact].state); // by itself (5-7-1 e)
  if (state === 'ASSIGNED' && limited?.speed) {
    const { limitKt: kt, limitMach: mach, isMax } = limited.speed;
    said.speed.push(`UNABLE ${W.spokenSpeed(v)}`, `${isMax ? 'MAXIMUM' : 'MINIMUM'} SPEED ${W.spokenSpeed({ kt, mach })}`); // AIM 4-4-12
  } else if (state === 'ASSIGNED') {
    const until = known(v.untilFinalNm) ? ` UNTIL ${W.spokenNumber(v.untilFinalNm)} MILE FINAL` : '';
    said.speed.push(`${v.mod === '-' ? `DO NOT EXCEED ${W.spokenSpeed(v)}` : `MAINTAIN ${W.spokenSpeed(v)}${v.mod === '+' ? ' OR GREATER' : ''}`}${until}`);
  } else if (before?.state === 'ASSIGNED' && !isEndedBy('vertical', ['CLIMB_VIA', 'DESCEND_VIA']) && !isEndedBy('lateral', ['APPROACH_CLEARED'])) {
    said.speed.push('RESUME NORMAL SPEED');
  }
}

function frequencyWords(before, { state, values: v }, said, ctx) {
  if (before && sameValues(before.values, v)) return; // the call confirmed, no new frequency
  if (!['SENT', 'ON_FREQUENCY'].includes(state) || (!known(v.position) && !known(v.outside))) return;
  if (v.mode === 'STAYS') return; // the pilot keeps the frequency and is told nothing
  if (v.outside === ADVISORY) { said.frequency.push(`CHANGE TO ADVISORY FREQUENCY APPROVED${when(v.at, ctx)}`); return; } // 4-8-8
  const mhz = known(v.position) ? ctx.mhzOf(v.position) : null;
  said.frequency.push([`${v.mode === 'MONITOR' ? 'MONITOR' : 'CONTACT'} ${known(v.position) ? ctx.nameOf(v.position) : W.spokenName(v.outside)}`,
    known(mhz) ? W.spokenFrequency(mhz) : null].filter(Boolean).join(', ') + when(v.at, ctx));
}

const WORDS = Object.freeze({ surface: surfaceWords, pattern: patternWords, clearance: clearanceWords, lateral: lateralWords, vertical: verticalWords, speed: speedWords, frequency: frequencyWords });

const isSame = (was, fact) => Boolean(was) && was.state === fact.state && sameValues(was.values, fact.values);

/**
 * @param {Record<string, { state, values }|null>} before the facts instructed, as the pilot last heard them; null for one that
 *   was given again as it was, which is then said whole
 * @param {Record<string, { state, values }>} now the strip's facts
 * @param {object} ctx see the head
 * @returns {{ text: string|null, wordless: string[] }} no text: nothing (more) to say
 */
function readbackOf(before, now, ctx) {
  const said = { runway: [], route: [], altitude: [], speed: [], code: [], frequency: [], asks: [], wordless: [], isLimitOnly: false };
  const changed = Object.keys(before).filter(fact => !isSame(before[fact], now[fact]));
  for (const [fact, words] of Object.entries(WORDS)) if (changed.includes(fact)) words(before[fact], now[fact], said, ctx, now, changed);
  if (ctx.leavingFix && said.route.length) said.route.push(`LEAVING ${ctx.placeName(ctx.leavingFix)}`); // AIM 5-3-3 a 7
  said.wordless.push(...changed.filter(fact => !WORDS[fact]));
  const parts = [...said.runway, ...said.route, ...said.altitude, ...said.speed, ...said.code, ...said.frequency, ...said.asks];
  return { text: parts.length ? W.asSentence([...parts, ctx.callsign].join(', ')) : null, wordless: said.wordless };
}

/** The altitude the aircraft is at: the assigned one when it is as good as there, else what the altimeter shows. */
function levelNow({ vertical: { values: { alt } } }, ctx) {
  const isThere = known(alt) && direction(alt, ctx) === null;
  return W.spokenAltitude(isThere ? alt : Math.round(ctx.altFt / 100), ctx.transitionAltFt);
}

/** On reaching a holding fix or the clearance limit: time and altitude (AIM 5-3-3 a 6). Null while the altitude is not known. */
function fixReportOf(fix, atMs, facts, ctx) {
  if (ctx.altFt === null) return null;
  return W.asSentence([`${ctx.placeName(fix)} AT ${W.spokenTime(atMs)}`, levelNow(facts, ctx), ctx.callsign].join(', '));
}

/** @returns {string|null} the first call on a new frequency; null while the aircraft's altitude is not known */
function checkInOf(pos, facts, ctx) {
  if (ctx.landed) return W.asSentence([ctx.nameOf(pos), ctx.callsign, ...onTheGround(ctx.roleOf(pos), ctx.landed)].join(', '));
  if (ctx.outbound) return requestOf(pos, ctx);
  if (ctx.altFt === null) return null;
  const to = facts.vertical.values.alt;
  const say = (alt) => W.spokenAltitude(alt, ctx.transitionAltFt);
  const way = known(to) ? direction(to, ctx) : null;
  const altitude = way ? `LEAVING ${levelNow(facts, ctx)}, ${way}ING TO ${say(to)}` : levelNow(facts, ctx);
  return W.asSentence([ctx.nameOf(pos), ctx.callsign, ...arriving(ctx.roleOf(pos), altitude, ctx.inbound)].join(', '));
}

const REQUESTS = Object.freeze({
  CLEARANCE: ({ to }, ctx) => [to ? `I F R TO ${ctx.placeName(to)}` : 'I F R', 'READY TO COPY'],
  TAXI: () => ['READY TO TAXI'],
  TAKEOFF: ({ end }) => [`HOLDING SHORT OF ${W.spokenRunway(end)}`, 'READY FOR DEPARTURE'],
});
/** What one that is to take off asks the Position for (AIM 4-2-3 a 1); with nothing to ask for, its callsign. */
function requestOf(pos, ctx) {
  return W.asSentence([ctx.nameOf(pos), ctx.callsign, ...(REQUESTS[ctx.outbound?.wants]?.(ctx.outbound, ctx) ?? [])].join(', '));
}

/** What one that has landed says after its callsign. */
const onTheGround = (role, { end, isOff }) =>
  [`${isOff ? 'CLEAR OF' : 'ON'} ${W.spokenRunway(end)}`, ...(role === ROLES.GC ? ['TAXI TO PARKING'] : [])];

/** What follows the callsign in a first call: the altitude, and what an arrival tells an approach control or a tower besides,
 * also that it went around (AIM 5-4-21). */
function arriving(role, altitude, inbound) {
  if (inbound === null || ![ROLES.AP, ROLES.LC].includes(role)) return [altitude];
  const { isMissed, nm, dir, letter, approach } = inbound;
  if (isMissed && role === ROLES.LC) return ['GOING AROUND'];
  const miles = role === ROLES.AP && nm > 10 ? Math.round(nm / 5) * 5 : nm;
  const place = `${W.spokenNumber(miles)} ${miles === 1 ? 'MILE' : 'MILES'} ${DIRECTIONS[dir]}`;
  const wish = approach && approachName(approach.type, approach.runwayEnd);
  if (role === ROLES.LC) return [place, approach?.isCleared ? wish : null, 'FULL STOP'].filter(Boolean);
  return [place, altitude, letter && `INFORMATION ${W.spelled(letter)}`, isMissed && 'MISSED APPROACH', approach?.isCleared ? wish : `REQUEST ${wish ?? 'APPROACH'}, FULL STOP`].filter(Boolean);
}

const goingAroundOf = (ctx) => W.asSentence(`GOING AROUND, ${ctx.callsign}`);
/** P/CG UNABLE: what of it, as the engine refused it (flight/refusal.js). */
function unableOf({ refusal, detail, runwayEnd }, ctx) {
  if (refusal === 'UNABLE_RUNWAY') return unableRunwayOf(runwayEnd, ctx);
  const what = { UNABLE_TAXI: () => ` TAXI VIA ${detail.split(' ').map(W.spelled).join(', ')}`, UNABLE_STAND: () => ` PARKING ${W.spelled(String(detail))}` }[refusal]?.() ?? '';
  return W.asSentence(`UNABLE${what}, ${ctx.callsign}`);
}

/** With the approach it asks for instead where there is one. */
function unableRunwayOf(runwayEnd, ctx) {
  const wish = ctx.inbound?.approach;
  const other = wish && !wish.isCleared && wish.runwayEnd !== runwayEnd ? [`REQUEST ${approachName(wish.type, wish.runwayEnd)}`] : [];
  return W.asSentence([`UNABLE ${W.spokenRunway(runwayEnd)}`, ...other, ctx.callsign].join(', '));
}
const establishedOf = (ctx) => W.asSentence(`ESTABLISHED, ${ctx.callsign}`);
const clearOf = (runwayEnd, ctx) => W.asSentence(`CLEAR OF ${W.spokenRunway(runwayEnd)}, ${ctx.callsign}`);

/** What an arrival or a departure tells whoever listens on the tower's frequency while nobody works it (AIM 4-1-9 g 1), `field` first and last. */
const ANNOUNCED = Object.freeze({
  INBOUND: ({ nm, dir, type, end }) => `${W.spokenNumber(nm)} MILES ${DIRECTIONS[dir]}, ${approachName(type, end)}, FULL STOP`,
  FINAL: ({ nm, end }) => `${W.spokenNumber(nm)} MILE FINAL, ${W.spokenRunway(end)}, FULL STOP`,
  MISSED: ({ end }) => `GOING AROUND, ${W.spokenRunway(end)}`,
  CLEAR: ({ end }) => `CLEAR OF ${W.spokenRunway(end)}`,
  DEPARTS: ({ end }) => `DEPARTING ${W.spokenRunway(end)}`,
});
function announcementOf(kind, said, ctx) {
  const field = ctx.placeName(said.field);
  return W.asSentence(`${field} TRAFFIC, ${ctx.callsign}, ${ANNOUNCED[kind](said)}, ${field}`);
}

module.exports = { requestOf, announcementOf, QUIET, isSame, readbackOf, checkInOf, fixReportOf, goingAroundOf, clearOf, establishedOf, unableOf };
