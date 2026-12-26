// A cycle typed over the flight wire (carrier backend 1, Task 9): the same messages, the same deltas as an airfield's places.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wireKit } from './helpers/flight-wire-kit.mjs';
import { directoryOf } from './helpers/flight-store-kit.mjs';
import { shipMembers, shipFeed, cat, SHIP } from './helpers/ship-kit.mjs';

test('plan, open, launch, close: her Positions see it, and only the right one may', () => {
  const directory = directoryOf(['carrier']);
  const members = shipMembers(directory, () => 'STEADY');
  const w = wireKit({ directory, over: members });
  w.kit.t.now = 14 * 60 * 60_000;
  const feed = shipFeed(w.store, members, w.kit.t, { warn: (m, d) => assert.fail(`${m} ${JSON.stringify(d)}`), error: assert.fail, info: () => {} });
  const boss = w.session('alice', ['CV_BRIDGE', 'CV_PRIFLY']);
  const dep = w.session('bob', ['CV_DEP']);
  assert.deepEqual(dep.snapshot.places.map(p => p.id).sort(), [SHIP, cat(1), cat(2), cat(3), cat(4)]);

  const tick = () => { w.outside.length = 0; w.kit.t.now += 1000; feed.tick(); return w.deliver(w.outside); };
  const factOf = (frames, id, fact) => frames.flatMap(f => f.places?.updated ?? []).filter(p => p.id === id).at(-1)?.facts[fact];

  const planned = w.ok(boss, 'flight-entry', w.entry('CV_BRIDGE', SHIP, 'WIN LAUNCH 15M'));
  for (const s of [boss, dep]) assert.equal(factOf(planned.out.get(s), SHIP, 'airPlan').values.windows[0].state, 'PLANNED');
  const opened = tick();
  for (const s of [boss, dep]) assert.equal(factOf(opened.get(s), SHIP, 'airPlan').values.windows[0].state, 'OPEN');

  const launched = w.ok(boss, 'flight-entry', w.entry('CV_PRIFLY', cat(3), 'LCH'));
  assert.equal(factOf(launched.out.get(dep), cat(3), 'catapult').state, 'LAUNCHING');
  const d = launched.out.get(dep)[0];
  assert.equal(d.options[cat(3)].CV_DEP.catapult.writable, false);
  assert.equal(w.send(dep, 'flight-entry', w.entry('CV_DEP', cat(3), 'SEC')).ack.refusal.code, 'NOT_WRITER');

  const closed = w.ok(boss, 'flight-entry', w.entry('CV_PRIFLY', SHIP, 'CLOSE W1'));
  assert.equal(factOf(closed.out.get(dep), SHIP, 'airPlan').values.windows[0].state, 'DONE');
  assert.equal(factOf(closed.out.get(dep), cat(3), 'catapult').state, 'SECURED');
});

test('the aircraft at her, and the flights they fly as, go to her Positions only', () => {
  const directory = directoryOf(['carrier', 'incirlik']);
  const w = wireKit({ directory, over: shipMembers(directory, () => 'STEADY') });
  const deck = w.session('alice', ['CV_HANDLER']);
  const field = w.session('bob', [directory.positionsOf('INCIRLIK')[0]]);
  const hat = 'CV_HANDLER';
  const send = (input) => { w.outside.length = 0; const out = w.store.apply(input); assert.ok(out.ok, JSON.stringify(out)); return [out.item.cause.subjectId, w.deliver(w.outside)]; };
  const [id, made] = send({ source: 'controller', hat, sessionHats: [hat], shipAircraft: { ship: SHIP, side: '405' } });
  const shown = (frames, s) => (frames.get(s) ?? []).flatMap(f => f.shipAircraft?.updated ?? []).map(a => [a.id, a.side]);
  assert.deepEqual([shown(made, deck), shown(made, field)], [[[id, '405']], []]);
  assert.deepEqual(made.get(deck)[0].items.map(i => i.cause.kind), ['create']);
  const [flightId] = send({ source: 'controller', hat: 'CV_PRIFLY', sessionHats: ['CV_PRIFLY'], create: { callsign: 'DAGGER11', rules: 'VFR', airborne: false } });
  const [, tied] = send({ source: 'controller', hat, sessionHats: [hat], link: { subjectId: id, flightId } });
  assert.deepEqual([deck, field].map(s => tied.get(s)[0].records.updated.map(f => f.callsign)), [['DAGGER11'], []]);
  const [, over] = send({ source: 'world', end: { subjectId: id, reason: 'ABOARD' } });
  assert.deepEqual(over.get(deck)[0].shipAircraft.removed, [id]);
});
