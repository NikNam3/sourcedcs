// The measuring on the real flight store (src/flight-runtime/ships/): what the picture makes of her deck, second by second.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carrierFile, SHIP } from './helpers/ship-kit.mjs';
import { watchKit, SHIP_UNIT } from './helpers/ship-watch.mjs';
import { DECK, REST_M, deckJet, finalJet, onFinal, offset, patternJet } from './helpers/ship-sea.mjs';

const JET = 71;
const NM_S = 118 / 3600;
const M_S = NM_S * 1852;
const spot = (k) => deckJet(k.ship, 60, 18);
const stand = (k, seconds = 4, at = spot(k)) => k.run(seconds, () => k.put(JET, at));
const flyOff = (k, seconds = 8) => k.run(seconds, (i) => k.put(JET, { ...deckJet(k.ship, 230 + i * 80, 18), kt: 170, altM: 60 + i * 5, climbMs: 5 }));
const comeDown = (k, from = 2, to = 0.15) => k.run(Math.round((from - to) / NM_S), (i) => k.put(JET, finalJet(k.ship, from - i * NM_S)));
const over = (k, altM) => k.run(20, (i) => k.put(JET, { ...finalJet(k.ship, 0), ...onFinal(k.ship, 200 - i * M_S), altM: i < 8 ? altM : altM + (i - 7) * 6, climbMs: i < 8 ? 0 : 6 }));
const trap = (k, seconds = 5) => { comeDown(k); return stand(k, seconds, deckJet(k.ship, -20, -14)); };
const recovery = (k, minutes = 30) => {
  k.as('CV_BRIDGE', SHIP, 'airPlan', 'add', { kind: 'RECOVERY', minutes });
  k.run(2);
  k.as('CV_PRIFLY', SHIP, 'landingArea', 'prepare');
  k.as('CV_PRIFLY', SHIP, 'landingArea', 'ready');
};
const steady = () => watchKit().start().run(320);

test('she is measured: where, what she does, and the window opens by itself', () => {
  const k = watchKit().start();
  assert.deepEqual([k.ships.motionOf(SHIP), k.ships.positionOf(SHIP)], [null, null]);
  k.run(20);
  assert.equal(k.ships.motionOf(SHIP).state, 'STEADYING');
  assert.deepEqual([Math.round(k.ships.positionOf(SHIP).headingDeg), Math.round(k.ships.positionOf(SHIP).kt)], [9, 17]);
  k.run(300);
  assert.equal(k.ships.motionOf(SHIP).state, 'STEADY');
  recovery(k);
  assert.equal(k.fact('landingArea').state, 'READY');
  assert.deepEqual(k.ships.observationOf(SHIP), { at: { lat: 34, lon: 34, elevM: REST_M } });
});

test('her final bearing: along the landing area, magnetic, only while she is on the wind', () => {
  const k = watchKit().start();
  assert.equal(k.ships.finalBearingOf(SHIP), null);
  k.run(20);
  assert.equal(Math.round(k.ships.finalBearingOf(SHIP)), 9 - DECK.landingAreaDeg - 5);
  k.ship = { ...k.ship, courseDeg: 120, headingDeg: 120 };
  k.run(60);
  assert.equal(k.ships.finalBearingOf(SHIP), null);
});

