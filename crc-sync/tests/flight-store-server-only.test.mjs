// People who walk on a flight deck change their fact every second (docs/adr/0237): the store keeps no item of it, writes no line of history, and saves it at most every ten seconds,
// or with the next change of anything else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { watchKit } from './helpers/ship-watch.mjs';
import { deckFile, SHIP } from './helpers/ship-kit.mjs';

test('a change of the deck teams alone is neither kept nor logged, and is saved at most every ten seconds', () => {
  const k = watchKit({ files: [deckFile({ teams: { tugs: 5 } })] }).start();
  k.run(3);
  const teams = () => k.store.world().places[SHIP].facts.deckTeams, person = Object.keys(teams().values.people)[0];
  assert.ok(person, 'the teams are there');
  const saved = () => JSON.parse(fs.readFileSync(path.join(k.stateDir, 'flight-world.json'), 'utf8')).records.find(p => p.id === SHIP).facts.deckTeams.version;
  const lines = () => fs.readFileSync(path.join(k.stateDir, 'flight-history.jsonl'), 'utf8').split('\n').length;
  const send = (m) => k.ok({ source: 'world', subjectId: SHIP, fact: 'deckTeams', kind: 'change', args: { changes: { people: { [person]: { ...teams().values.people[person], way: [{ f: -40, r: 20 }, { f: -40 + m, r: 20 }], since: k.t.now } } } } });
  k.t.wall += 60_000;
  send(3);
  assert.equal(saved(), teams().version); // long after the last: at once
  const [items, logged, version] = [k.store.items().length, lines(), saved()], seen = [];
  k.store.onChange(c => seen.push(c));
  for (let i = 0; i < 9; i += 1) { k.t.wall += 1000; send(4 + i); }
  assert.deepEqual([k.store.items().length, lines(), saved()], [items, logged, version]);
  assert.equal(seen.length, 9); // everybody who listens still hears it
  k.t.wall += 1000; send(20);
  assert.equal(saved(), teams().version);
  k.t.wall += 1000; send(21);
  k.store.outbox.add({ planId: '17', status: 'active', at: 1_000_000 }); // anything else is saved at once, and this with it
  assert.equal(saved(), teams().version);
});
