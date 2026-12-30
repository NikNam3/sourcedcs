// A jet others stand all round is armed too: the cart comes as near as it gets (src/flight/ship/deck/crew/places.js, docs/adr/0239).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { deckInputs } = require('../src/flight/ship/deck-due.js'), G = require('../src/flight/ship/deck/geometry.js');

test('the cart goes to the nearest place it gets to, the jet is armed, the cart comes home', () => {
  const k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 20), teams: { tugs: 5 } })] }), crew = () => k.fact(SHIP, 'deckTeams').values;
  const second = () => { k.at(k.now() + 1000); for (let m = 0; m < 60; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; assert.equal(k.apply(due).refusal, undefined); } };
  second();
  const jet = k.fact(SHIP, 'deckJets').values.jets['308'].at;
  k.apply({ source: 'world', subjectId: SHIP, fact: 'deckTeams', kind: 'change', args: { changes: { needs: { 308: ['ARM'] } } } });
  let goal = null, s = 0;
  for (; s < 700 && (crew().jobs.L308 || crew().needs['308']?.length); s += 1) { second(); const job = crew().jobs.L308; if (job) goal ??= crew().tools[job.tools.CART].goal; }
  assert.ok(s < 700, 'never done');
  const m = G.gap(goal, jet);
  assert.ok(m > 6 && m < 25, `${m} m from the jet`);
});
