'use strict';

// What the flows ask and wait for (flows.json `look`), and when an action is done, read from the deck: jobs.js's board. Pure.
//   boardOf(deck, { needs, use, going, now, think })   { needs, isGone, areThere, eta, look, isDone, standsMs }
//   begun(values, order, deck, now)   the values once that action has begun: chocks, bars, hoses and what a jet still needs

const G = require('../geometry.js');
const M = require('../movers.js');
const { leadIn } = require('../pilot-way.js');
const { isDone: isAtEnd, PASSED_M, OFF_M } = require('../directing.js');
const { isTowOver } = require('../tows.js');
const { onLift } = require('../lifts.js');
const { isLineThere, isAtStern } = require('./sweep.js');
const { inTurn, keyOf, stepOf, roleOf } = require('./state.js');
const { unitOf, placeOfJet } = require('./places.js');
const { isTowed } = require('./needs.js');
const { isPastime, isPastimeOver, isLongEnough, isRested } = require('./pastimes.js');

const S = 1000, WORK_MS = Object.freeze({ H: 15 * S, C: 15 * S, O: 10 * S, W: 120 * S }), FULL_MS = 180 * S, AT_CATAPULT_MS = 18 * S, STOPPED_MS = 8 * S, SIGNAL_MS = 4 * S, THERE_M = 1, OTHER_BAR_MS = 90 * S, SOON_M = 45, WIRES_M = 30;

const barFor = (type) => type;
const isTowEnded = (deck, side, now) => deck.jets[side]?.state !== 'TOWED' || isTowOver(deck, side, now) || (deck.towed[side]?.isStuck ?? false);

/** Who shows him the way now, and whether his stretch is over. */
function isStretchOver(job, u, now) {
  const g = job.guide;
  if (!g || !u) return true;
  const { alongM, offM } = leadIn(g.way, u);
  if (g.stoppedAt) return now - g.stoppedAt >= (g.isToCatapult ? AT_CATAPULT_MS : STOPPED_MS);
  return offM > OFF_M || g.postedFor !== g.i || (g.i < g.untilM.length - 1 && alongM > g.untilM[g.i] - PASSED_M);
}

function lookAt(deck, { use, going, now, think, next }, { of, is }, job, f) {
  const id = isPastime(job) ? deck.crew.people[Object.values(job.posts)[0]].job : null, side = job.about, jet = deck.jets[side], u = unitOf(deck, side), its = going.find(g => g.side === side), tug = deck.crew.tools[job.tools.TRACTOR];
  if (is === 'LONG ENOUGH') return isLongEnough(id, job, f, now);
  if (is === 'RESTED') return isRested(id, job, now);
  const near = (no) => { const [cf, r] = deck.plan.catapults[no]; return deck.units.find(x => G.gap(x, { f: cf, r }) < SOON_M && going.some(g => g.isToCatapult && g.no === no && g.unit === x.unit)) ?? null; };
  const wired = () => deck.units.find(x => x.isLanded && x.unit !== 900 && G.isInLandingArea(deck.plan, x) && !going.some(g => g.unit === x.unit && deck.crew.jobs[`G${g.side}`]?.guide?.i > 0)) ?? null;
  switch (`${of} ${is.split(':')[0]}`) {
    case 'claim ': return job.kind === 'T' ? next?.side === side || think('start', { use, now, only: [side] })?.side === side : job.kind === 'G' ? Boolean(job.guide) : true;
    case 'H ON THE TRACTOR': return tug.state !== null;
    case 'H aircraft type': return tug.state === (jet ? barFor(jet.type) : tug.state);
    case 'H CONNECTED': return job.kind === 'T';
    case 'C OFF': return deck.crew.off[side] <= now || (u?.isLanded ?? false);
    case 'J what it needs': return now - f.since >= FULL_MS;
    case 'J STANDING': return jet?.state !== 'TOWED';
    case 'O CONNECTED': return deck.crew.tools[job.tools.HOSE].state === 'CONNECTED';
    case 'Z SENT': return job.kind === 'S' ? near(side) !== null : Boolean(its);
    case 'Z NONE': return job.kind === 'V' ? !going.some(g => g.side === side) : !its || Boolean(job.guide?.stoppedAt && !its.isToCatapult);
    case 'Z after parking': return deck.pumped.includes(side);
    case 'Z still coming': return job.kind === 'S' ? near(side) === null : job.guide !== undefined && job.guide !== null;
    case 'A ON CATAPULT': return Boolean(job.guide?.isToCatapult && job.guide.stoppedAt);
    case 'A IN THE WIRES': return wired() !== null;
    case 'A COLD': return u?.hasEngines === false;
    case 'A GONE': return u === null;
    case 'A speed': return true;
    case 'A ROLLING': { const w = wired(); return !w || G.gap(w, { f: deck.plan.landingArea.f, r: deck.plan.landingArea.r }) > WIRES_M; }
    case 'Y LAUNCHING': return use.launching.includes(side);
    case 'Y jet of its crew': return near(side) === null;
    case 'M THERE': return Object.values(job.posts).every(id => isThere(deck, id, now));
    case 'M AT THE STERN': return isAtStern(deck, Object.values(job.posts));
    case 'D CLOSED': return use.isLandingAreaClosed;
    case 'E AT DECK': return deck.lifts[side]?.state === 'AT_DECK' && !onLift(deck, side).sides.some(s => deck.jets[s].isBelow);
    default: throw new Error(`nobody answers ${of} ${is}`);
  }
}

