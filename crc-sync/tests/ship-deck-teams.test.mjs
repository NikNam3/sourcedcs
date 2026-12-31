// Tugs and people do the tows of a flight deck (docs/adr/0237).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';
const require = createRequire(import.meta.url);
const { deckInputs } = require('../src/flight/ship/deck-due.js'), R = require('../src/flight/ship/deck/room.js');
const { placesOf: teamPlaces } = require('../src/flight/ship/deck/crew-room.js'), G = require('../src/flight/ship/deck/geometry.js');
const { awayFrom, standingOn } = require('../src/flight/ship/deck/crew-near.js'), T = require('../src/flight/ship/deck/tows.js');
const { checkDeckPlan } = require('../src/facility/schema-ship-deck.js');

const FEW = WING.slice(0, 8);
function kit(more = { teams: { tugs: 5 } }) {
  const k = shipKit({ files: [deckFile({ airWing: FEW, ...more })] });
  const jets = () => k.fact(SHIP, 'deckJets').values.jets, crew = () => k.fact(SHIP, 'deckTeams').values, deck = () => R.deckOf(k.world(), SHIP, k.lookups), teams = () => deck().teams;
  function second(n = 1) {
    for (let i = 0; i < n; i += 1) {
      k.at(k.now() + 1000);
      for (let m = 0; m < 60; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; const r = k.apply(due); assert.equal(r.refusal, undefined, `${due.kind}: ${r.refusal} ${r.detail}`); }
    }
  }
  second();
  return { k, jets, teams, crew, deck, second };
}
const until = (s, is, most = 900) => { for (let i = 0; i < most; i += 1) { if (is()) return i; s.second(); } assert.fail('not within the time'); };
const free = (s) => Object.values(s.teams().tugs).filter(t => t.side === null).length;

test('a file without teams: nobody is there, and a jet rolls by itself', () => {
  const s = kit({});
  assert.equal(s.teams(), null);
  assert.deepEqual(s.crew().people, {});
});

test('the file names two tugs or more, and no more than the ship has room for', () => {
  const plan = { orders: true, plan: 'NIMITZ', airWing: [] };
  assert.equal(checkDeckPlan('x', { ...plan, teams: { tugs: 5 } }), null);
  for (const teams of [{ tugs: 1 }, { tugs: 8 }, { tugs: 5, people: 3 }, null]) assert.match(checkDeckPlan('x', { ...plan, teams }), /teams/);
});

test('a tow: the team comes, takes the jet, brings it, chains it and is free again', () => {
  const s = kit(), side = '308', seen = []; // the one nobody shuts in
  assert.equal(Object.keys(s.teams().tugs).length, 5); assert.equal(Object.keys(s.teams().people).length, 50);
  assert.equal(s.k.type('CV_HANDLER', SHIP, `TOW ${side} -20/5/0`).refusal, undefined);
  until(s, () => { const j = s.teams().jobs[side]; if (j && seen.at(-1) !== j.state) { seen.push(j.state); if (['ATTACHING', 'UNCHAINING', 'READY'].includes(j.state)) assert.equal(s.jets()[side].state, 'STANDING'); } return seen.length && !j; });
  assert.deepEqual(seen.filter(x => x !== 'READY').filter((x, i, a) => x !== a[i - 1]), ['CALLED', 'ATTACHING', 'UNCHAINING', 'TOWING', 'SECURING']);
  assert.equal(free(s), 5);
});

test('one tug always stands by, and no one is at two jets', () => {
  const s = kit();
  s.k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'respot', args: { setFor: 'RECOVERY' } });
  let most = 0;
  until(s, () => {
    const { jobs } = s.teams(), ids = Object.values(jobs).flatMap(j => [j.tug, ...j.people]).filter(Boolean);
    assert.ok(free(s) >= 1); assert.equal(new Set(ids).size, ids.length); most = Math.max(most, Object.values(jobs).filter(j => j.kind === 'TOW' && j.tug).length);
    assert.ok(Object.values(jobs).filter(j => j.kind === 'TOW' && !j.tug).length <= 3, 'three teams wait at most');
    for (const [side, j] of Object.entries(s.jets())) if (j.state === 'TOWED') assert.ok(jobs[side], side);
    return !s.k.fact(SHIP, 'deckJets').values.isRespotDue && Object.values(s.jets()).every(j => j.queue === null && !['TOWED', 'RIDING'].includes(j.state)) && !Object.keys(jobs).length;
  }, 3600);
  assert.ok(most >= 2 && most <= 4, `${most} at once`);
});

test('no elevator moves with somebody on it', () => {
  const s = kit(), side = '308';
  s.k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'lower', args: { side } });
  let wasBelow = false; // the automatic crew brings it up again: there is room
  until(s, () => {
    const d = s.deck(); wasBelow ||= s.jets()[side].state === 'HANGAR';
    for (const [no, l] of Object.entries(d.lifts)) if (l.state !== 'AT_DECK') for (const [id, p] of Object.entries(teamPlaces(d, s.k.now()))) assert.ok(!G.isInside(d.plan.elevators[no].opening, p), `${id} at elevator ${no}`);
    return wasBelow && Object.values(d.lifts).every(l => l.state === 'AT_DECK');
  });
});

