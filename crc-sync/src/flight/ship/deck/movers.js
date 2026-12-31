'use strict';

// The tugs and people of a flight deck and the jobs they do, as the fact deckTeams has them (docs/adr/0237). Pure, and without the jets' ways, so that lifts and tows can ask it.
//   Teams { tugs: { id: Mover }, carts: { id: Mover }, people: { id: Mover }, jobs: { side: Job }, needs: { side: ['FUEL', 'ARM'] } }   `needs` what one that landed has still to get, in that order
//   Mover { role, home: { f, r }, cat, at: { f, r }, way: [{ f, r }, …] or null, since, side }   `cat` the catapult a person works at, `side` the jet of its job; it is at the end of `way` when the time for it is over
//   Job { kind, state, since, tug, cart, people }     FUEL: CALLED · FUELLING. ARM: CALLED to the weapons cart · BRINGING it · LOADING · RETURNING it. TOW: CALLED the people come, then their tug (`tug` null until then) · ATTACHING the tug to the bar that is on the jet · READY waits for a clear way · UNCHAINING chocks off · TOWING · SECURING chocks on, then the tug off the bar, which stays
//     (NATOPS 7.4.3: the tug before the chains come off, the chains before the tug goes)
//   placeOf(mover, now) · isMoving(mover, now) · arrivesAt(mover)
//   allOf(teams)             [[id, Mover]]
//   whoCrosses(deck, outline, now)   the ids that are on that ground or still walk over it
// Times and speeds are ours but for the walk (Ryan, MIT 2014: 3 to 4 mph).

const G = require('./geometry.js');

const FAST = Object.freeze({ TUG: 2.5, CART: 1.3, DIRECTOR: 1.6, HANDLER: 1.6 }); // metres a second
const STEP_MS = Object.freeze({ ATTACHING: 15_000, UNCHAINING: 15_000, SECURING: 25_000, FUELLING: 180_000, LOADING: 120_000 });
const ORDERS = Object.freeze({ TOW: Object.freeze(['CALLED', 'ATTACHING', 'READY', 'UNCHAINING', 'TOWING', 'SECURING']), FUEL: Object.freeze(['CALLED', 'FUELLING']), ARM: Object.freeze(['CALLED', 'BRINGING', 'LOADING', 'RETURNING']), GUIDE: Object.freeze(['CALLED', 'STOPPED']) });
const nextOf = ({ kind, state }) => ORDERS[kind][ORDERS[kind].indexOf(state) + 1] ?? null;
const membersOf = (job) => [job.tug, job.cart, ...job.people].filter(id => id !== null);
/** They go with something: a jet on its bar, or the cart they push. */
const isTogether = (job) => ['TOWING', 'BRINGING', 'RETURNING'].includes(job?.state);
const TEAM = Object.freeze({ DIRECTOR: 1, HANDLER: 2 });
const SPARE_TUGS = 1; // stands by for a landing (NATOPS 7.4.6)

const arrivesAt = (m) => (m.way ? m.since + G.lengthOf(m.way) / FAST[m.role] * 1000 : -Infinity);
const isMoving = (m, now) => now < arrivesAt(m);

function placeOf(m, now) {
  if (!m.way) return m.at;
  let left = (now - m.since) / 1000 * FAST[m.role];
  for (let i = 1; i < m.way.length; i += 1) {
    const [p, q] = [m.way[i - 1], m.way[i]], long = G.gap(p, q);
    if (left < long) { const k = Math.max(0, left) / long; return { f: p.f + (q.f - p.f) * k, r: p.r + (q.r - p.r) * k }; }
    left -= long;
  }
  return m.way.at(-1);
}

const allOf = (teams) => [...Object.entries(teams.tugs), ...Object.entries(teams.carts), ...Object.entries(teams.people)];

function isOverWay(m, outline, now) {
  const here = placeOf(m, now);
  if (G.isInside(outline, here)) return true;
  if (!isMoving(m, now)) return false;
  const until = arrivesAt(m), stepMs = 1000 / FAST[m.role] * 2;
  for (let t = now; t < until; t += stepMs) if (G.isInside(outline, placeOf(m, t))) return true;
  return G.isInside(outline, m.way.at(-1));
}

/** Those of a tow under way go with the jet, which is counted itself. */
const whoCrosses = ({ teams }, outline, now) => (teams ? allOf(teams).filter(([, m]) => teams.jobs[m.side]?.state !== 'TOWING' && isOverWay(m, outline, now)).map(([id]) => id) : []);

/** People found a moment ago, `at` then: they set out so much later. */
const fromNow = ({ at, ways, ...rest }, now) => ({ ...rest, ways: Object.fromEntries(Object.entries(ways).map(([id, w]) => [id, { way: w.way, since: w.since + now - at }])) });

module.exports = { fromNow, FAST, STEP_MS, ORDERS, nextOf, membersOf, isTogether, TEAM, SPARE_TUGS, arrivesAt, isMoving, placeOf, allOf, whoCrosses };
