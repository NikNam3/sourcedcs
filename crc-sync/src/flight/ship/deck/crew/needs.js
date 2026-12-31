'use strict';

// What is to be done on a flight deck now, each thing one need for the deck chief (schedule.js). Pure.
//   needsOf(deck, { use, going, windows, next, now })   [{ id, kind, about, dueAt, notBefore?, frees }]
//     going  the pilots who are led somewhere (deck-due.js) · next  the jet the next tow is for, null: none has a way · windows  [{ id, kind, startAt }] those to come
//   servicesFor(deck)   the fact's `needs` as they should be: what each jet that landed has still to get

const { unitOf } = require('./places.js');
const { onLift } = require('../lifts.js');
const { onBar, standingOn } = require('../crew-near.js');
const { isNearer } = require('../outline.js');
const { barOn, barOnTool, isWithBar, isInHand, racksWith } = require('./bars.js');
const { chocksOf, isLoose } = require('./chocks.js');
const G = require('../geometry.js');

const MIN = 60_000, ARMED = Object.freeze(['FA18', 'F14']), WALK_FROM = 45 * MIN, WALK_UNTIL = 15 * MIN, TEAMS_APART_M = 9, NARROW_M = 1.5;

const AT_A_JET = Object.freeze(['T', 'U', 'L']); // the planned work at one jet, for HANDLER's `first`
const isPumped = (deck, side) => deck.pumped?.includes(side) ?? false;
const isParked = (deck, side) => { const j = deck.jets[side]; return j?.state === 'STANDING' && j.queue === null && !j.isBelow; };
/** A jet that waits for a tow, or is on it. */
const isTowed = (jet) => jet && ((jet.state === 'STANDING' && jet.queue !== null) || jet.state === 'TOWED');

function servicesFor(deck) {
  const { jets, crew } = deck, out = {};
  for (const [side, j] of Object.entries(jets)) {
    const isBusy = Object.values(crew.jobs).some(x => x.about === side && ['U', 'L'].includes(x.kind)), has = crew.needs[side];
    if (has) { if (isBusy || isPumped(deck, side) || !['OUT', 'HANGAR', 'LOST'].includes(j.state)) out[side] = has; } else if ((j.isLanded && j.state === 'STANDING') || isPumped(deck, side)) out[side] = ARMED.includes(j.type) ? ['FUEL', 'ARM'] : ['FUEL'];
  }
  return out;
}

/** Two teams have no room at jets whose noses are side by side: the second comes when the first has rolled. */
const hasRoom = ({ jets, crew }, side) => Object.values(crew.jobs).every(j => j.kind !== 'T' || jets[j.about]?.state !== 'STANDING' || G.gap(onBar(jets[j.about].at && { ...jets[j.about].at, type: jets[j.about].type }, 0), onBar({ ...jets[side].at, type: jets[side].type }, 0)) >= TEAMS_APART_M);
/** A jet that stands in the wires while others are to land: at once, and with the bar of the tractor on standby if it has none. */
const isInWires = ({ plan, jets }, use, side) => !use.isLandingAreaClosed && jets[side].state === 'STANDING' && G.isInLandingArea(plan, jets[side].at);
const canStandbyTow = ({ jets, crew }, side) => barOn(crew, side) === null && Object.entries(crew.tools).some(([id, t]) => (t.job === null || (t.job === 'HOT' && !isInHand(crew, 'HOT'))) && barOnTool(crew, id)?.[1].type === jets[side].type);
function tows(deck, use, next) {
  const { jets, crew } = deck;
  return Object.keys(jets).filter(s => isTowed(jets[s]) && (jets[s].state === 'STANDING' || crew.jobs[`T${s}`])).map((s) => {
    const isNow = isInWires(deck, use, s), isReady = s === next && hasRoom(deck, s) && (isWithBar(crew, s) || (isNow && canStandbyTow(deck, s)));
    return { id: `T${s}`, kind: 'T', about: s, dueAt: null, isNow, ...(isReady || crew.jobs[`T${s}`] ? {} : { notBefore: Infinity }) };
  });
}
/** Every cold jet on deck gets a bar (CV NATOPS 7.4.5); the tow that waits for it makes it as urgent as itself. */
function bars(deck, use) {
  const { jets, crew } = deck;
  return Object.keys(jets).filter(s => jets[s].state === 'STANDING' && !crew.jobs[`T${s}`] && (crew.jobs[`PUT${s}`] || (barOn(crew, s) === null && !(isInWires(deck, use, s) && canStandbyTow(deck, s)))))
    .map(s => ({ id: `PUT${s}`, kind: 'PUT', about: s, dueAt: null, frees: isTowed(jets[s]) ? [`T${s}`] : [], ...(crew.jobs[`PUT${s}`] || racksWith(deck, jets[s].type, jets[s].at).length ? {} : { notBefore: Infinity }) }));
}

/** One jet gets one thing at a time, never fuel and weapons together (CV NATOPS 6.4), and none while it is towed or led. */
function services(deck) {
  const { crew } = deck;
  return Object.entries(crew.needs).filter(([side, what]) => what.length && (isPumped(deck, side) || isParked(deck, side))).flatMap(([side, [what]]) => (what === 'FUEL' ? [{ id: `U${side}`, kind: 'U', about: side, dueAt: null }] : isPumped(deck, side) ? [] : [{ id: `L${side}`, kind: 'L', about: side, dueAt: null }]));
}

