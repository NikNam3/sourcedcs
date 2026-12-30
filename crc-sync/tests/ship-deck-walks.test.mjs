// What DCS is told so that the tugs and people of a flight deck are seen to go (docs/adr/0237).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';
const require = createRequire(import.meta.url);
const { deckInputs } = require('../src/flight/ship/deck-due.js'), R = require('../src/flight/ship/deck/room.js');
const { walksDue } = require('../src/flight/ship/deck/walks.js'), { placesOf } = require('../src/flight/ship/deck/crew-room.js'), G = require('../src/flight/ship/deck/geometry.js');
const M = require('../src/flight/ship/deck/movers.js');

/** A deck with a tow under way; each who is told something walks there straight, as DCS has him do. */
function towed() {
  const k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 8), teams: { tugs: 5 } })] }), side = '308', told = {}, men = {}, log = [];
  const deck = () => R.deckOf(k.world(), SHIP, k.lookups), job = () => k.fact(SHIP, 'deckTeams').values.jobs[side];
  function second() {
    k.at(k.now() + 1000);
    for (let m = 0; m < 60; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; assert.equal(k.apply(due).refusal, undefined); }
    const d = deck();
    for (const w of walksDue(d, k.now(), told)) { told[w.id] = { key: w.key, to: w.to, at: k.now() }; men[w.id] ??= { ...w.to }; log.push({ ...w, t: k.now(), state: job()?.state }); }
    for (const [id, p] of Object.entries(men)) {
      const { to } = told[id], far = G.gap(p, to), step = Math.min(far, M.FAST[M.allOf(d.teams).find(([x]) => x === id)[1].role] * 1.1);
      if (far > 0) { p.f += (to.f - p.f) / far * step; p.r += (to.r - p.r) / far * step; }
    }
  }
  second();
  return { k, side, deck, job, second, men, log, told };
}

test('everyone is told his place once, and nobody again while nothing changes', () => {
  const s = towed(), all = M.allOf(s.deck().teams).length;
  assert.equal(new Set(s.log.map(w => w.id)).size, all);
  const n = s.log.length;
  assert.deepEqual(walksDue(s.deck(), s.k.now(), s.told), []);
  assert.equal(s.log.length, n);
});

test('a tow: each is told by himself, one order for each stretch, and is near where the fact has him', () => {
  const s = towed(); let jobs = 0, worst = 0;
  assert.equal(s.k.type('CV_HANDLER', SHIP, `TOW ${s.side} -20/5/0`).refusal, undefined);
  for (let i = 0; i < 900; i += 1) {
    s.second();
    const job = s.job(); if (job) jobs += 1; else if (jobs) break;
    if (!job) continue;
    const at = placesOf(s.deck(), s.k.now());
    for (const id of job.people) worst = Math.max(worst, G.gap(at[id], s.men[id]));
    assert.ok(!s.log.some(w => w.id === job.tug && w.key.startsWith('with')), 'DCS keeps the tug at the nose itself');
  }
  assert.ok(jobs > 0);
  assert.ok(worst < 6, `${worst.toFixed(1)} m off`);
  const own = s.log.filter(w => w.key.startsWith('way')).map(w => `${w.id} ${w.key}`);
  assert.equal(new Set(own).size, own.length, 'no stretch is told twice');
});
