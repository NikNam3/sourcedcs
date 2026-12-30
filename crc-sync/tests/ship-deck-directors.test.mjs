// Directors lead a pilot over the flight deck by hand signals (docs/adr/0238). The pilot here sees nothing but the signals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';
const require = createRequire(import.meta.url);
const { deckInputs } = require('../src/flight/ship/deck-due.js'), { launchDue } = require('../src/flight/ship/deck-launch.js'), R = require('../src/flight/ship/deck/room.js'), G = require('../src/flight/ship/deck/geometry.js');
const { shipInputs } = require('../src/flight/ship/due.js');
const { signalFor } = require('../src/flight/ship/deck/directing.js'), { placesOf } = require('../src/flight/ship/deck/crew-room.js'), { awayFrom } = require('../src/flight/ship/deck/crew-near.js'), { gapOf } = require('../src/flight/ship/deck/outline.js');
const plan = require('../src/flight/ship/deck/plans/nimitz.js');

function kit(u) {
  const k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 8), teams: { tugs: 5 } })] }), pilot = { unit: 1, type: 'FA-18C_hornet', ...u }, seen = [];
  k.lookups.deckUnits = () => ({ here: [pilot], left: [], towed: {}, lost: [] });
  const deck = () => R.deckOf(k.world(), SHIP, k.lookups), jobs = () => k.fact(SHIP, 'deckTeams').values.jobs, side = () => Object.keys(jobs()).find(s => jobs()[s].kind === 'GUIDE') ?? null;
  function fly({ signal }) {
    const by = { AHEAD: 0, RIGHT: 1, LEFT: -1 }[signal] ?? null; // any other: he stands
    if (by === null) return;
    for (let i = 0; i < 4; i += 1) { pilot.h = ((pilot.h + by * 2.5) % 360 + 540) % 360 - 180; const a = pilot.h * Math.PI / 180, m = (by ? 1.6 : 2.5) / 4; pilot.f += Math.cos(a) * m; pilot.r += Math.sin(a) * m; }
  }
  function second() {
    k.at(k.now() + 1000);
    const sig = side() && signalFor(deck(), side(), k.now());
    if (sig) { if (seen.at(-1)?.signal !== sig.signal || seen.at(-1)?.by !== sig.by) seen.push(sig); fly(sig); }
    for (let m = 0; m < 60; m += 1) { const [due] = [...shipInputs(k.world(), k.lookups, k.now()), ...deckInputs(k.world(), SHIP, k.lookups, k.now()), ...launchDue(k.world(), SHIP, k.lookups, k.now())]; if (!due) break; const r = k.apply(due); assert.equal(r.refusal, undefined, `${due.kind}: ${r.refusal} ${r.detail}`); }
    const d = deck(), here = { ...pilot, type: 'FA18' };
    for (const [id, p] of Object.entries(placesOf(d, k.now()))) assert.ok(awayFrom(here, p) > 0.3, `${id} (${d.teams.people[id]?.side ?? 'free'}, ${d.teams.people[id]?.way ? 'walks' : 'stands'}) ${p.f.toFixed(1)}/${p.r.toFixed(1)} at the pilot's aircraft ${pilot.f.toFixed(1)}/${pilot.r.toFixed(1)}/${pilot.h.toFixed(0)}: ${awayFrom(here, p).toFixed(2)} m, ${JSON.stringify(seen.slice(-3))}`);
    for (const [s, j] of Object.entries(d.jets)) if (j.at && j.state === 'STANDING') assert.ok(gapOf(here, { ...j.at, type: j.type }) > 0.2, `it touches ${s}`);
  }
  k.jet({ unit: 1, type: pilot.type });
  return { k, pilot, seen, second, jobs, side };
}
const until = (s, is, most) => { for (let i = 0; i < most; i += 1) { if (is()) return; s.second(); } assert.fail(`not within the time: ${JSON.stringify(s.seen.slice(-4))} at ${s.pilot.f.toFixed(0)}/${s.pilot.r.toFixed(0)}`); };

test('told to taxi he is led onto his catapult, and held there', () => {
  const [f, r, h] = plan.spots[5], s = kit({ f, r, h });
  s.second();
  assert.equal(s.k.type('CV_BRIDGE', SHIP, 'WIN LAUNCH 20M').refusal, undefined);
  until(s, () => s.side() && s.jobs()[s.side()].state === 'STOPPED', 400);
  const { way, isToCatapult } = s.jobs()[s.side()].guide, end = way.at(-1);
  assert.ok(isToCatapult && Object.values(plan.catapults).some(([x, y]) => G.gap({ f: x, r: y }, end) < 2));
  assert.ok(G.gap(s.pilot, end) < 3.5, `${G.gap(s.pilot, end).toFixed(1)} m off`);
  for (let i = 0; i < 30; i += 1) s.second();
  assert.equal(s.seen.at(-1).signal, 'STOP'); assert.equal(s.jobs()[s.side()].state, 'STOPPED');
  assert.deepEqual(s.seen.slice(-5).map(x => x.signal).filter(x => x !== 'STOP'), ['UNFOLD', 'BAR_DOWN']);
});

test('from the wires one director after the other leads him to a place to park, then they are free', () => {
  const s = kit({ f: -59, r: -8.2, h: -9.1, isLanded: true });
  until(s, () => s.side(), 30);
  const called = s.jobs()[s.side()].people.length;
  until(s, () => !s.side(), 400);
  assert.ok(called >= 2 && new Set(s.seen.map(x => x.by)).size === called, `${called} called`);
  assert.equal(s.seen.at(-1).signal, 'STOP');
  assert.ok(!G.isInLandingArea(plan, s.pilot));
  assert.ok(Object.values(s.k.fact(SHIP, 'deckTeams').values.people).every(p => p.role !== 'DIRECTOR' || p.side === null)); // two others come to fuel him
});

test('a pilot who stays in his jet where he was led gets fuel there, no weapons while the engines run, and nobody comes near his wings', () => {
  const s = kit({ f: -59, r: -8.2, h: -9.1, isLanded: true }), seen = [];
  until(s, () => s.side(), 30);
  const mine = s.side(), needs = () => s.k.fact(SHIP, 'deckTeams').values.needs[mine];
  until(s, () => { const j = s.jobs()[mine], is = j && `${j.kind} ${j.state}`; if (is && seen.at(-1) !== is) seen.push(is); return needs()?.length === 1; }, 900);
  assert.deepEqual(seen, ['GUIDE CALLED', 'GUIDE STOPPED', 'FUEL CALLED', 'FUEL FUELLING']);
  for (let i = 0; i < 60; i += 1) { s.second(); assert.equal(s.jobs()[mine], undefined); }
  assert.deepEqual(needs(), ['ARM']);
  s.pilot.isLanded = false; Object.assign(s.pilot, { f: 60, r: 2, h: 0 }); // he goes again
  s.second(); s.second();
  assert.equal(needs(), undefined);
});