/** A tractor that nobody has still has the bar it stood by with: they take it off. */
const isBarLeft = ({ crew }) => Object.entries(crew.tools).some(([id, t]) => (t.job === null || t.job === 'HOT') && barOnTool(crew, id) !== null);

const isCrashed = (deck, side) => deck.jets[side].state === 'OUT' && unitOf(deck, side)?.isCrashed === true;
const crashes = (deck, now) => Object.keys(deck.jets).filter(s => isCrashed(deck, s)).map(s => ({ id: `CRASH${s}`, kind: 'CRASH', about: s, dueAt: now }));

/** Two walk at the wing tips where a towed jet comes closer than that to another one (CV NATOPS 7.4.3). */
function narrow(deck) {
  const { jets } = deck, isNarrow = (s) => { const mine = { ...jets[s].to, type: jets[s].type }; return standingOn(deck).some(o => o.side !== s && G.gap(o, mine) < 60 && isNearer(o, mine, NARROW_M)); };
  return Object.keys(jets).filter(s => jets[s].state === 'TOWED' && jets[s].to && (deck.crew.jobs[`W${s}`] || isNarrow(s))).map(s => ({ id: `W${s}`, kind: 'WATCH', about: s, dueAt: null }));
}

function pilots(deck, going, now) {
  const { jets, crew } = deck, led = going.filter(g => unitOf(deck, g.side) && !g.isThere && !isCrashed(deck, g.side));
  const out = Object.keys(jets).filter(s => jets[s].state === 'OUT' && unitOf(deck, s) && !isCrashed(deck, s)), isTold = (s) => going.some(g => g.side === s && g.isToCatapult), isRunning = (s) => { const u = unitOf(deck, s); return u.hasEngines === true && !u.isLanded; };
  return [...led.map(g => ({ id: `G${g.side}`, kind: 'G', about: g.side, dueAt: now })),
    ...out.filter(s => !crew.jobs[`T${s}`] && (crew.jobs[`N${s}`] || (chocksOf(crew, s).state === 'ON' && (isWithBar(crew, s) || isRunning(s) || isTold(s))))).map( // his bar comes off as soon as he is in it, long before he is sent
      s => ({ id: `N${s}`, kind: 'N', about: s, dueAt: now })),
    ...out.filter(s => (crew.jobs[`V${s}`] || isLoose(crew, s)) && isPumped(deck, s)).map(s => ({ id: `V${s}`, kind: 'V', about: s, dueAt: now }))];
}

/** What a walk asked for by hand is about: each one by itself. */
const handWalk = (askedAt) => `HAND ${askedAt}`;
function walk(deck, windows, use, now) {
  const next = windows.find(w => w.startAt > now), { walked } = deck.crew, asked = deck.asked?.walkAskedAt ?? null, byHandAt = /^HAND /.test(walked ?? '') ? Number(walked.slice(5)) : null;
  if (asked !== null && walked !== handWalk(asked)) return use.isLandingAreaClosed && !use.launching.length ? [{ id: 'FODHAND', kind: 'FOD', about: handWalk(asked), dueAt: now, isFirst: true }] : [];
  const isWalked = walked === (next?.id ?? null) || (next && byHandAt !== null && next.startAt - byHandAt <= WALK_FROM + WALK_UNTIL);
  return next && !isWalked && next.startAt - now <= WALK_FROM && next.startAt - now >= WALK_UNTIL && use.isLandingAreaClosed && !use.launching.length ? [{ id: `FOD${next.id}`, kind: 'FOD', about: next.id, dueAt: next.startAt - WALK_UNTIL + 7 * MIN }] : [];
}

function needsOf(deck, { use, going, windows, next, now }) {
  const lifts = Object.keys(deck.lifts).filter(no => deck.lifts[no].state !== 'AT_DECK' || onLift(deck, no).sides.some(s => deck.jets[s].isBelow));
  return [...use.launching.map(no => ({ id: `S${no}`, kind: 'S', about: no, dueAt: now })), ...(use.isLandingAreaClosed ? [] : [{ id: 'R', kind: 'R', about: 'deck', dueAt: now }]), ...(use.isLandingAreaClosed && !isBarLeft(deck) ? [] : [{ id: 'HOT', kind: 'HOT', about: 'deck', dueAt: now }]),
    ...crashes(deck, now), ...pilots(deck, going, now), ...lifts.map(no => ({ id: `E${no}`, kind: 'ELEV', about: no, dueAt: null })), ...tows(deck, use, next), ...bars(deck, use), ...narrow(deck), ...services(deck), ...walk(deck, windows, use, now)].map(n => ({ frees: [], isFirst: AT_A_JET.includes(n.kind) && Boolean(deck.asked?.first.includes(n.about)), ...n }));
}

/** What HANDLER asked for that is done: inputs for the fact deckFirst. */
function askedDone(deck) {
  const { crew, jets, asked } = deck, isLeft = (s) => isTowed(jets[s]) || crew.needs[s]?.length || Object.values(crew.jobs).some(j => AT_A_JET.includes(j.kind) && j.about === s);
  return [...asked.first.filter(s => !isLeft(s)).map(side => ['done', { side }]), ...(asked.walkAskedAt !== null && crew.walked === handWalk(asked.walkAskedAt) ? [['walked', {}]] : []),
    ...Object.keys(asked.remove).map(Number).filter(unit => !deck.units.some(u => u.unit === unit)).map(unit => ['gone', { unit }])];
}

module.exports = { askedDone, needsOf, servicesFor, isTowed, isParked, isPumped };