const moverOf = ({ crew }, id) => crew.people[id] ?? crew.tools[id];
const isThere = (deck, id, now) => { const m = moverOf(deck, id); return m.goal !== null && G.gap({ ...M.placeOf({ ...m, role: roleOf(deck.crew, id) }, now) }, m.goal) < THERE_M && !M.isMoving({ ...m, role: roleOf(deck.crew, id) }, now); };

function isActionDone(deck, now, s, job, f, ids) {
  if (s.act === 'work') return now - f.since >= WORK_MS[s.thing];
  if (s.act === 'signal') return job.kind === 'G' && f.step === 'guide' ? isStretchOver(job, unitOf(deck, job.about), now) : s.late === undefined ? now - f.since >= SIGNAL_MS : s.what === 'stop' ? false : now - f.since >= 60 * S;
  if (s.act !== 'go') return true; // told, and it is so
  if (f.flow === 'T' && f.step === 'pull') return !isTowed(deck.jets[job.about]) || (deck.jets[job.about].state === 'TOWED' && isTowEnded(deck, job.about, now));
  if (job.kind === 'FOD') return isLineThere(deck, ids, keyOf(job), now - f.since, f.step === 'line', now);
  if (isPastime(job) && ids.every(id => moverOf(deck, id).goalOf === keyOf(job) && moverOf(deck, id).goal === null)) return true;
  const key = keyOf(job), who = job.kind === 'G' && f.step === 'post' ? inTurn(job).slice(0, 1) : ids;
  return who.every(id => moverOf(deck, id).goalOf === key && isThere(deck, id, now));
}

function boardOf(deck, at) {
  const { needs, now, use } = at, { idsOf } = at;
  return {
    needs: () => needs,
    isGone: (job) => (isPastime(job) ? isPastimeOver(deck, use, job, now) : ['N', 'G', 'V'].includes(job.kind) ? unitOf(deck, job.about) === null || unitOf(deck, job.about).isCrashed === true : job.kind === 'T' ? !isTowed(deck.jets[job.about]) && !['SAFE'].includes(stepOf(job)?.flow) && stepOf(job)?.step !== 'pull' : ['U', 'L'].includes(job.kind) ? stepOf(job)?.flow !== 'HOSE' && stepOf(job)?.step !== 'home' && !placeOfJet(deck, job.about) : false),
    areThere: () => true, // each flow brings its own people where they begin
    eta: (id, need, post, has) => {
      const tool = deck.crew.tools[id];
      if (tool?.what === 'HOSE') return 0;
      const m = { ...moverOf(deck, id), role: roleOf(deck.crew, id) };
      const fits = tool?.what !== 'TRACTOR' || !deck.jets[need.about] || tool.state === deck.jets[need.about].type;
      if (post?.id === 'bar' && has?.TRACTOR && deck.jets[need.about]?.at && deck.crew.tools[has.TRACTOR].state !== deck.jets[need.about].type) { // the bar has to be changed: to the rack, then with it to the jet
        const [f, r] = deck.plan.teams.rack, rack = { f, r };
        return (G.gap(M.placeOf(m, now), rack) + G.gap(rack, deck.jets[need.about].at)) / M.FAST[m.role] * S;
      }
      const to = need.kind === 'S' ? null : need.kind === 'ELEV' ? deck.plan.elevators[need.about].opening[0] : null, p = to ? { f: to[0], r: to[1] } : ['T', 'U', 'L', 'G', 'N', 'V', 'WATCH', 'CRASH'].includes(need.kind) ? placeOfJet(deck, need.about) : null;
      return (p ? G.gap(M.placeOf(m, now), p) / M.FAST[m.role] * S : 0) + (fits ? 0 : OTHER_BAR_MS);
    },
    look: (look, job, f) => lookAt(deck, at, look, job, f),
    isDone: (s, job, f) => isActionDone(deck, now, s, job, f, idsOf(job, s.who)),
    standsMs: (job) => { const g = job.guide; return g?.stoodSince ? now - g.stoodSince : 0; },
  };
}

function begun(values, order, now) {
  const job = values.jobs[order.job], tool = (what, state) => ({ ...values, tools: { ...values.tools, [job.tools[what]]: { ...values.tools[job.tools[what]], state } } });
  if (job?.guide && order.flow === 'G' && order.step === 'post') return { ...values, jobs: { ...values.jobs, [order.job]: { ...job, guide: { ...job.guide, postedFor: job.guide.i } } } }; // they go to their places for this stretch
  if (!job || order.act !== 'work') return values;
  const { thing, state } = order, side = job.about;
  if (thing === 'C') { const { [side]: _, ...off } = values.off; return { ...values, off: state === 'OFF' ? { ...off, [side]: now + WORK_MS.C } : off }; }
  if (thing === 'H') return state === 'STOWED' ? tool('TRACTOR', null) : order.flow === 'BAR' ? tool('TRACTOR', 'NEXT') : values;
  if (thing === 'O') return tool('HOSE', state);
  return values;
}

module.exports = { boardOf, begun, isTowEnded, isThere };