test('a jet on deck, on the list, launched, home again: bolter, trap, clear', () => {
  const k = steady();
  recovery(k);
  stand(k);
  const id = k.jetOf(JET).id;
  assert.deepEqual([k.jets().length, k.jetOf(JET).type, k.jetOf(JET).facts.launch.state], [1, 'FA-18C_hornet', 'NONE']);
  k.type('CV_HANDLER', id, 'LIST SIDE 405');
  stand(k, 2);
  flyOff(k);
  assert.equal(k.jetOf(JET).facts.launch.state, 'LAUNCHED');
  const flight = () => k.store.world().flights[k.jetOf(JET)?.flightId];
  assert.equal(flight().facts.surface.state, 'AIRBORNE');
  comeDown(k);
  assert.deepEqual([k.jetOf(JET).id, k.jetOf(JET).facts.recovery.state], [id, 'COMMENCED']);
  over(k, REST_M);
  assert.deepEqual(k.jetOf(JET).facts.recovery.values.passes, { bolter: 1, waveOff: 0, touchAndGo: 0 });
  comeDown(k);
  over(k, REST_M + 15);
  assert.deepEqual(k.jetOf(JET).facts.recovery.values.passes, { bolter: 1, waveOff: 1, touchAndGo: 0 });
  trap(k);
  assert.deepEqual([k.store.world().shipAircraft[id].life.reason, k.fact('landingArea').state, k.fact('landingArea').values.why], ['ABOARD', 'FOUL', 'LANDING']);
  assert.deepEqual([k.jets().length, k.jetOf(JET).side, k.jetOf(JET).flightId], [1, '405', null], 'it stands there with its number, for the next launch');
  stand(k, 10, deckJet(k.ship, 100, 28));
  assert.equal(k.fact('landingArea').state, 'READY');
  k.run(200, () => k.put(JET, deckJet(k.ship, 100, 28)));
  assert.equal(k.jets().length, 1);
  assert.deepEqual(k.logs.filter(l => l[0] === 'warn' && !/callsign/.test(JSON.stringify(l))), []);
});

test('a stranger comes in: made on the final, and the pattern counts too', () => {
  const k = steady();
  k.run(8, () => k.put(JET, patternJet(k.ship)));
  assert.equal(k.jetOf(JET).facts.recovery.state, 'COMMENCED');
  const other = steady();
  other.run(60, (i) => other.put(JET, { ...onFinal(other.ship, (2 - i * 0.08) * 1852), altM: 244, courseDeg: 9, kt: 350, climbMs: 0 }));
  assert.equal(other.jets().length, 0, '800 ft for the break');
});

test('waved off by the Air Boss on the final: the pass counts once', () => {
  const k = steady();
  comeDown(k, 2, 0.5);
  k.as('CV_PRIFLY', k.jetOf(JET).id, 'recovery', 'waveOff');
  comeDown(k, 0.5, 0.2);
  assert.equal(k.jetOf(JET).facts.recovery.values.wavedOff, true);
  over(k, REST_M + 15);
  assert.deepEqual([k.jetOf(JET).facts.recovery.values.passes.waveOff, k.jetOf(JET).facts.recovery.values.wavedOff], [1, false]);
});

test('a jet PRIFLY has sent down already: a wave off on its final stays one', () => {
  const k = steady();
  comeDown(k, 2, 1.7);
  const id = k.jetOf(JET).id;
  k.as('CV_PRIFLY', id, 'recovery', 'resume');
  k.run(30, () => k.put(JET, { ...finalJet(k.ship, 6), courseDeg: 100, altM: 600, climbMs: 0 }));
  k.as('CV_PRIFLY', id, 'recovery', 'commence');
  comeDown(k, 1.5, 0.5);
  k.as('CV_PRIFLY', id, 'recovery', 'waveOff');
  comeDown(k, 0.5, 0.3);
  assert.equal(k.jetOf(JET).facts.recovery.values.wavedOff, true);
});

test('a landing area fouled by hand stays so, and nothing is asked in vain', () => {
  const k = steady();
  recovery(k);
  k.as('CV_PRIFLY', SHIP, 'landingArea', 'foul', { minutes: 5 });
  k.run(20);
  assert.deepEqual([k.fact('landingArea').values.why, k.logs], ['HAND', []]);
});

test('dropped while it stands on deck: not made again until it flies', () => {
  const k = steady();
  stand(k);
  k.ok({ source: 'controller', hat: 'CV_HANDLER', sessionHats: ['CV_HANDLER'], end: { subjectId: k.jetOf(JET).id, reason: 'DROPPED' } });
  stand(k, 20);
  k.start();
  stand(k, 20);
  assert.equal(k.jets().length, 0);
  flyOff(k);
  comeDown(k);
  assert.equal(k.jetOf(JET).facts.recovery.state, 'COMMENCED');
});

