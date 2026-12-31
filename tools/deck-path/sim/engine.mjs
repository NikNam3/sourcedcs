// The deck rules of crc-sync themselves (bundled by build.mjs), with a stand-in for DCS that rolls the jets. Runs in a worker.
import { shipKit, deckFile, SHIP } from 'CRC/tests/helpers/ship-kit.mjs';
import airWing from 'virtual:wing';
import { jobsView } from './jobs-view.mjs';
import { gearOf } from './gear.mjs';
import begun from 'virtual:begun';
const { deckInputs } = require('CRC/src/flight/ship/deck-due.js'), { shipInputs } = require('CRC/src/flight/ship/due.js');
const R = require('CRC/src/flight/ship/deck/room.js'), W = require('CRC/src/flight/ship/deck/way.js'), T = require('CRC/src/flight/ship/deck/tows.js');
const { answerTo } = require('CRC/src/flight/ship/deck/thoughts.js'), { gapOf } = require('CRC/src/flight/ship/deck/outline.js');
const { waysOut } = require('CRC/src/flight/ship/deck/way-out.js'), { liftToWork } = require('CRC/src/flight/ship/deck/layout.js');
const { typeOf } = require('CRC/src/flight/ship/deck/types.js'), { deckUse } = require('CRC/src/flight/ship/deck-use.js');
const { placesOf: teamPlaces } = require('CRC/src/flight/ship/deck/crew-room.js'), M = require('CRC/src/flight/ship/deck/movers.js');
const { launchDue } = require('CRC/src/flight/ship/deck-launch.js'), { signalFor } = require('CRC/src/flight/ship/deck/directing.js');
const { createRolling } = require('CRC/src/flight-runtime/ships/deck/rolling.js');
const plan = require('CRC/src/flight/ship/deck/plans/nimitz.js'), { headingOf } = require('CRC/src/flight/ship/deck/walks.js');

const START = 12 * 3600e3, PLAYER = { FA18: 'FA-18C_hornet', F14: 'F-14B' };
const compass2 = (h) => ((h % 360) + 540) % 360 - 180;
const compass = (h) => ((Math.round(h) % 360) + 540) % 360 - 180;

/** The hook in DCS as far as a deck goes: a step a second. */
function fakeHook() {
  const moving = new Map();
  return {
    isDeckUp: () => true, mission: () => 1, onDeck: (id) => moving.get(id) ?? null, dropOnDeck: (id) => moving.delete(id),
    moveOnDeck(id, o) {
      const m = moving.get(id);
      if (m?.key === o.key) { m.isHeld = o.isHeld; return; }
      moving.set(id, { ...o, legs: o.legs.map(l => l.map(([f, r, h]) => ({ f, r, h }))), isThere: false });
    },
    step() {
      for (const m of moving.values()) {
        const end = W.lengthOf(m.legs);
        if (!m.isHeld) m.alongM = Math.min(end, m.alongM + m.fastMs);
        m.isThere = m.alongM >= end;
        m.p = end === 0 ? m.legs[0][0] : W.along(m.legs, m.alongM);
      }
    },
  };
}

