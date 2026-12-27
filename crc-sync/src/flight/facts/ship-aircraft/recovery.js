'use strict';

// recovery, a fact of a ship aircraft: its way back to the deck (state page machine R; CV NATOPS 6.2 to 6.4; ADR 0220). Its altitude
// is the flight's `vertical`, its leg and its going around the flight's `pattern`; that it is aboard or diverted is why the ship
// aircraft ends (ship-aircraft/end.js).
//   NONE  not coming back · CHECKED_IN  it has called · ESTABLISHED  it holds · COMMENCED  on its way down: it holds the ship
// values { friendly, approachAt, approachCase, approach, establishedAt, commencedAt, fuelLb, fuelAt, hookUp, again, zone, wavedOff, doubt, passes }
//   approachAt    its approach time; approachCase the Case its holding place was given for: when the ship's is another one, the place
//                 stands, marked, until MARSHAL gives a new one, and then it is not established there yet (6.3)
//   approach      'A' or 'B', the approach controller · hookUp  touch and goes · again  it lands and launches again
//   establishedAt, commencedAt  since when, for the boards · fuelAt  when its fuel state was said
//   zone          cleared into the ship's zone, without a place in the stack
//   wavedOff      the Air Boss waved it off: the pass is counted already, DCS showing it changes nothing more
//   doubt         jets nobody knew that have landed since it called, unseen: it may be one of them; 0 again when it reports on its way (ship-aircraft/unlocated.js)
//   passes        { bolter, waveOff, touchAndGo }
// friendly, hookUp and again are marks and stand in any state. Kinds: STRIKE `friendly`, `checkIn { fuelLb? }`, `fuel { fuelLb }`;
// MARSHAL `assign { approachAt, approach? }`, `established { fuelLb? }`, `commence { fuelLb? }`; PRIFLY `waveOff`, `spin`,
// `clearZone`, `hook { up }`, `again { on }`; `resume` back to the stack or the tanker; the world `seen` (in her pattern or on final,
// always believed) and `passed { touched }`; effects `delta` and `untime`, a Delta takes its time (6.4.9), `over`, `doubt`, `settle` (one landing fewer) and
// `join { state, values }`, the recovery of the jet that it turned out to be (ship-aircraft/join.js).

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { lands } = require('../../ship/windows.js');
const { runningWindow, caseOf } = require('../../ship/reads.js');
const { isOnDeck, flightOfShipAircraft } = require('../../ship-aircraft/reads.js');
const { assignedLevel } = require('../../read-subject.js');
const { keysProblem, numberOrNull, oneOfOrNull, firstProblem } = require('../values-check.js');

const STATES = Object.freeze(['NONE', 'CHECKED_IN', 'ESTABLISHED', 'COMMENCED']);
const NO_PLACE = Object.freeze({ approachAt: null, approachCase: null, approach: null, zone: false, wavedOff: false, doubt: 0 });
const EMPTY = Object.freeze({ ...NO_PLACE, establishedAt: null, commencedAt: null, friendly: false, fuelLb: null, fuelAt: null, hookUp: false, again: false,
  passes: Object.freeze({ bolter: 0, waveOff: 0, touchAndGo: 0 }) });
const MARKS = Object.freeze(['friendly', 'hookUp', 'again', 'zone', 'wavedOff']);
const APPROACHES = Object.freeze(['A', 'B']);
const LOWEST = Object.freeze({ caseOne: 20, other: 60 });   // hundreds of feet: CV NATOPS 6.2, 6.4.1
const MOST_FUEL_LB = 99_900;

const isFuel = (x) => Number.isInteger(x) && x >= 0 && x <= MOST_FUEL_LB;
const wrong = (detail) => refuse('BAD_TRANSITION', { detail });
const badArgs = (detail) => refuse('BAD_ARGS', { detail });
const be = (state, values) => ({ state, values });
const aircraftOf = (ctx) => ctx.world.shipAircraft[ctx.subjectId];
const shipOf = (ctx) => aircraftOf(ctx).ship;
const caseNow = (ctx) => caseOf(ctx.world, shipOf(ctx));
const withFuel = (v, { fuelLb }, now) => (fuelLb === undefined ? v : { ...v, fuelLb, fuelAt: now });

