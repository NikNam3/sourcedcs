'use strict';

// Whether every action of a line still stands after the next one (docs/wip/STRIP-LINE.md rules 5 and 6, H290). An action
// states the instructions it wrote: the values below of the flight's facts that it changed to something or said again as
// they were, and the handoff it offered. When a later action takes one away
//   it is dropped     where the earlier instruction only leads to the later one (LEADS_TO)
//   it is said again  a crossing a new altitude cancelled (4-5-7, against 4-3-2 e) and a speed an approach or a via
//                     clearance cancelled (5-7-1 e "unless restated"): said in one line, both are meant
//   it is refused     otherwise: REPLACES_EARLIER
//   statedBy(step, subjectId)           the instructions step { parsed, before, world } states: [{ fact, key, value }],
//                                       an offer as { fact: null, key: 'offer', value: the request's id }
//   stands(said, world, subjectId)      whether one of them still does
//   lossOf(earlier, later, said)        'dropped' | 'again' | 'refused'

const { sameValues } = require('../facts/values-check.js');

/** The instructions a controller gives, by fact. A state or a list that follows from them is not one. */
const INSTRUCTIONS = Object.freeze({
  vertical: ['state', 'alt', 'lo', 'hi', 'crossings', 'expectAlt'],
  lateral: ['route', 'sid', 'heading', 'fix', 'hold', 'area', 'approach', 'instruction'],
  speed: ['kt', 'mach'],
  surface: ['runwayEnd', 'landingType'],
  frequency: ['position', 'outside'],
});

/** later kind: the lateral kinds that lead to it (5-9-1, 5-9-4 a vector to final; 4-8-1; 4-6-1; 4-8-12). */
const LEADS_TO = Object.freeze({
  approach: ['heading', 'runwayHeading', 'direct'],
  hold: ['direct'],
  climbOut: ['approach'],
});

/** The offers of the flight's control that `step` made. */
const offersOf = ({ before, world }, subjectId) => Object.values(world.requests)
  .filter(r => r.subjectId === subjectId && r.fact === 'control' && !Object.hasOwn(before.requests, r.id));

const isEmpty = (x) => x === null || x === undefined || (Array.isArray(x) && x.length === 0);
const valueOf = (fact, key) => (key === 'state' ? fact.state : fact.values[key]);
const factsOf = (world, id) => world.flights[id]?.facts ?? {};

/** See the head of this file. */
function statedBy({ parsed, before, world }, subjectId) {
  const [was, now] = [factsOf(before, subjectId), factsOf(world, subjectId)];
  const said = offersOf({ before, world }, subjectId).map(r => ({ fact: null, key: 'offer', value: r.id }));
  for (const [fact, keys] of Object.entries(INSTRUCTIONS)) {
    if (!now[fact] || now[fact] === was[fact]) continue;
    for (const key of keys) {
      const value = valueOf(now[fact], key);
      const named = parsed.fact === fact && sameValues(parsed.args?.[key], value);
      if (isEmpty(value) || (!named && sameValues(value, valueOf(was[fact], key)))) continue;
      if (key !== 'crossings') said.push({ fact, key, value });
      else said.push(...value.filter(c => !was[fact].values.crossings.some(o => sameValues(o, c))).map(c => ({ fact, key, value: c })));
    }
  }
  return said;
}

/** See the head of this file. */
function stands({ fact, key, value }, world, subjectId) {
  if (key === 'offer') return world.requests[value].state !== 'WITHDRAWN';
  const now = valueOf(factsOf(world, subjectId)[fact], key);
  return key === 'crossings' ? now.some(c => sameValues(c, value)) : sameValues(now, value);
}

/** See the head of this file. */
function lossOf(earlier, later, { fact, key }) {
  if (fact === 'lateral' && later.parsed.fact === 'lateral' && LEADS_TO[later.parsed.kind]?.includes(earlier.parsed.kind)) return 'dropped';
  if (key === 'crossings' && later.parsed.kind !== 'restrict') return 'again';
  return fact === 'speed' && later.parsed.fact !== 'speed' ? 'again' : 'refused';
}

module.exports = { statedBy, stands, lossOf };
