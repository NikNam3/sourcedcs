'use strict';

// What a jet that landed gets on deck before it flies again (docs/adr/0237): fuel, then weapons, by the people of the flight deck when no tow needs them. Pure.
//   serviceCall(deck, use, now)   who goes to the next jet, looked for beside the server's work (thoughts.js)
//   serviceInputs(deck, use, now, think)     [[kind, args]] what is due of it: what a jet needs, who is called, the cart that is brought and taken back, and those who are done
// "Stuff": its pilot is out, it is towed where HANDLER wants it, then it gets fuel there. "Pump": the pilot stays at the place he was led to and gets fuel with the engines on (`deck.pumped`, the sides of those,
// from deck-due.js), and flies again; weapons wait until the engines are off. A pump comes before the tows: he burns what he gets. FUEL takes two at one side of it; ARM two, who push a weapons cart to it and back. One jet gets one of them at a time, never both
// (CV NATOPS 6.4: no loading while it is fuelled). Times are ours.

const G = require('./geometry.js');
const M = require('./movers.js');
const C = require('./crew-room.js');
const { needOf, awayFrom, standingOn, roomOnDeck, beside, apart, NEED_M } = require('./crew-near.js');
const { TYPES } = require('./types.js');
const { roadFor } = require('./foot-way.js');

const ARMED = Object.freeze(['FA18', 'F14']);
const HANDS = 2, SPARE_PEOPLE = 6; // so many stay free for the tows
const TRIED = 3, NEAR_M = 24, ALONG_M = Object.freeze([4, 6, 2, 0, 8, 10, -3, -8]), OUT_M = Object.freeze([0, 1.5, 3]); // along the jet, and further out where that is too near

const isPumped = (deck, side) => deck.pumped?.includes(side) ?? false;
const isStill = (deck, side) => { const jet = deck.jets[side]; return isPumped(deck, side) || (jet?.state === 'STANDING' && jet.queue === null && !jet.isBelow); };
const placeOf = (deck, side) => { const { at, type, unit } = deck.jets[side], u = isPumped(deck, side) ? deck.units.find(x => x.unit === unit) : null; return { ...(u ? { f: u.f, r: u.r, h: u.h ?? 0 } : at), type, side }; };
const wants = (type) => (ARMED.includes(type) ? ['FUEL', 'ARM'] : ['FUEL']);

/** A jet that landed needs them; one that flies again or is below needs none. */
function needInputs(deck) {
  const { jets, teams } = deck, fresh = Object.keys(jets).find(s => ((jets[s].isLanded && jets[s].state === 'STANDING') || isPumped(deck, s)) && !teams.needs[s]);
  const over = Object.keys(teams.needs).find(s => !jets[s] || (['OUT', 'HANGAR', 'LOST'].includes(jets[s].state) && !isPumped(deck, s) && !teams.jobs[s]));
  return fresh ? [['need', { side: fresh, what: wants(jets[fresh].type) }]] : over ? [['forget', { side: over }]] : [];
}

/** Places beside a jet with room for each of `sizes`, on one side of it; null: there is none. */
function sidePosts(deck, side, now, sizes) {
  const jet = placeOf(deck, side), half = (TYPES[jet.type] ?? TYPES.FA18).halfWidthM, others = standingOn(deck).filter(o => G.gap(o, jet) < NEAR_M), comesBy = C.sweeper(deck, now), here = C.placesOf(deck, now);
  const people = M.allOf(deck.teams).filter(([, m]) => m.side !== null && m.side !== side).map(([id, m]) => ({ p: M.isMoving(m, now) ? m.way.at(-1) : here[id], role: m.role }));
  const isOpen = (p, role) => roomOnDeck(deck, p) >= 0 && others.every(o => awayFrom(o, p) >= needOf({ role })) && people.every(o => G.gap(o.p, p) >= apart(o.role, role)) && !comesBy(p, needOf({ role }));
  for (const out of OUT_M) for (const s of [1, -1]) for (const m of ALONG_M) {
    const posts = sizes.map(({ role, m: dm, r }) => beside(jet, m + dm, s * ((m >= 4 || m <= -7 ? 2.4 : half) + out + (role === 'CART' ? NEED_M.cart : NEED_M.person) + 0.2 + r)));
    if (posts.every((p, i) => isOpen(p, sizes[i].role))) return posts;
  }
  return null;
}

/** Two who get there soonest. */
function handsFor(deck, use, now, goals) {
  const roads = {}, free = Object.entries(deck.teams.people).filter(([, m]) => m.role === 'HANDLER' && m.side === null && !use.launching.includes(m.cat));
  if (free.length < HANDS + SPARE_PEOPLE - 2) return null;
  for (const goal of goals) {
    const teams = { ...deck.teams, people: { ...deck.teams.people } };
    for (const [x, road] of Object.entries(roads)) teams.people[x] = { ...teams.people[x], ...road };
    const near = free.filter(([id]) => !roads[id]).sort((a, b) => G.gap(M.placeOf(a[1], now), goal) - G.gap(M.placeOf(b[1], now), goal)).slice(0, TRIED);
    let is = false;
    for (const [id, m] of near) { const road = roadFor({ ...deck, teams }, m, goal, use, now); if (road) { roads[id] = { way: road.way, since: road.since }; is = true; break; } }
    if (!is) return null;
  }
  return { people: Object.keys(roads), ways: roads };
}