test('nobody goes under a wing, and no two people through each other', () => {
  const s = kit();
  s.k.type('CV_HANDLER', SHIP, 'TOW 308 -20/5/0');
  let jobs = 0;
  until(s, () => {
    const d = s.deck(), now = s.k.now(), at = Object.entries(teamPlaces(d, now)).filter(([id]) => d.teams.people[id]), towed = Object.keys(d.jets).filter(j => d.jets[j].state === 'TOWED').map(j => ({ ...T.underWay(d, j, now), type: d.jets[j].type, side: j }));
    for (const [id, p] of at) for (const o of [...standingOn(d), ...towed]) assert.ok(awayFrom(o, p) > 0.2, `${id} at ${o.side}: ${awayFrom(o, p).toFixed(2)} m`);
    for (const [i, [a, p]] of at.entries()) for (const [b, q] of at.slice(i + 1)) assert.ok(G.gap(p, q) > 0.4, `${a} and ${b}`);
    jobs += Object.keys(s.teams().jobs).length;
    return jobs > 0 && !Object.keys(s.teams().jobs).length;
  });
});

test('one that landed gets fuel, then weapons from a cart that is brought and taken back', () => {
  const s = kit(), side = '308', seen = [];
  assert.equal(s.k.apply({ source: 'world', subjectId: SHIP, fact: 'deckTeams', kind: 'change', args: { changes: { needs: { [side]: ['FUEL', 'ARM'] } } } }).refusal, undefined);
  until(s, () => { const j = s.teams().jobs[side], is = j && `${j.kind} ${j.state}`; if (is && seen.at(-1) !== is) seen.push(is); return s.teams().needs[side].length === 0 && !s.teams().jobs[side]; }, 1500);
  assert.deepEqual(seen.filter((x, n) => n === 0 || !x.endsWith('CALLED')), ['FUEL CALLED', 'FUEL FUELLING', 'ARM BRINGING', 'ARM LOADING', 'ARM RETURNING']); // between two of them they may be called for a second, or not
  for (const cart of Object.values(s.teams().carts)) assert.ok(cart.side === null && G.gap(cart.way?.at(-1) ?? cart.at, cart.home) < 1);
});

test('while the landing area is not closed some stand at the foul line and the LSOs on their platform; nobody stands in it when it is READY', () => {
  const s = kit(), { landing } = require('../src/flight/ship/deck/plans/nimitz.js').teams;
  const area = (state) => { const w = s.k.world(), p = w.places[SHIP], f = p.facts.landingArea; s.k.setWorld({ ...w, places: { ...w.places, [SHIP]: { ...p, facts: { ...p.facts, landingArea: { ...f, state, version: f.version + 1 } } } } }); };
  const crewR = () => Object.values(s.crew().jobs.R?.posts ?? {});
  area('FOUL');
  until(s, () => { const at = teamPlaces(s.deck(), s.k.now()); return Object.values(landing).every(([f, r]) => crewR().some(id => G.gap(at[id], { f, r }) < 1.5)); }, 240);
  assert.equal(s.crew().jobs.HOT.kind, 'HOT', 'a tractor and two stand by');
  area('READY');
  for (let i = 0; i < 30; i += 1) { s.second(); for (const [id, p] of Object.entries(teamPlaces(s.deck(), s.k.now()))) assert.ok(!G.isInLandingArea(s.deck().plan, p), id); }
  area('CLOSED');
  until(s, () => !s.crew().jobs.R && !s.crew().jobs.HOT, 300); // its bar goes back to a rack first
});

test('no way of a tow leads its tug into a weapons cart', () => {
  const s = kit(), W = require('../src/flight/ship/deck/way.js'), { beside, noseOf, BAR_M } = require('../src/flight/ship/deck/crew-near.js');
  s.k.apply({ source: 'world', subjectId: SHIP, fact: 'deckJets', kind: 'respot', args: { setFor: 'RECOVERY' } });
  let ways = 0;
  until(s, () => {
    for (const [side, j] of Object.entries(s.jets())) if (j.state === 'TOWED' && j.way) { ways += 1; for (const p of W.wayOf(j).flat().slice(8, -8)) for (const c of Object.values(s.teams().carts)) if (c.side === null) assert.ok(G.gap(beside(p, noseOf(j) + BAR_M, 0), c.way?.at(-1) ?? c.at) > 2.8, `${side} at ${p.f.toFixed(0)}/${p.r.toFixed(0)}`); }
    return !s.k.fact(SHIP, 'deckJets').values.isRespotDue && Object.values(s.jets()).every(j => j.queue === null && !['TOWED', 'RIDING'].includes(j.state)) && !Object.keys(s.teams().jobs).length;
  }, 3600);
  assert.ok(ways > 0);
});

test('where the weapons carts wait no jet is parked, whatever the deck is set for', () => {
  const { layoutFor } = require('../src/flight/ship/deck/layout.js'), s = kit({ teams: { tugs: 5 }, airWing: WING }), d = s.deck();
  for (const setFor of ['LAUNCH', 'RECOVERY', 'BOTH']) for (const { side, to } of layoutFor(d, setFor, { isAnew: true })) {
    if (to) for (const c of Object.values(d.teams.carts)) assert.ok(awayFrom({ ...to, type: d.jets[side].type }, c.home) >= 1, `${setFor} ${side} at ${to.f}/${to.r}`);
  }
});