export function createSim() {
  const k = shipKit({ files: [deckFile({ airWing, teams: { tugs: 5 } })], now: START }), hook = fakeHook(), idOf = (side) => 1000 + Number(side);
  const rolling = createRolling({ clock: { now: k.now }, wallClock: { now: k.now } });
  const d = { ship: SHIP, plan, airWing, rolling: null };
  const units = new Map(), leaving = []; let nextUnit = 1, log = [], least = null, job = null, isHeli = true, shut = false;
  k.lookups.deckUnits = () => ({ here: [...units.values()], left: leaving, towed: rolling.towedOf(d, v().jets), lost: [] });
  const think = k.lookups.deckThought; // where the jets stand at the start is worked out once, by build.mjs
  let thoughtMs = 0; const slowest = {}, sums = {};
  k.lookups.deckThought = (ship, q, ...more) => { if (q === 'wing' && begun) return begun; const t = performance.now(), a = think(ship, q, ...more); const ms = performance.now() - t; thoughtMs += ms; (sums[q] ??= { n: 0, ms: 0, over: 0 }).n += 1; sums[q].ms += ms; if (ms > 30) sums[q].over += 1; if (ms > (slowest[q]?.ms ?? 0)) slowest[q] = { ms, at: k.now(), args: more }; return a; }; // beside the server's work there
  rolling.use(hook);
  rolling.sees(d, { shipId: 900, wing: Object.fromEntries(airWing.map(j => [j.side, idOf(j.side)])) });
  k.at(START - 10_000); rolling.woke(d, airWing.map(j => j.side)); k.at(START);
  let lastSet = null;
  const v = () => k.fact(SHIP, 'deckJets').values, deck = () => R.deckOf(k.world(), SHIP, k.lookups);
  const say = (text, isBad = false) => { log.push({ at: k.now(), text, isBad }); log = log.slice(-60); };

  function pass() {
    for (let n = 0; n < 80; n += 1) {
      const [due] = [...shipInputs(k.world(), k.lookups, k.now()), ...deckInputs(k.world(), SHIP, k.lookups, k.now()), ...launchDue(k.world(), SHIP, k.lookups, k.now())];
      if (!due) return;
      const r = k.apply(due);
      if (r.refusal) { say(`the rules refused their own ${due.kind}: ${r.refusal} ${r.detail ?? ''}`, true); return; }
      if (due.kind === 'lower' || due.kind === 'raise') say(`${due.args.side} ${due.kind === 'lower' ? 'goes below' : 'comes up'}`);
      if (due.kind === 'halt') say(`tow of ${due.args.side} broken off: stuck for two minutes`, true);
      if (due.kind === 'reroute') say(`${due.args.side} takes another way`);
      if (due.kind === 'respot') { job = { setFor: due.args.setFor, from: k.now() }; say(`set the deck for ${due.args.setFor}`); lastSet = due.args.setFor; }
      if (due.kind === 'park' && !job?.isLaidOut) { if (job) Object.assign(job, { isLaidOut: true, moves: due.args.moves.length, below: due.args.moves.filter(m => m.to === null).length }); }
    }
    say('the rules found no rest within a second', true);
  }

  const placeOf = (side, j) => (['TOWED'].includes(j.state) ? hook.onDeck(idOf(side))?.p ?? j.at : j.at);
  const onDeck = () => Object.entries(v().jets).filter(([, j]) => ['STANDING', 'TOWED'].includes(j.state) && j.at).map(([side, j]) => ({ side, type: j.type, ...placeOf(side, j) }));
  function nearest() {
    const all = [...onDeck(), ...[...units.values()].map(u => ({ side: `player ${u.unit}`, unit: u.unit, f: u.f, r: u.r, h: u.h, type: typeOf(u.type) }))]; let best = null;
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
      if ((a.unit && b.unit) || Math.hypot(a.f - b.f, a.r - b.r) > 24) return;
      const m = gapOf(a, b);
      if (!best || m < best.m) best = { m, who: `${a.side} / ${b.side}` };
    }));
    return best;
  }
  const isIdle = () => !v().isRespotDue && Object.values(v().jets).every(j => j.queue === null && !['TOWED', 'RIDING'].includes(j.state) && !j.isBelow && j.lift === null) && Object.values(v().lifts).every(l => l.state === 'AT_DECK') && !Object.keys(k.fact(SHIP, 'deckTeams').values.jobs).length;

  /** A pilot who sees nothing but the director: a step a second at a walking pace, on a curve of some 10 m. */
  function pilots() {
    const d = deck(), now = k.now(); if (!d?.teams) return;
    signals = {};
    for (const [side, j] of Object.entries(d.teams.jobs)) {
      if (j.kind !== 'GUIDE') continue;
      const u = units.get(d.jets[side].unit), sig = signalFor(d, side, now); if (!u || u.isAsleep) continue;
      signals[side] = sig;
      if (!sig || !['AHEAD', 'LEFT', 'RIGHT'].includes(sig.signal)) continue;
      const turns = sig.signal === 'AHEAD' ? 0 : sig.signal === 'RIGHT' ? 1 : -1, ms = turns ? 1.6 : 2.5;
      for (let i = 0; i < 4; i += 1) { u.h = compass2(u.h + turns * 10 / 4); const a = u.h * Math.PI / 180; u.f += Math.cos(a) * ms / 4; u.r += Math.sin(a) * ms / 4; }
      u.isTaxi = true;
    }
  }
  let signals = {};
  const P = require('CRC/src/flight/ship/deck/crew/pilot.js'), { waitsFor } = require('CRC/src/flight/ship/deck/crew/waits-for.js'), minds = new Map();
  /** The limits of a pilot who does nothing, with nobody at HANDLER (left-standing.js of the server). */
  function limits() {
    const d = deck(), now = k.now(); if (!d?.teams) return;
    for (const u of [...units.values()]) {
      if (u.unit === 900) continue;
      const where = waitsFor(k.world(), SHIP, d, deckUse(k.world(), SHIP, k.lookups), u, now); let p = P.follow(minds.get(u.unit) ?? null, { ...u, kt: 0, isAirborne: false, isInWires: false, catapult: null }, now, where.isHeld);
      if (!(where.isTold || where.isInWay)) p = P.rests(p, now);
      const due = P.dueOf(p, { ...where, hasHandler: false }, now);
      if (due?.what === 'WARN') { p = P.warn(p, due.leftMin, now); say(`the player ${typeOf(u.type)} is warned: ${due.leftMin} min left`, true); }
      minds.set(u.unit, p);
      if (due?.what === 'REMOVE') { minds.delete(u.unit); dropUnit(u.unit); say(`the player ${typeOf(u.type)} did nothing for 15 min and is removed`, true); }
    }
  }

  function tick() {
    k.at(k.now() + 1000); pilots(); limits();
    const { jets, lifts } = v();
    if (Object.keys(jets).length) { rolling.work(d, { jets, lifts, teams: deck().teams }, [...units.values()].map(u => ({ ...u, type: typeOf(u.type) }))); hook.step(); }
    pass();
    leaving.length = 0;
    const now = v();
    if (now.setFor !== lastSet || (now.isRespotDue && !job)) { if (lastSet !== null) { job = { setFor: now.setFor, from: k.now() }; say(`set the deck for ${now.setFor}`); } lastSet = now.setFor; }
    if (job && isIdle()) { say(`${job.setFor} is set after ${((k.now() - job.from) / 60e3).toFixed(1)} min${job.isLaidOut ? `: ${job.moves} moved, ${job.below} of them below` : ''}`); last = { setFor: job.setFor, min: (k.now() - job.from) / 60e3, moves: job.moves ?? 0 }; job = null; }
    people(); const n = nearest();
    if (n && (!least || n.m < least.m)) least = { ...n, at: k.now() };
    near = n;
  }
  let near = null, last = null, why = { key: '', answer: {} }, ways = { key: '', answer: [] };

  function blockers() {
    const wait = Object.values(v().jets).some(j => j.queue !== null), rolls = Object.values(v().jets).some(j => j.state === 'TOWED');
    if (!wait) return {};
    if (rolls) return why.answer;
    const key = JSON.stringify([v().jets, [...units.values()]]);
    if (key !== why.key) why = { key, answer: answerTo('blockers', deck(), { use: deckUse(k.world(), SHIP, k.lookups) }) ?? {} };
    return why.answer;
  }
  function outs() {
    const { setFor } = v(), up = onDeck(), key = JSON.stringify([setFor, up, [...units.values()]]);
    if (key === ways.key) return ways.answer;
    const pilots = [...units.values()].filter(u => typeOf(u.type) !== 'H60').map(u => ({ f: u.f, r: u.r, h: u.h, type: typeOf(u.type), id: u.unit }));
    const kept = plan.keep[setFor].map(n => ({ f: plan.spots[n][0], r: plan.spots[n][1], h: plan.spots[n][2], type: 'FA18', id: `spot ${n}` })).filter(s => !pilots.some(p => Math.hypot(p.f - s.f, p.r - s.r) < 9));
    const all = [...pilots, ...kept];
    ways = { key, answer: all.flatMap((one) => { const others = [...all.filter(o => o !== one), ...up]; return waysOut(plan, setFor, { f: one.f, r: one.r, h: one.h }, others).map(w => ({ id: one.id, way: w?.map(p => [p.f, p.r]) ?? null })); }) };
    return ways.answer;
  }

  const HATS = k.directory.shipOf(SHIP) ? deckFile().positions : [];
  function type(text, subject = SHIP) {
    let r = null;
    for (const hat of HATS) { r = k.type(hat, subject, text); if (!r.refusal || r.refusal !== 'NOT_WRITER') break; }
    if (r?.refusal) say(`${text}: ${r.refusal} ${typeof r.detail === 'string' ? r.detail : ''}`, true); else say(`> ${subject === SHIP ? '' : `${subject.split('/')[1]} `}${text}`);
    return r;
  }
  const begins = () => { const now = v(); if (now.isRespotDue || now.setFor !== lastSet) { job = { setFor: now.setFor, from: k.now() }; lastSet = now.setFor; } };
  const patch = (side, change) => { const w = k.world(), p = w.places[SHIP], f = p.facts.deckJets; k.setWorld({ ...w, places: { ...w.places, [SHIP]: { ...p, facts: { ...p.facts, deckJets: { ...f, version: f.version + 1, values: { ...f.values, jets: { ...f.values.jets, [side]: { ...f.values.jets[side], ...change } } } } } } } }); };
  function addUnit(dcsType, p) { const unit = nextUnit++; units.set(unit, { unit, type: dcsType, ...p }); if (typeOf(dcsType) !== 'H60') k.jet({ unit, type: dcsType }); return unit; }
  const landed = new Set();
  function dropUnit(unit) {
    const u = units.get(unit); if (!u) return;
    units.delete(unit); leaving.push({ unit, at: landed.has(unit) ? { f: u.f, r: u.r, h: u.h } : null, isLanded: landed.has(unit) }); landed.delete(unit);
    const w = k.world(); k.setWorld({ ...w, shipAircraft: Object.fromEntries(Object.entries(w.shipAircraft).filter(([, a]) => a.unit !== unit)) });
  }
  const heli = () => { const [f, r] = plan.helicopters.spots[plan.helicopters.rescueSpot[deck()?.setFor ?? "BOTH"]]; units.set(900, { unit: 900, type: 'SH-60B', f, r, h: 0 }); };
  heli();

  const place = ([f, r, h]) => ({ f, r, h });
  const orders = {
    type: ({ text, subject }) => type(text, subject),
    tow: ({ side, f, r, h }) => type(`TOW ${side} ${Math.round(f)}/${Math.round(r)}/${compass(h)}`),
    put: ({ side, f, r, h }) => { patch(side, { state: 'STANDING', at: { f, r, h: compass(h) }, to: null, queue: null, isBelow: false, lift: null, way: null, since: null, isByHand: true, isLeft: false }); say(`${side} put there at once`); },
    movePlayer: ({ unit, f, r, h }) => { const u = units.get(unit); if (u) Object.assign(u, { f, r, h: compass(h) }); },
    addPlayer: ({ type: t }) => { const seen = deck(), n = R.nextSpot({ ...seen, jets: Object.fromEntries(Object.entries(seen.jets).filter(([, j]) => ['STANDING', 'RIDING'].includes(j.state)).map(([s, j]) => [s, { ...j, to: null }])) }, t); /* DCS goes by where they stand, not by where they are to go */ if (n === null) { say(`no spot is free for a player's ${t}`, true); return; } addUnit(PLAYER[t], place(plan.spots[n])); say(`a player's ${t} on spot ${n}`); },
    land: ({ type: t }) => { const all = [...onDeck(), ...[...units.values()].map(u => ({ f: u.f, r: u.r, h: u.h, type: typeOf(u.type) }))], [p] = R.landingRoom(deck()).filter(q => all.every(o => gapOf({ ...q, type: t }, o) > 0.3)); if (!p) { say('no place is left for a jet that lands', true); return; } landed.add(addUnit(PLAYER[t], { f: p.f, r: p.r, h: p.h, isLanded: true })); say(`a player landed and parked at ${Math.round(p.f)}/${Math.round(p.r)}`); },
    trap: ({ type: t }) => { const a = plan.landingArea, back = -14, h = -a.deg; landed.add(addUnit(PLAYER[t], { f: a.f + back, r: a.r - back * Math.tan(a.deg * Math.PI / 180), h, isLanded: true })); say(`a player's ${t} is in the wires`); },
    sleep: ({ unit }) => { const u = units.get(unit); if (u) { u.isAsleep = !u.isAsleep; say(u.isAsleep ? 'this pilot does nothing now' : 'this pilot does what he is shown'); } },
    removePlayer: ({ unit }) => { dropUnit(unit); say('a player is gone'); },
    heli: ({ is }) => { isHeli = is; if (is) heli(); else { units.delete(900); leaving.push({ unit: 900, at: null, isLanded: false }); } },
    window: ({ kind, inMin, minutes }) => { const t = new Date(k.now() + inMin * 60e3 + 59e3), two = (n) => String(n).padStart(2, '0'); type(`WIN ${kind}${inMin ? ` ${two(t.getUTCHours())}${two(t.getUTCMinutes())}` : ''} ${minutes}M`); },
    ways: ({ is }) => { shut = is; },
    minutes: () => { const m = answerTo('minutes', deck(), {}); say(`from here: launch ${m.LAUNCH?.toFixed?.(0) ?? '?'} min, recovery ${m.RECOVERY?.toFixed?.(0) ?? '?'}, both ${m.BOTH?.toFixed?.(0) ?? '?'}`); },
    setAtOnce: ({ setFor }) => { // for trying things: the deck as it is once that respot is over
      const d = deck(), moves = answerTo('layout', { ...d, setFor, isRespotDue: true }, {});
      for (const { side, to } of moves) patch(side, to ? { state: 'STANDING', at: to, to: null, queue: null, isBelow: false, way: null } : { state: 'HANGAR', at: null, to: null, queue: null, isBelow: false, way: null });
      const w = k.world(), p = w.places[SHIP], f = p.facts.deckJets; k.setWorld({ ...w, places: { ...w.places, [SHIP]: { ...p, facts: { ...p.facts, deckJets: { ...f, version: f.version + 1, values: { ...f.values, setFor, isRespotDue: false } } } } } }); lastSet = setFor; job = null; say(`the deck stands as for ${setFor}`);
    },
    leastReset: () => { least = null; },
  };

  const { stepOf } = require('CRC/src/flight/ship/deck/crew/state.js');
  /** The step of his job, as the state machine page names it. */
  const stepText = (c, id) => { const j = c.jobs[(c.people[id] ?? c.tools[id])?.job], f = j && stepOf(j); return f ? `${j.kind} ${f.flow}.${f.step}` : null; };
  const { awayFrom, standingOn } = require('CRC/src/flight/ship/deck/crew-near.js'); let closest = null; const touched = new Map();
  /** Nobody is under a wing, and nobody walks through another. */
  function people() {
    const d = deck(), now = k.now(); if (!d?.crew || !Object.keys(d.crew.people).length) return;
    const at = teamPlaces(d, now), ids = Object.keys(d.crew.people), cold = Object.entries(d.jets).filter(([, j]) => j.state === 'TOWED').map(([side, j]) => ({ side, type: j.type, ...placeOf(side, j) })), all = [...standingOn(d), ...cold];
    const note = (m, who, least) => { if (!closest || m < closest.m) closest = { m, who, at: now }; if (m < least) touched.set(who.replace(/[0-9]+/g, 'n'), (touched.get(who.replace(/[0-9]+/g, 'n')) ?? 0) + 1); };
    for (const id of ids) for (const o of all) if (Math.hypot(o.f - at[id].f, o.r - at[id].r) < 14) note(awayFrom(o, at[id]), `${id} ${stepText(d.crew, id) ?? 'free'} / ${o.side ?? 'player'} ${o.side ? d.jets[o.side].state : ''}`, 0);
    ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => { const m = Math.hypot(at[a].f - at[b].f, at[a].r - at[b].r); if (m < 0.35) { touched.set('two people', (touched.get('two people') ?? 0) + 1); touched.set(`${a} ${stepText(d.crew, a) ?? 'free'} / ${b} ${stepText(d.crew, b) ?? 'free'} at ${now / 1000 - 43200}`, m.toFixed(2)); } }));
  }
  function crew() {
    const d = deck(), t = d?.teams, now = k.now(); if (!t || !Object.keys(t.tugs).length) return { list: [], jobs: [], needs: {} };
    const at = teamPlaces(d, now);
    return { list: M.allOf(t).map(([id, m]) => ({ id, role: m.role, colour: d.crew.people[id]?.jacket.toLowerCase() ?? null, cat: m.cat, p: at[id], h: headingOf(d, m, now), isMoving: M.isMoving(m, now), side: m.side, job: stepText(d.crew, id), way: M.isMoving(m, now) && m.role === 'TUG' ? m.way.map(p => [p.f, p.r]) : null })),
      plan: jobsView(d, now, Object.fromEntries(Object.entries(blockers()).map(([s, by]) => [s, by.map(b => (b.catapult ? `catapult ${b.catapult}` : b.side ?? 'a player'))]))),
      signals, needs: t.needs, jobs: Object.entries(t.jobs).map(([side, j]) => ({ side, line: j.guide ? j.guide.way.map(p => [p.f, p.r]) : null, kind: j.kind, state: j.state, tug: j.tug ?? j.cart ?? null, sec: Math.round((now - j.since) / 1000) })) };
  }

  function state() {
    let its; const now = v(), w = k.world().places, f = (id, n) => w[id]?.facts[n];
    return {
      now: k.now(), setFor: now.setFor, crew: f(SHIP, 'deckCrew').state, isRespotDue: now.isRespotDue, area: f(SHIP, 'landingArea').state, isHeli,
      jets: Object.entries(now.jets).map(([side, j]) => ({ side, type: j.type, state: j.state, mark: j.mark, isByHand: j.isByHand, queue: j.queue, isBelow: j.isBelow, lift: j.lift, p: j.at && ['STANDING', 'TOWED', 'RIDING'].includes(j.state) ? placeOf(side, j) : null, to: j.to, isLeft: j.isLeft,
        isHeld: d.rolling.jets.get(side)?.blockedAt != null && j.state === 'TOWED', way: j.state === 'TOWED' ? W.wayOf(j).flat().filter((_, i, a) => i % 3 === 0 || i === a.length - 1).map(p => [p.f, p.r]) : null })),
      units: [...units.values()].map(u => ({ ...u, type: typeOf(u.type) })), lifts: Object.fromEntries(Object.entries(now.lifts).map(([n, l]) => [n, l.state])), liftUsed: Object.keys(now.jets).length ? liftToWork(deck(), now.setFor) : null,
      cats: Object.fromEntries(Object.keys(plan.catapults).map(n => [n, { state: f(`${SHIP}/CAT${n}`, 'catapult').state, blocked: Object.keys(now.jets).length ? R.onCatapult(deck(), n).blocked.map(b => b.side ?? `player ${b.unit}`) : [] }])),
      windows: f(SHIP, 'airPlan').values.windows.filter(x => !['DONE', 'CANCELLED', 'DROPPED'].includes(x.state)).map(({ id, kind, startAt, minutes, state: s, openedAt }) => ({ id, kind, startAt, minutes, state: s, openedAt })),
      noWay: Object.fromEntries(Object.entries(blockers()).map(([s, by]) => [s, by.map(b => (b.catapult ? `CAT ${b.catapult}` : b.side ?? `player ${b.unit}`))])),
      team: (its = crew()), gear: deck()?.crew && its.list.length ? gearOf({ plan, crew: deck().crew, teams: deck().teams, list: its.list, jets: Object.entries(now.jets).map(([side, j]) => ({ side, state: j.state, p: j.at && ['STANDING', 'TOWED'].includes(j.state) ? placeOf(side, j) : null })), isOff: x => Boolean(deck().crew.off[x]) }) : null, people: { closest, touched: [...touched] }, ways: shut ? outs() : null, near, least, last, job: job && { setFor: job.setFor, from: job.from }, log, isIdle: isIdle(),
    };
  }
  pass();
  lastSet = v().setFor;
  k.setFor = () => v().setFor;
  return { raw: () => deck().crew, slowest: () => slowest, sums: () => sums, tookMs: () => { const t = thoughtMs; thoughtMs = 0; return t; }, wing: () => answerTo('wing', deck(), { airWing }), tick, state, order: (o) => { try { orders[o.do](o); begins(); } catch (e) { say(`fault: ${e.message}`, true); } }, k, plan, v };
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
  let sim = createSim(), speed = 0, owed = 0, lastAt = performance.now(), isDirty = true;
  const src = require('virtual:half');
  self.postMessage({ plan: JSON.parse(JSON.stringify(plan)), half: src });
  self.onmessage = ({ data }) => {
    if (data.do === 'speed') { speed = data.speed; owed = 0; lastAt = performance.now(); } else if (data.do === 'reset') sim = createSim();
    else sim.order(data);
    isDirty = true;
  };
  setInterval(() => {
    self.postMessage({ beat: true });
    const now = performance.now();
    owed = Math.min(owed + (now - lastAt) / 1000 * speed, Math.max(1, speed / 5)); lastAt = now;
    const until = now + 45;
    while (owed >= 1 && performance.now() < until) { try { sim.tick(); } catch (e) { speed = 0; self.postMessage({ fault: e.stack }); } owed -= 1; isDirty = true; }
    if (isDirty) { isDirty = false; try { self.postMessage({ state: sim.state() }); } catch (e) { self.postMessage({ fault: e.stack }); } }
  }, 50);
}
