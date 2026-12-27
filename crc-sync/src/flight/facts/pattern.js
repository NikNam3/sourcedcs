'use strict';

// pattern: a flight in a tower's traffic pattern (docs/wip/DES-STATE-MODEL.md §5.2 pattern; STATE-MODEL-PLAN-S1 Task 6).
//   values { leg, seq, reports: string[] }
//   leg      IN_PATTERN only: one of LEGS (the rectangular pattern, AIM 4-3-3, and the overhead's INITIAL, BREAK,
//            HIGHKEY, LOWKEY)
//   seq      the landing sequence number (3-8-1), any state but NONE, which it makes INBOUND: an instrument arrival gets one too; cleared by a go-around (it re-sequences),
//            closed traffic and a departure
//   reports  requested reports, "R INITIAL", "R TARSU" (TBL 2-3-12 RP, RX), in any state: whoever controls the flight asks for
//            one, and an instrument arrival has no pattern. Kept until the flight leaves. "R ESTABLISHED" is on the final approach
//            course (P/CG ESTABLISHED), the one report a simulated pilot makes (voices/arrival-calls.js)
// Rulings: Ruling M8 (enter from NONE: an arrival is told "enter left downwind" before it is in any pattern, and no
// entry makes INBOUND); enter also from GO_AROUND and DEPARTING (3-8-1 "GO AROUND (additional instructions as
// necessary)", commonly a pattern entry, and a departure told to re-enter; final review 1 #9), questions.md Q15 (goAround from NONE: an IFR arrival with no pattern goes around too), Q13 (`field` is the
// argument the grammar adds so the writer rule finds the runway owner), Q4 (an argument-free kind into its own state
// is BAD_TRANSITION).

const { defineFact, checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { whileLanding } = require('../pilot-word.js');
const { keysProblem } = require('./values-check.js');

const STATES = ['NONE', 'INBOUND', 'IN_PATTERN', 'GO_AROUND', 'CLOSED_TRAFFIC', 'DEPARTING'];
const LEGS = require('./pattern-legs.js');
const { ESTABLISHED } = require('./pattern-reports.js');
const NOT_NONE = STATES.filter(s => s !== 'NONE');
const ro = { by: 'runwayOwner' };
const roOrWorld = [ro, { by: 'world' }];

const bad = (detail) => refuse('BAD_ARGS', { detail });
const empty = () => ({ leg: null, seq: null, reports: [] });

/**
 * One kind: its args (plus the optional `field`), its from-states, and what it makes.
 * @param {string[]} required arg keys besides `field`
 * @param {string[]} from
 * @param {(fact, args) => object} make the next `{ state, values }` or a refusal
 */
function kind(required, from, make) {
  return (fact, args) => {
    const refusal = checkArgs(args, { required, optional: ['field'] });
    if (refusal) return refusal;
    if (args.field !== undefined && (typeof args.field !== 'string' || !args.field)) return bad('field is a field id');
    if (args.leg !== undefined && !LEGS.includes(args.leg)) return bad(`leg ${args.leg}`);
    if (!from.includes(fact.state)) return refuse('BAD_TRANSITION', { detail: `from ${fact.state}` });
    return make(fact, args);
  };
}

/** Into `state` with the reports kept and leg and sequence cleared. */
const to = (state) => (fact) => ({ state, values: { ...empty(), reports: fact.values.reports } });

function sequence(fact, { seq }) {
  if (!Number.isInteger(seq) || seq < 1) return bad('seq is a number from 1');
  return { state: fact.state === 'NONE' ? 'INBOUND' : fact.state, values: { ...fact.values, seq } };
}

function report(fact, { report: what }) {
  if (typeof what !== 'string' || !what.trim()) return bad('report is text');
  const reports = fact.values.reports.includes(what) ? fact.values.reports : [...fact.values.reports, what];
  return { state: fact.state, values: { ...fact.values, reports } };
}

function check({ state, values: v }) {
  const keys = keysProblem(v, ['leg', 'seq', 'reports']);
  if (keys) return keys;
  if (state === 'IN_PATTERN' ? !LEGS.includes(v.leg) : v.leg !== null) return `leg in ${state}`;
  if (v.seq !== null && (state === 'NONE' || !Number.isInteger(v.seq) || v.seq < 1)) return 'seq';
  if (!Array.isArray(v.reports) || !v.reports.every(r => typeof r === 'string' && r)) return 'reports';
  return null;
}

module.exports = defineFact({
  name: 'pattern',
  states: STATES,
  initial: () => ({ state: 'NONE', values: empty() }),
  transitions: {
    inbound: kind([], ['NONE'], to('INBOUND')),
    enter: kind(['leg'], ['NONE', 'INBOUND', 'CLOSED_TRAFFIC', 'GO_AROUND', 'DEPARTING'], (fact, { leg }) => ({ state: 'IN_PATTERN', values: { ...fact.values, leg } })),
    leg: kind(['leg'], ['IN_PATTERN'], (fact, { leg }) => ({ state: 'IN_PATTERN', values: { ...fact.values, leg } })),
    sequence: kind(['seq'], STATES, sequence),
    goAround: kind([], STATES.filter(s => s !== 'GO_AROUND'), to('GO_AROUND')),
    closed: kind([], ['IN_PATTERN', 'GO_AROUND', 'DEPARTING'], to('CLOSED_TRAFFIC')),
    depart: kind([], STATES.filter(s => s !== 'DEPARTING'), to('DEPARTING')),
    report: kind(['report'], STATES, report),
    leave: kind([], NOT_NONE, () => ({ state: 'NONE', values: empty() })),
  },
  writers: {
    inbound: ro, enter: ro, leg: ro, sequence: ro, goAround: roOrWorld, closed: ro, depart: roOrWorld, report: [{ by: 'controlHolder' }, ro], leave: roOrWorld,
  },
  cites: {
    inbound: 'DES §5.2 pattern',
    enter: 'AIM 4-3-3; after a go-around 3-8-1',
    leg: 'AIM 4-3-3',
    sequence: '3-8-1',
    goAround: 'P/CG GO AROUND, 3-8-1 (GO AROUND phraseology)',
    closed: 'AIM 4-3-3',
    depart: '3-8-2',
    report: 'TBL 2-3-12 RP, RX',
    leave: 'DES §5.2 pattern',
  },
  pilot: {
    depart: 'NOTHING', leave: 'NOTHING',
    inbound: 'CANNOT', enter: 'CANNOT', leg: 'CANNOT', sequence: whileLanding('SAYS'), goAround: whileLanding('FLIES'), closed: 'CANNOT',
    report: (args, q) => (args.report === ESTABLISHED ? whileLanding('SAYS')(args, q) : 'CANNOT'),
  },
  persist: { version: 1, check },
});
