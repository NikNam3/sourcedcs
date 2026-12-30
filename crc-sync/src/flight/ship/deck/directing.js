'use strict';

// Directors who lead a pilot over the flight deck (docs/adr/0238; CV NATOPS 7.4.4): to his catapult when he is told to taxi, to a place to park when he has landed. Pure.
//   guideInputs(deck, use, now, going, think)   [[kind, args]] what is due: directors called, those he has passed freed, all of them when he is there. `going` [{ side, unit, places, isToCatapult }] who is led where, the best place first
//   directorsFor(deck, use, now, { side, unit, way, type })   who goes where along that way, or null; looked for beside the server's work (thoughts.js)
//   signalFor(deck, side, now)                  { by, signal } who shows him what now: AHEAD, LEFT, RIGHT (as he sits), STOP, on the catapult UNFOLD (wings) and BAR_DOWN (launch bar); null: nobody is there yet
// Each director has one stretch of the way and stays where he is: beyond its end, where the pilot sees him, clear of the aircraft all the way. When it has passed his stretch the next one has it.
// A pilot who goes elsewhere is let go, and led anew from there.

const G = require('./geometry.js');
const M = require('./movers.js');
const C = require('./crew-room.js');
const { NEED_M, apart, awayFrom, standingOn, roomOnDeck } = require('./crew-near.js');
const { typeOf } = require('./types.js');
const { roadFor, isShut } = require('./foot-way.js');
const { isInCatapultArea } = require('./catapult-area.js');
const { leadIn, pointAt, turn } = require('./pilot-way.js');

const STRETCH_M = 38, SEEN_DEG = 70, PASSED_M = 7;   // he looks to a director up to so far to the side; so near the end of a stretch the next one has him
const FROM_JET_M = 2, FROM_TOW_M = 6, LOOK_M = 7, STEERS_DEG = 6, STOP_M = 1.5, STOPS_MS = 8_000, OFF_M = 9, MOST_TRIED = 3, STEP = 2;
const BEYOND_M = Object.freeze([12, 9, 16, 6, 20, 3]), ASIDE_M = Object.freeze([-7, 7, -10, 10, -13, 13, -17, 17, -22, 22]); // a pilot sits on the left: that side first

/** What he shows one who stands on his catapult, one after the other; a Tomcat's wings do not fold. */
const AT_CATAPULT = Object.freeze([{ signal: 'UNFOLD', fromMs: 3_000, untilMs: 10_000, isFor: type => type !== 'F14' }, { signal: 'BAR_DOWN', fromMs: 11_000, untilMs: 18_000, isFor: () => true }]);

const bearing = (a, b) => Math.atan2(b.r - a.r, b.f - a.f) * 180 / Math.PI;

const beyond = ({ f, r, h }, m, side) => { const a = h * Math.PI / 180; return { f: f + m * Math.cos(a) - side * Math.sin(a), r: r + m * Math.sin(a) + side * Math.cos(a) }; };

/** The directors' places, one for each stretch that has one: [{ untilM, posts: [{ f, r }] }], the best first. */
function stretches(deck, use, now, way, type, unit, most) {
  const { longM } = leadIn(way, way[0]), n = Math.max(1, Math.min(most, Math.round(longM / STRETCH_M))), each = longM / n, track = Array.from({ length: Math.ceil(longM / STEP) + 1 }, (_, i) => ({ ...pointAt(way, Math.min(longM, i * STEP)), type }));
  const others = standingOn(deck).filter(o => o.unit !== unit), comesBy = C.sweeper(deck, now), cat = Object.keys(deck.plan.catapults).find(no => { const [f, r] = deck.plan.catapults[no]; return G.gap({ f, r }, way.at(-1)) < 3; });
  const isOpen = (p) => roomOnDeck(deck, p) >= 0 && !isShut(deck, use, p) && !(cat && isInCatapultArea(deck.plan, { h: 0, ...p }, cat, 'FA18') && use.launching.includes(cat)) && others.every(o => G.gap(o, p) > 20 || awayFrom(o, p) >= NEED_M.person) && track.every(q => G.gap(q, p) > 22 || awayFrom(q, p) >= FROM_JET_M) && !comesBy(p, NEED_M.person);
  return Array.from({ length: n }, (_, i) => {
    const untilM = (i + 1) * each, end = pointAt(way, untilM), mine = track.filter((_, k) => k * STEP >= i * each - PASSED_M && k * STEP <= untilM - (i < n - 1 ? PASSED_M : 0));
    const seen = (p) => mine.filter(q => Math.abs(turn(q.h, bearing(q, p))) <= SEEN_DEG).length / Math.max(1, mine.length);
    const posts = BEYOND_M.flatMap(m => ASIDE_M.map(s => beyond(end, m, s))).filter(isOpen).map((p, k) => ({ p, worth: seen(p) - k * 0.004 })).filter(x => x.worth > 0.4).sort((a, b) => b.worth - a.worth).map(x => x.p);
    return { untilM, posts };
  });
}