const FUEL_AT = Object.freeze([{ role: 'HANDLER', m: 0, r: 0 }, { role: 'HANDLER', m: -1.6, r: 0.3 }]), CART_AT = Object.freeze([{ role: 'CART', m: 0, r: 0 }]);

/** Those who wait for one; while a jet waits for a tow only a pilot who sits in his. */
function openFor(deck) {
  const { teams, jets, isRespotDue } = deck, isBusy = isRespotDue || Object.values(jets).some(j => j.queue !== null), open = Object.keys(teams.needs).filter(s => teams.needs[s].length && !teams.jobs[s] && isStill(deck, s));
  const pumped = open.filter(s => isPumped(deck, s) && teams.needs[s][0] === 'FUEL');
  return pumped.length || isBusy ? pumped : open.filter(s => !isPumped(deck, s));
}

/** Who goes to one of them, as `call` has it, or null: nobody gets there. It takes long. */
function serviceCall(deck, use, now) {
  const { teams } = deck, open = openFor(deck);
  const side = open[Math.floor(now / 1000) % Math.max(1, open.length)]; // one a second: looking takes time
  if (side === undefined) return null;
  const [what] = teams.needs[side];
  if (what === 'FUEL') {
    const posts = sidePosts(deck, side, now, FUEL_AT), hands = posts && handsFor(deck, use, now, posts);
    return hands && { kind: 'FUEL', side, tug: null, cart: null, ...hands };
  }
  const cart = Object.entries(teams.carts).filter(([, m]) => m.side === null).sort((a, b) => G.gap(a[1].at, placeOf(deck, side)) - G.gap(b[1].at, placeOf(deck, side)))[0];
  if (!cart || !sidePosts(deck, side, now, CART_AT)) return null;
  const at = M.placeOf(cart[1], now), goals = [[-1.9, 0.6], [-1.9, -0.6], [1.9, 0.6], [1.9, -0.6], [0.6, -1.9], [-0.6, -1.9]].map(([f, r]) => ({ f: at.f + f, r: at.r + r }));
  const hands = handsFor(deck, use, now, goals.slice(0, 2)) ?? handsFor(deck, use, now, goals.slice(4));
  return hands && { kind: 'ARM', side, tug: null, cart: cart[0], ...hands };
}

function goOn(deck, use, now, side, job) {
  const { teams } = deck, cart = job.cart && teams.carts[job.cart], here = () => { const all = C.placesOf(deck, now); return Object.fromEntries(M.membersOf(job).map(id => [id, all[id]])); };
  const over = (isDone) => [['release', { side, places: here(), isDone }]], isMovingOn = M.membersOf(job).some(id => M.isMoving({ ...teams.carts, ...teams.people }[id], now));
  const pushTo = (goal) => { const road = roadFor(deck, cart, goal, use, now, { except: job.people }); return road ? [['push', { side, way: road.way, since: road.since }]] : []; };
  if (job.state === 'RETURNING') return isMovingOn ? [] : over(true);
  if (job.kind === 'ARM' && job.state === 'LOADING') return now >= job.since + M.STEP_MS.LOADING ? pushTo(cart.home) : [];
  if (!isStill(deck, side)) return job.state === 'BRINGING' ? (isMovingOn ? [] : over(false)) : over(false); // it is needed elsewhere
  if (isMovingOn) return [];
  if (job.kind === 'FUEL') return job.state === 'CALLED' ? [['next', { side, state: 'FUELLING', places: null }]] : now >= job.since + M.STEP_MS.FUELLING ? over(true) : [];
  if (job.state === 'BRINGING') return [['next', { side, state: 'LOADING', places: here() }]];
  const [goal] = sidePosts(deck, side, now, CART_AT) ?? [], bring = goal ? pushTo(goal) : [];
  return bring.length || now < job.since + 60_000 ? bring : over(false);
}

function serviceInputs(deck, use, now, think) {
  for (const [side, job] of Object.entries(deck.teams.jobs)) { const due = ['TOW', 'GUIDE'].includes(job.kind) ? [] : goOn(deck, use, now, side, job); if (due.length) return due; }
  const needs = needInputs(deck);
  if (needs.length || !openFor(deck).length) return needs;
  const asked = think('service', { use, now });
  return asked?.call ? [['call', M.fromNow(asked.call, now)]] : [];
}

module.exports = { serviceInputs, serviceCall };