/** When it began to hold and to come down, as long as it does. */
function timed(out, fact, now) {
  if (out.refusal || !['ESTABLISHED', 'COMMENCED'].some(x => x === out.state || x === fact.state)) return out;
  const since = (state, key) => (out.state !== state ? null : fact.state === state ? fact.values[key] : now);
  const establishedAt = out.state === 'COMMENCED' ? fact.values.establishedAt : since('ESTABLISHED', 'establishedAt');
  return { ...out, values: { ...out.values, establishedAt, commencedAt: since('COMMENCED', 'commencedAt') } };
}

/** A kind from one of `from`: strict args, a fuel state that is one, then `next`. */
const kind = (from, next, spec = {}) => (fact, args, ctx) => checkArgs(args, spec)
  ?? (args.fuelLb !== undefined && !isFuel(args.fuelLb) ? badArgs(`fuel is 0 to ${MOST_FUEL_LB} lb`) : null)
  ?? (from.includes(fact.state) ? timed(next(withFuel(fact.values, args, ctx.now), args, ctx, fact.state), fact, ctx.now) : wrong(`it is ${fact.state}`));
const FUEL = Object.freeze({ optional: ['fuelLb'] });

const deckProblem = (ctx) => (isOnDeck(ctx.world, aircraftOf(ctx)) ? wrong('it is on deck') : null);
const byEye = (ctx) => (caseNow(ctx) === 3 ? wrong('Case III') : null);

const friendly = kind(STATES, (v, args, ctx, state) => (v.friendly ? wrong('it is friendly') : be(state, { ...v, friendly: true })));
const checkIn = kind(['NONE'], (v, args, ctx) => deckProblem(ctx) ?? be('CHECKED_IN', v), FUEL);
const fuel = kind(STATES, (v, args, ctx, state) => be(state, v), { required: ['fuelLb'] });

/** Why it has no altitude to hold at, or null. */
function altitudeProblem(ctx) {
  const lowest = caseNow(ctx) === 1 ? LOWEST.caseOne : LOWEST.other;
  const level = assignedLevel(flightOfShipAircraft(ctx.world, ctx.subjectId)?.facts.vertical.values);
  return level && level.lo >= lowest ? null : refuse('NO_MARSHAL_ALTITUDE', { detail: `${lowest * 100} ft or higher first` });
}

function assignTo(v, { approachAt, approach = v.approach }, ctx, state) {
  if (!Number.isFinite(approachAt) || (approachAt < ctx.now && approachAt !== v.approachAt)) return badArgs('the approach time has passed');
  if (approach !== null && !APPROACHES.includes(approach)) return badArgs(`approach ${APPROACHES.join(' or ')}`);
  const no = altitudeProblem(ctx);
  if (no) return no;
  const holdsThere = state === 'ESTABLISHED' && v.approachCase === caseNow(ctx);
  return be(holdsThere ? 'ESTABLISHED' : 'CHECKED_IN', { ...v, approachAt, approach, approachCase: caseNow(ctx), zone: false });
}
const assign = kind(['CHECKED_IN', 'ESTABLISHED'], assignTo, { required: ['approachAt'], optional: ['approach'] });
const established = kind(['CHECKED_IN'], (v, args, ctx) => be('ESTABLISHED', { ...v, doubt: 0, approachCase: v.approachCase ?? caseNow(ctx) }), FUEL);