test('the player leaves, or the ship is sunk: only when the rest of the picture is still there', () => {
  const k = steady();
  recovery(k);
  comeDown(k, 2, 1);
  k.link(false);
  k.run(120);
  assert.deepEqual([k.jets().length, k.fact('airPlan').values.windows.length, k.fact('landingArea').state, k.ships.motionOf(SHIP)], [1, 1, 'READY', null]);
  k.link(true);
  k.run(5, () => k.put(JET, finalJet(k.ship, 1)));
  assert.equal(k.ships.motionOf(SHIP).state, 'STEADY');
  k.gone(JET);
  k.run(29);
  assert.equal(k.jets().length, 1);
  k.run(3);
  assert.deepEqual([k.jets().length, k.last(JET).life.reason], [0, 'GONE']);
  k.hasShip = false;
  k.gone(SHIP_UNIT);
  k.put(5, offset(k.ship, 9000, 0));
  k.run(29);
  assert.equal(k.ships.motionOf(SHIP), null);
  k.run(3);
  assert.deepEqual([k.ships.motionOf(SHIP), k.fact('landingArea').state], [{ state: 'LOST' }, 'CLOSED']);
});

test('a restart with a window running: STEADY as soon as she is measured, a jet that landed meanwhile is aboard', () => {
  const k = steady();
  recovery(k);
  comeDown(k, 2, 0.5);
  k.start();
  stand(k, 12, deckJet(k.ship, -20, -14));
  assert.deepEqual([k.ships.motionOf(SHIP).state, k.last(JET).life.state, Object.values(k.store.world().shipAircraft)[0].life.reason], ['STEADY', 'ACTIVE', 'ABOARD']);
  assert.equal(k.fact('airPlan').values.windows[0].state, 'OPEN');
});

test('the rescue helicopter and the other side are nobody\'s; a jet on catapult 3 keeps a landing\'s FOUL', () => {
  const k = steady();
  recovery(k);
  k.run(5, () => { k.put(80, deckJet(k.ship, 0, 20), { category: 2, type: 'SH-60B' }); k.put(81, deckJet(k.ship, 20, 20), { coalition: 2 }); });
  assert.equal(k.jets().length, 0);
  k.put(90, deckJet(k.ship, -38, -20));
  trap(k);
  stand(k, 20, deckJet(k.ship, 100, 28));
  assert.equal(k.fact('landingArea').state, 'FOUL');
  k.gone(90);
  k.run(5);
  assert.equal(k.fact('landingArea').state, 'READY');
});

test('two of her type: none is measured, and the log says so once', () => {
  const k = watchKit().start();
  k.putShip(9000, { ...k.ship, lat: 34.5 });
  k.run(20);
  assert.equal(k.ships.motionOf(SHIP), null);
  assert.equal(k.logs.filter(l => /several ships of one type/.test(l[1])).length, 1);
});

test('her escorts: the ships of her group, with a state once somebody gives stations', () => {
  const at = new Map();
  const k = watchKit({ stations: () => at }).start();
  const put = () => { k.putShip(2454, { ...k.ship, ...offset(k.ship, 0, 3704) }, { type: 'TICONDEROG', name: 'Naval 1-1-2' }); k.putShip(3000, { ...k.ship, lat: 34.2 }, { type: 'TICONDEROG', group: 5 }); };
  k.run(3, put);
  const [e, ...more] = k.ships.escortsOf(SHIP);
  assert.deepEqual([more.length, e.unit, Math.round(e.relativeDeg), Math.round(e.nm * 10) / 10, e.state, k.ships.formationOf(SHIP)], [0, 2454, 90, 2, null, null]);
  at.set(2454, offset(k.ship, 0, 3800));
  k.run(3, put);
  assert.equal(k.ships.formationOf(SHIP), 'FORMED');
  k.gone(2454);
  k.run(32);
  assert.equal(k.ships.escortsOf(SHIP)[0].state, 'LOST');
});

