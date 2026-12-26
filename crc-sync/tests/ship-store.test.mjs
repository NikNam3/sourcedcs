// A ship's states on the real flight store and the real world feed (carrier backend 1, Task 8): restart, new mission, undo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { storeKit, directoryOf, entry, ok } from './helpers/flight-store-kit.mjs';
import { fixtureLookups } from './helpers/flight-lookups.mjs';
import { shipMembers, shipFeed, cat, SHIP } from './helpers/ship-kit.mjs';

const MIN = 60_000;
const START = 14 * 60 * MIN;
const PRIFLY = 'CV_PRIFLY';

function kit() {
  const directory = directoryOf(['carrier']);
  const s = storeKit({ directory, now: START });
  const k = { s, motion: 'STEADY' };
  const members = shipMembers(directory, () => k.motion);
  const log = { warn: (m, d) => s.logs.push(['warn', m, d]), error: (m, d) => s.logs.push(['error', m, d]), info: () => {} };
  k.boot = () => { k.store = s.make({ lookupsFor: () => fixtureLookups(members) }); k.feed = shipFeed(k.store, members, s.t, log); };
  k.tick = (n = 1) => { for (let i = 0; i < n; i++) { s.t.now += 1000; s.t.wall += 1000; k.feed.tick(); } };
  k.fact = (id, name) => k.store.world().places[id].facts[name];
  k.as = (hat, id, fact, kind, args) => ok(k.store, entry(k.store, hat, id, fact, kind, args));
  k.plan = (kind, minutes = 15) => { k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind, minutes }); k.tick(); };
  k.area = (kind, args) => k.as(PRIFLY, SHIP, 'landingArea', kind, args);
  k.cat = (n, kind) => k.as(PRIFLY, cat(n), 'catapult', kind);
  k.undo = (id, hat = PRIFLY) => k.store.undo(hat, [hat], id);
  k.deck = () => [k.fact(SHIP, 'landingArea').state, ...[1, 2, 3, 4].map(n => k.fact(cat(n), 'catapult').state[0])].join(' ');
  k.boot();
  return k;
}

test('a restart in a launch keeps the window and the catapults, before the ship is measured again', () => {
  const k = kit();
  k.plan('BOTH', 30);
  k.area('prepare'); k.area('ready'); k.cat(1, 'launch'); k.cat(2, 'launch');
  const before = structuredClone(k.store.world().places);
  k.motion = null;
  k.boot(); k.tick(3);
  assert.deepEqual(k.store.world().places, before);
  assert.equal(k.deck(), 'READY L L S S');
  assert.deepEqual(k.s.logs, []);
});

test('a new mission starts with an empty plan and a closed deck', () => {
  const k = kit();
  k.plan('LAUNCH'); k.cat(1, 'launch');
  k.as(PRIFLY, SHIP, 'flyingCase', 'recovery', { case: 2 });
  k.as('CV_MARSHAL', SHIP, 'delta', 'give', { minutes: 4 });
  k.store.resetForMission('M2');
  assert.deepEqual(k.fact(SHIP, 'airPlan').values, { next: 1, windows: [] });
  assert.equal(k.deck(), 'CLOSED S S S S');
  assert.deepEqual([k.fact(SHIP, 'flyingCase').state, k.fact(SHIP, 'delta').state], ['CASE_1', 'NONE']);
});

test('undo after the world closed the landing area is refused', () => {
  const k = kit();
  k.plan('RECOVERY');
  k.area('prepare'); k.area('ready');
  k.motion = 'TURNING'; k.tick();
  assert.equal(k.undo(SHIP).refusal.refusal, 'UNDO_SUPERSEDED');
  assert.equal(k.deck(), 'CLOSED S S S S');
});

test('undo of PREP gives the catapults back that it secured', () => {
  const k = kit();
  k.plan('BOTH', 30);
  k.cat(1, 'launch'); k.cat(3, 'launch');
  k.area('prepare'); assert.equal(k.deck(), 'FOUL L S S S');
  assert.ok(k.undo(SHIP).ok);
  assert.equal(k.deck(), 'CLOSED L S L S');
});

test('undo never brings a catapult back to LAUNCHING where it could not launch now', () => {
  const k = kit();
  k.plan('BOTH', 30);
  k.cat(3, 'launch'); k.cat(3, 'secure'); k.cat(1, 'launch'); k.cat(1, 'secure');
  k.area('prepare'); k.area('ready');
  assert.equal(k.undo(cat(3)).refusal.refusal, 'LANDING_AREA_IN_USE');
  assert.equal(k.deck(), 'READY S S S S');
  k.tick(31 * 60);
  assert.equal(k.fact(SHIP, 'airPlan').values.windows[0].state, 'DONE');
  assert.equal(k.undo(cat(1)).refusal.refusal, 'NO_WINDOW_OPEN');
  assert.equal(k.deck(), 'CLOSED S S S S');
});

test('undo never makes the landing area READY again while the ship is not steady', () => {
  const k = kit();
  k.plan('RECOVERY');
  k.area('prepare'); k.area('ready'); k.area('foul', { minutes: 5 });
  k.motion = 'STEADYING';
  assert.equal(k.undo(SHIP).refusal.refusal, 'SHIP_NOT_STEADY');
  k.motion = 'STEADY';
  assert.ok(k.undo(SHIP).ok);
  assert.equal(k.deck(), 'READY S S S S');
});

test('a world file from before a fact was added starts with it at its initial', () => {
  const k = kit();
  k.plan('LAUNCH');
  const file = k.s.worldFile();
  const text = JSON.stringify(file);
  const strip = (x) => { if (x && typeof x === 'object') { if (x.landingArea) delete x.landingArea; Object.values(x).forEach(strip); } };
  strip(file);
  assert.notEqual(JSON.stringify(file), text, 'it was in the file');
  fs.writeFileSync(k.s.files.world, JSON.stringify(file));
  k.boot();
  assert.equal(k.fact(SHIP, 'landingArea').state, 'CLOSED');
  assert.equal(k.fact(SHIP, 'airPlan').values.windows.length, 1);
});

test('nothing of a ship is sent to the SOT', () => {
  const k = kit();
  k.plan('LAUNCH'); k.cat(1, 'launch'); k.tick(16 * 60);
  assert.deepEqual(k.s.worldFile().outbox, []);
  assert.deepEqual(k.s.logs, []);
});