const commence = kind(['CHECKED_IN', 'ESTABLISHED'], (v, args, ctx) => {
  if (caseNow(ctx) !== 1 && v.approachAt === null) return refuse('NO_APPROACH_TIME');
  const w = runningWindow(ctx.world, shipOf(ctx));
  if (w && lands(w) && w.state === 'CLOSING') return refuse('RECOVERY_CLOSING', { detail: w.id });
  return be('COMMENCED', { ...v, doubt: 0, approachCase: v.approachCase ?? caseNow(ctx), zone: false });
}, FUEL);
const seen = kind(STATES, (v, args, ctx, state) => (state === 'COMMENCED' && !v.wavedOff ? wrong('it is COMMENCED')
  : be('COMMENCED', { ...v, approachCase: v.approachCase ?? caseNow(ctx), zone: false, wavedOff: false })));

const untime = kind(['CHECKED_IN', 'ESTABLISHED'], (v, args, ctx, state) => be(state, { ...v, approachAt: null }));

const count = (v, what) => ({ ...v, passes: { ...v.passes, [what]: v.passes[what] + 1 } });
const back = (v) => be('CHECKED_IN', { ...v, ...NO_PLACE });

/** After a pass: still on its way down, but one that only practises does not hold a ship whose window is over. */
const afterPass = (v, ctx) => (v.hookUp && runningWindow(ctx.world, shipOf(ctx))?.state !== 'OPEN' ? back(v) : be('COMMENCED', v));
const passed = kind(['COMMENCED'], (v, { touched }, ctx) => {
  if (typeof touched !== 'boolean') return badArgs('touched is true or false');
  const what = !touched ? 'waveOff' : v.hookUp ? 'touchAndGo' : 'bolter';
  return afterPass(v.wavedOff ? { ...v, wavedOff: false } : count(v, what), ctx);
}, { required: ['touched'] });
const waveOff = kind(['COMMENCED'], (v) => (v.wavedOff ? wrong('it is waved off') : be('COMMENCED', { ...count(v, 'waveOff'), wavedOff: true })));

const spin = kind(['COMMENCED'], (v, args, ctx) => byEye(ctx) ?? be('ESTABLISHED', { ...v, wavedOff: false, doubt: 0 }));
const clearZone = kind(['NONE', 'CHECKED_IN', 'ESTABLISHED'], (v, args, ctx) => byEye(ctx) ?? deckProblem(ctx)
  ?? (v.zone ? wrong('it is cleared into the zone') : be('ESTABLISHED', { ...v, ...NO_PLACE, approachCase: caseNow(ctx), zone: true })));
const resume = kind(['COMMENCED'], back);

const HAS_CALLED = Object.freeze(['CHECKED_IN', 'ESTABLISHED', 'COMMENCED']);
const doubt = kind(HAS_CALLED, (v, args, ctx, state) => be(state, { ...v, doubt: v.doubt + 1 }));
const settle = kind(HAS_CALLED, (v, args, ctx, state) => be(state, { ...v, doubt: Math.max(0, v.doubt - 1) }));

/** What the jet did and was told while nobody knew it, added to what was said to this one. */
const join = kind(STATES, (v, { state: its, values: o }, ctx, state) => {
  const isDown = state === 'COMMENCED' || its === 'COMMENCED';
  const both = { ...v, doubt: 0, fuelLb: v.fuelLb ?? o.fuelLb, fuelAt: v.fuelLb === null ? o.fuelAt : v.fuelAt, friendly: v.friendly || o.friendly, hookUp: v.hookUp || o.hookUp, again: v.again || o.again,
    passes: Object.fromEntries(Object.keys(EMPTY.passes).map(k => [k, v.passes[k] + o.passes[k]])) };
  return isDown ? be('COMMENCED', { ...both, approachCase: v.approachCase ?? caseNow(ctx), zone: false, wavedOff: v.wavedOff || o.wavedOff }) : be(state, both);
}, { required: ['state', 'values'] });

/** A mark `key` set as `args[arg]` says. */
const mark = (key, arg) => kind(STATES, (v, args, ctx, state) => {
  if (typeof args[arg] !== 'boolean') return badArgs(`${arg} is true or false`);
  return v[key] === args[arg] ? wrong('it is so') : be(state, { ...v, [key]: args[arg] });
}, { required: [arg] });