test('what the alerts ask: her jets have her minima, a stranger the usual ones', () => {
  const k = steady();
  k.run(10, (i) => { k.put(JET, finalJet(k.ship, 4 - i * NM_S)); k.put(72, finalJet(k.ship, 2.5 - i * NM_S)); k.put(73, { ...finalJet(k.ship, 4), courseDeg: 100, climbMs: 0 }); });
  assert.deepEqual(k.ships.minimaFor({ id: JET }, { id: 72 }), { lateralNm: 1.5, verticalFt: 800 });
  assert.equal(k.ships.minimaFor({ id: JET }, { id: 73 }), null);
  assert.deepEqual([k.ships.isLowAtShip(JET), k.ships.isLowAtShip(73), k.ships.isLowAtShip(999)], [true, false, false]);
  stand(k, 4);
  flyOff(k);
  assert.equal(k.ships.isLowAtShip(JET), true, 'just launched');
});

test('review 2: dropped or diverted on the final it stays so; if it lands all the same, the deck is foul', () => {
  for (const [hat, reason] of [['CV_PRIFLY', 'DROPPED'], ['CV_PRIFLY', 'DIVERTED']]) {
    const k = steady();
    recovery(k);
    comeDown(k, 2, 1);
    k.ok({ source: 'controller', hat, sessionHats: [hat], end: { subjectId: k.jetOf(JET).id, reason } });
    comeDown(k, 1, 0.15);
    assert.equal(k.jets().length, 0, reason);
    stand(k, 5, deckJet(k.ship, -20, -14));
    assert.deepEqual([k.jets().length, k.fact('landingArea').values.why], [1, 'LANDING']);
    stand(k, 10, deckJet(k.ship, 100, 28));
    assert.equal(k.fact('landingArea').state, 'READY');
  }
});

test('review 3: two on one flight: the second one aboard ends it', () => {
  const k = steady();
  stand(k, 4);
  const id = k.jetOf(JET).id;
  k.type('CV_HANDLER', id, 'LIST SIDE 405');
  k.run(4, () => { k.put(JET, spot(k)); k.put(72, deckJet(k.ship, 60, -4)); });
  const { flightId } = k.jetOf(JET);
  k.ok({ source: 'world', link: { subjectId: k.jetOf(72).id, flightId } });
  k.store.bind(flightId, { track: String(JET) });
  k.run(8, (i) => [JET, 72].forEach(u => k.put(u, { ...deckJet(k.ship, 230 + i * 80, 18), kt: 170, altM: 60 + i * 5, climbMs: 5 })));
  const land = (u) => { k.run(58, (i) => k.put(u, finalJet(k.ship, 2 - i * NM_S))); k.run(6, () => k.put(u, deckJet(k.ship, -20, -14))); k.run(5, () => k.put(u, deckJet(k.ship, 100, 28))); };
  land(JET);
  assert.deepEqual([k.store.world().flights[flightId].life.state, k.jetOf(JET).flightId], ['ACTIVE', null]);
  land(72);
  assert.equal(k.store.world().flights[flightId].life.state, 'ENDED');
});

test('review 6: a restart with a waved off jet on the final counts it once', () => {
  const k = steady();
  comeDown(k, 2, 0.8);
  k.as('CV_PRIFLY', k.jetOf(JET).id, 'recovery', 'waveOff');
  k.start();
  comeDown(k, 0.8, 0.2);
  over(k, REST_M + 15);
  assert.equal(k.jetOf(JET).facts.recovery.values.passes.waveOff, 1);
});

test('review 9: sunk while crc-sync was down: LOST once the picture has been there for 30 s', () => {
  const k = steady();
  recovery(k);
  k.hasShip = false;
  k.gone(SHIP_UNIT);
  k.put(5, offset(k.ship, 9000, 0));
  k.start();
  k.run(29);
  assert.equal(k.ships.motionOf(SHIP), null);
  k.run(3);
  assert.deepEqual([k.ships.motionOf(SHIP), k.fact('landingArea').state], [{ state: 'LOST' }, 'CLOSED']);
});

test('a deck of the test ship is the fixture\'s', () => assert.deepEqual(DECK, carrierFile().ships[SHIP].deck));