/** Who goes to which of them. */
function directorsFor(deck, use, now, { side, unit, way, type }) {
  const free = Object.entries(deck.teams.people).filter(([, m]) => m.role === 'DIRECTOR' && m.side === null && !use.launching.includes(m.cat));
  if (!free.length) return null;
  const roads = {}, posts = [], people = [], here = C.placesOf(deck, now), taken = M.allOf(deck.teams).filter(([, m]) => m.side !== null).map(([id, m]) => ({ p: M.isMoving(m, now) ? m.way.at(-1) : here[id], role: m.role }));
  for (const { untilM, posts: may } of stretches(deck, use, now, way, type, unit, free.length)) {
    const teams = { ...deck.teams, people: { ...deck.teams.people } };
    for (const [x, road] of Object.entries(roads)) teams.people[x] = { ...teams.people[x], ...road };
    let is = false;
    for (const post of may.filter(p => taken.every(t => G.gap(t.p, p) >= apart(t.role, 'DIRECTOR'))).slice(0, MOST_TRIED)) {
      const near = free.filter(([id]) => !roads[id]).sort((a, b) => G.gap(M.placeOf(a[1], now), post) - G.gap(M.placeOf(b[1], now), post)).slice(0, 2);
      for (const [id, m] of near) {
        const road = roadFor({ ...deck, teams }, m, post, use, now);
        if (road) { roads[id] = { way: road.way, since: road.since }; people.push(id); posts.push({ untilM, ...post }); taken.push({ p: post, role: 'DIRECTOR' }); is = true; break; }
      }
      if (is) break;
    }
  }
  if (!people.length) return null;
  posts.at(-1).untilM = leadIn(way, way[0]).longM; // the last one brings him all the way
  return { side, people, ways: roads, way: way.map(({ f, r, h }) => ({ f, r, h })), untilM: posts.map(p => p.untilM) };
}

const unitOf = (deck, side) => deck.units.find(u => u.unit === deck.jets[side]?.unit) ?? null;
/** Nothing is left to roll, as the end lies. */
function isDone(way, u) {
  const end = way.at(-1), a = end.h * Math.PI / 180, { alongM, longM } = leadIn(way, u);
  return longM - alongM < 6 && (end.f - u.f) * Math.cos(a) + (end.r - u.r) * Math.sin(a) <= STOP_M / 2;
}
const isAt = (u, to) => G.gap(u, to) < STOP_M + 0.5;

function guideInputs(deck, use, now, going, think) {
  const { teams } = deck;
  for (const [side, job] of Object.entries(teams.jobs)) {
    if (job.kind !== 'GUIDE') continue;
    const u = unitOf(deck, side), its = going.find(g => g.side === side), over = [['release', { side, places: null, isDone: true }]];
    if (!u || !its || (job.guide.isToCatapult !== its.isToCatapult) || (its.isToCatapult && G.gap(its.places[0], job.guide.way.at(-1)) > 3)) return over;
    const { alongM, offM } = leadIn(job.guide.way, u);
    if (job.state === 'STOPPED') { if (offM > OFF_M || (!its.isToCatapult && now >= job.since + STOPS_MS)) return over; continue; } // at a catapult he has him until he is launched
    if (offM > OFF_M) return over;
    if (isDone(job.guide.way, u) && job.people.length === 1) return [['next', { side, state: 'STOPPED', places: null }]];
    if (job.people.length > 1 && alongM > job.guide.untilM[0] - PASSED_M) return [['hand', { side }]];
  }
  const next = going.find(g => !teams.jobs[g.side] && unitOf(deck, g.side) && !g.places.some(p => isAt(unitOf(deck, g.side), p))), isAny = next && Object.values(teams.people).some(m => m.role === 'DIRECTOR' && m.side === null && !use.launching.includes(m.cat));
  if (!isAny) return [];
  const asked = think('guide', { side: next.side, places: next.places, isAnyHeading: !next.isToCatapult, use, now });
  return asked?.led ? [['guide', { ...M.fromNow(asked.led, now), isToCatapult: next.isToCatapult }]] : [];
}

function signalFor(deck, side, now) {
  const job = deck.teams?.jobs[side], u = unitOf(deck, side);
  if (job?.kind !== 'GUIDE' || !u) return null;
  const by = job.people[0], { way } = job.guide, { alongM, longM } = leadIn(way, u), type = typeOf(u.type) ?? 'F14', show = (signal) => ({ by, signal });
  if (M.isMoving(deck.teams.people[by], now)) return null;
  if (job.state === 'STOPPED') return show((job.guide.isToCatapult && AT_CATAPULT.find(x => now - job.since >= x.fromMs && now - job.since < x.untilMs && x.isFor(type))?.signal) || 'STOP');
  if (isDone(way, u)) return show('STOP');
  const comes = C.towsAhead(deck, now, 0).map(t => t.at[0]);
  if (comes.some(o => [2, 6, 10, 14].some(m => { const q = { ...pointAt(way, Math.min(longM, alongM + m)), type }; return G.gap(q, o) < 26 && awayFrom(q, o) < FROM_TOW_M; }))) return show('STOP');
  const goal = longM - alongM > LOOK_M ? pointAt(way, alongM + LOOK_M) : beyond(way.at(-1), LOOK_M - (longM - alongM), 0), by_ = turn(u.h ?? 0, bearing(u, goal));
  return show(by_ > STEERS_DEG ? 'RIGHT' : by_ < -STEERS_DEG ? 'LEFT' : 'AHEAD');
}

module.exports = { guideInputs, signalFor, directorsFor };