function check({ state, values: v }) {
  const problem = firstProblem(keysProblem(v, Object.keys(EMPTY)), numberOrNull('approachAt', v.approachAt),
    ...['establishedAt', 'commencedAt', 'fuelAt'].map(k => numberOrNull(k, v[k])),
    oneOfOrNull('approachCase', v.approachCase, [1, 2, 3]), oneOfOrNull('approach', v.approach, APPROACHES),
    v.fuelLb === null || isFuel(v.fuelLb) ? null : 'fuelLb', MARKS.every(k => typeof v[k] === 'boolean') ? null : 'a mark is not true or false',
    v.passes !== null && typeof v.passes === 'object' ? keysProblem(v.passes, Object.keys(EMPTY.passes)) : 'passes');
  if (problem) return `recovery ${problem}`;
  if (!Object.values(v.passes).every(n => Number.isInteger(n) && n >= 0)) return 'recovery passes';
  if (state === 'NONE' && (v.approachAt !== null || v.approachCase !== null || v.zone)) return 'recovery NONE with a place';
  if (v.zone && state !== 'ESTABLISHED') return `recovery zone in ${state}`;
  if (!Number.isInteger(v.doubt) || v.doubt < 0 || (v.doubt > 0 && state === 'NONE')) return `recovery doubt in ${state}`;
  return v.wavedOff && state !== 'COMMENCED' ? `recovery wavedOff in ${state}` : null;
}

const by = (...roles) => roles.map(role => Object.freeze({ by: 'shipRole', role }));
const [STRIKE, MARSHAL, APPROACH, PRIFLY] = [ROLES.CV_STRIKE, ROLES.CV_MARSHAL, ROLES.CV_APP, ROLES.CV_PRIFLY];
const WORLD = Object.freeze({ by: 'world' });

module.exports = defineFact({
  name: 'recovery',
  states: STATES,
  initial: () => be('NONE', EMPTY),
  transitions: { friendly, checkIn, fuel, assign, established, commence, seen, passed, waveOff, spin, clearZone, resume, delta: kind(['COMMENCED'], back),
    hook: mark('hookUp', 'up'), again: mark('again', 'on'), over: kind(STATES, () => be('NONE', EMPTY)), doubt, settle, join, untime },
  writers: { friendly: by(STRIKE), checkIn: by(STRIKE, MARSHAL, PRIFLY), fuel: by(STRIKE, MARSHAL, APPROACH, PRIFLY), assign: by(MARSHAL),
    established: by(MARSHAL, PRIFLY), commence: by(MARSHAL, APPROACH, PRIFLY), waveOff: by(PRIFLY), spin: by(PRIFLY), clearZone: by(PRIFLY),
    resume: by(MARSHAL, APPROACH, PRIFLY), hook: by(PRIFLY), again: by(PRIFLY), seen: WORLD, passed: WORLD, delta: WORLD, over: WORLD, doubt: WORLD, settle: WORLD, join: WORLD, untime: WORLD },
  cites: { friendly: 'CNATRA P-816', checkIn: 'CNATRA P-816', fuel: 'CNATRA P-816', assign: 'CV NATOPS 6.4.1, 6.3', established: 'CNATRA P-816',
    commence: 'CNATRA P-816; CV NATOPS 6.2', seen: 'local', passed: 'CV NATOPS 6.2.4.5, 6.4.8', waveOff: 'CV NATOPS 4.1.3, 6.2.4',
    spin: 'CV NATOPS 6.2', clearZone: 'CV NATOPS 4.1.3', resume: 'local', delta: 'CV NATOPS 6.4.9', hook: 'local', again: 'CV NATOPS 6.7', over: 'local', doubt: 'local',
    settle: 'local', join: 'local', untime: 'CV NATOPS 6.4.9' },
  persist: { version: 1, check },
});
