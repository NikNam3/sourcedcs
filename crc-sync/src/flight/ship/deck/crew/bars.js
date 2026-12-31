'use strict';

// The tow bars of a flight deck, each a thing of its own (state page H; CV NATOPS 7.4.5): one for each jet, which stays on it while it is cold, and one for the tractor on standby for a landing. Pure.
//   Bar { type, state, since, jet, rack, tool, job }
//     state  STOWED in rack `rack` · CONNECTED `jet` · HOOKED `jet` to the tractor `tool` · ON THE TRACTOR `tool` · CARRIED by the chock men of `job`, `rack` the one they roll it to or null;
//            and between two of them BEING …: `job` works on it, and it is where it was until he is done (work.js)
//     job    of a STOWED one: they are on their way for it, nobody else takes it
//   firstBars(deck, now)       { id: Bar } on every cold jet, below too; those of the others in the racks near where jets park
//   barOn(crew, side) · barOnTool(crew, tool) · barOfJob(crew, id)   [id, Bar] or null · isWithBar(crew, side)   it can be towed · isInHand(crew, id)   the people of that job have a bar that belongs into a rack
//   typeOfMost(jets)           what most of the wing are: the standby's
//   racksWith(deck, type, p)   [{ rack, bar }] those with a bar of that type nobody has asked for, the nearest first · racksWithRoom(deck, p)   [rack]
// How many a rack holds is ours: as many as leave room for every bar there is.

const G = require('../geometry.js');

const IN_HAND = Object.freeze(['CARRIED', 'BEING CONNECTED', 'BEING PUT ON THE TRACTOR', 'BEING STOWED']);
const OUT = Object.freeze(['OUT', 'LOST']);

const find = (crew, is) => Object.entries(crew.bars).find(([, b]) => is(b)) ?? null;
const barOn = (crew, side) => find(crew, b => b.jet === side);
const barOnTool = (crew, tool) => (tool ? find(crew, b => b.tool === tool) : null);
const barOfJob = (crew, id) => find(crew, b => b.job === id);
const isWithBar = (crew, side) => barOn(crew, side)?.[1].state === 'CONNECTED';
const isInHand = (crew, id) => IN_HAND.includes(barOfJob(crew, id)?.[1].state);

function typeOfMost(jets) {
  const n = {};
  for (const { type } of Object.values(jets)) n[type] = (n[type] ?? 0) + 1;
  return Object.keys(n).sort((a, b) => n[b] - n[a] || (a < b ? -1 : 1))[0] ?? 'FA18';
}

const byNear = (plan, p) => plan.teams.racks.map(([f, r], rack) => ({ rack, m: G.gap({ f, r }, p) })).sort((a, b) => a.m - b.m).map(x => x.rack);
const hasRoom = (plan, bars, rack) => Object.values(bars).filter(b => b.rack === rack).length <= Math.ceil(Object.keys(bars).length / plan.teams.racks.length);
const racksWithRoom = ({ plan, crew }, p) => byNear(plan, p).filter(rack => hasRoom(plan, crew.bars, rack));
function racksWith({ plan, crew }, type, p) {
  return byNear(plan, p).flatMap((rack) => { const has = find(crew, b => b.rack === rack && b.type === type && b.state === 'STOWED' && b.job === null); return has ? [{ rack, bar: has[0] }] : []; });
}
/** The rack with room that is nearest to where jets park. */
function rackAtParking(plan, bars) {
  const m = ([f, r]) => Math.min(...plan.landing.map(([f2, r2]) => G.gap({ f, r }, { f: f2, r: r2 })));
  return plan.teams.racks.map((p, rack) => ({ rack, m: m(p) })).filter(x => hasRoom(plan, bars, x.rack)).sort((a, b) => a.m - b.m)[0].rack;
}

function firstBars({ plan, jets }, now) {
  const all = [...Object.entries(jets).map(([side, j]) => ({ type: j.type, jet: OUT.includes(j.state) ? null : side })), { type: typeOfMost(jets), jet: null }];
  const bars = Object.fromEntries(all.map(({ type, jet }, i) => [`B${i + 1}`, { type, state: jet ? 'CONNECTED' : 'STOWED', since: now, jet, rack: null, tool: null, job: null }]));
  for (const b of Object.values(bars)) if (!b.jet) b.rack = rackAtParking(plan, bars);
  return bars;
}

module.exports = { firstBars, barOn, barOnTool, barOfJob, isWithBar, isInHand, typeOfMost, racksWith, racksWithRoom, rackAtParking };
