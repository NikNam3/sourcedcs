// The recovery tanker on the deck and home again, in a fake DCS (src/flight-runtime/ships/tanker/, ADR 0225).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tankerKit, SHIP, TANKER } from './helpers/tanker-kit.mjs';

const tanker = (k, i) => k.its(i).facts.tanker;
const view = (k, i = 0) => k.tankers.viewOf(SHIP).tankers[i];

test('from the air plan to the deck: 30 minutes before its launch, with its number, callsign and recovery; it waits for a catapult', async () => {
  const k = tankerKit().start();
  await k.min(1);
  const launch = k.plan('LAUNCH', 40);
  const recovery = k.plan('RECOVERY', 100);
  await k.min(8);
  assert.equal(k.tk(), null);
  await k.min(3);
  assert.equal(tanker(k).state, 'UNCHECKED');
  assert.equal(tanker(k).values.window, recovery);
  assert.deepEqual([k.its().side, k.its().facts.launch.state, k.flight().callsign, k.flight().facts.control.values.holder], ['727', 'LISTED', 'MAULER61', 'CV_DEP']);
  assert.equal(k.tk(1), null, 'one is enough');
  await k.until(() => k.window(launch).state === 'OPEN');
  await k.min(2);
  assert.equal(k.asked('start'), 0, 'no catapult launches');
  k.as('CV_PRIFLY', k.its().id, 'launch', 'hold');
  k.launchOn();
  await k.min(2);
  assert.equal(k.asked('start'), 0, 'PRIFLY holds it');
  k.as('CV_PRIFLY', k.its().id, 'launch', 'release');
  await k.min(1);
  assert.equal(k.asked('start'), 1);
  assert.equal(view(k).phase, 'STARTED');
  await k.min(8);
  assert.equal(k.its().facts.launch.state, 'LAUNCHED');
  assert.equal(tanker(k).state, 'SWEET');
  assert.ok(tanker(k).values.fuelLb > 14_000 && tanker(k).values.giveLb > 3000 && tanker(k).values.giveLb < tanker(k).values.fuelLb - 4000);
});

test('DCS leaves it at starting: after three minutes it is told to taxi, and not while PRIFLY holds it', async () => {
  const k = tankerKit();
  k.sky.needsHook = true;
  k.start();
  await k.min(1);
  const launch = k.plan('LAUNCH', 25);
  k.plan('RECOVERY', 85);
  await k.until(() => k.window(launch).state === 'OPEN');
  k.launchOn();
  await k.until(() => k.asked('start') === 1, 3);
  await k.sec(170);
  assert.equal(k.asked('taxi'), 0, 'its engines still start');
  k.as('CV_PRIFLY', k.its().id, 'launch', 'hold');
  await k.min(1);
  assert.equal(k.asked('taxi'), 0, 'held');
  k.as('CV_PRIFLY', k.its().id, 'launch', 'release');
  await k.sec(5);
  assert.equal(k.asked('taxi'), 1);
  await k.until(() => k.its().facts.launch.state === 'LAUNCHED', 5);
});

test('home, the last to land: nobody waits any more; it holds the ship until it is down, and is taken off the deck', async () => {
  const k = tankerKit().start();
  const { recovery } = await k.up({ inMin: 40, minutes: 40 });
  await k.until(() => k.window(recovery).state === 'OPEN');
  k.as('CV_PRIFLY', SHIP, 'landingArea', 'prepare');
  k.as('CV_PRIFLY', SHIP, 'landingArea', 'ready');
  const waits = k.ok({ source: 'world', shipAircraft: { ship: SHIP, side: '405' } }).cause.subjectId; // she does not see it
  k.ok({ source: 'world', subjectId: waits, fact: 'recovery', kind: 'seen', args: {} });
  await k.min(24);
  assert.equal(k.asked('home'), 0, 'a jet still comes');
  k.ok({ source: 'world', end: { subjectId: waits, reason: 'ABOARD' } });
  k.as('CV_PRIFLY', SHIP, 'landingArea', 'ready');
  await k.sec(10);
  assert.equal(k.asked('home'), 1);
  assert.equal(k.its().facts.recovery.state, 'COMMENCED');
  const unit = k.tk().unit;
  await k.until(() => k.tk().phase === 'LANDED', 20);
  assert.ok(['OPEN', 'CLOSING'].includes(k.window(recovery).state));
  let wasFoul = false;
  await k.sec(30, () => { wasFoul ||= k.fact('landingArea').state === 'FOUL'; });
  assert.equal(k.last(unit) && Object.values(k.store.world().shipAircraft).find(a => a.unit === unit).life.reason, 'ABOARD');
  assert.ok(wasFoul);
  await k.min(5);
  assert.equal(k.tk(), null);
  assert.equal(k.jets().length, 0);
  assert.equal(Object.values(k.store.world().flights).filter(f => f.life.state === 'ACTIVE' && f.callsign === 'MAULER61').length, 0);
  assert.equal(k.asked('home'), 1);
});

test('little fuel: home, whatever is planned; and with more recoveries to come and fuel it stays up for the next', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  k.tk().fuelKg = 4100 / 2.20462;
  await k.min(8);
  assert.equal(k.asked('home'), 1);

  const o = tankerKit().start();
  const { recovery } = await o.up({ inMin: 30 });
  const next = o.plan('RECOVERY', 90);
  o.bridge('airPlan', 'cancel', { window: recovery });
  await o.min(2);
  assert.equal(o.asked('home'), 0);
  assert.equal(tanker(o).values.window, next);
});

test('no spot, or nothing appears: tried later and later, said once, and never two of it', async () => {
  const k = tankerKit().start();
  await k.min(1);
  k.sky.spots = 0;
  k.plan('LAUNCH', 30);
  k.plan('RECOVERY', 90);
  await k.min(16);
  assert.ok(k.asked('spawn') >= 3 && k.asked('spawn') <= 10, `${k.asked('spawn')}`);
  assert.equal(k.tankers.viewOf(SHIP).missing[0].why, 'NO_SPOT');
  assert.ok(k.logs.filter(l => /does not appear/.test(l[1])).length <= 2);

  const o = tankerKit({ tanker: { aircraft: TANKER.aircraft.slice(0, 1) } }).start();
  await o.min(1);
  o.sky.appears = false;
  o.plan('LAUNCH', 30);
  o.plan('RECOVERY', 90);
  await o.min(10);
  assert.ok(o.asked('spawn') >= 2 && o.asked('spawn') <= 5, `${o.asked('spawn')}`);
  assert.equal(o.asked('remove') >= o.asked('spawn') - 1, true, 'a spot DCS took is given back');
  o.sky.appears = true;
  await o.min(9);
  assert.equal(o.jets().length, 1);
});

test('lost in the air: not replaced for this recovery, its flight is over; a recovery without a launch before it gets none', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 60 });
  k.sky.planes.clear();
  const spawns = k.asked('spawn');
  await k.min(5);
  assert.equal(k.jets().length, 0);
  assert.equal(k.asked('spawn'), spawns);
  assert.equal(Object.values(k.store.world().flights).some(f => f.life.state === 'ACTIVE'), false);

  const o = tankerKit().start();
  const w = o.plan('RECOVERY', 60);
  await o.min(5);
  assert.deepEqual(o.tankers.viewOf(SHIP).missing, [{ window: w, why: 'NO_LAUNCH' }]);
  assert.equal(o.asked('spawn'), 0);
});

test('BRIDGE takes it out: off the deck; in the air it goes home', async () => {
  const k = tankerKit().start();
  await k.min(1);
  k.plan('LAUNCH', 25);
  const w = k.plan('RECOVERY', 90);
  await k.min(2);
  assert.ok(k.its());
  k.bridge('airPlan', 'change', { window: w, tankers: 0 });
  await k.min(1);
  assert.equal(k.tk(), null);
  assert.equal(k.jets().length, 0);
  k.bridge('airPlan', 'change', { window: w, tankers: 1 });
  await k.min(2);
  assert.equal(tanker(k).values.window, w, 'and back again');

  const o = tankerKit().start();
  const { recovery } = await o.up({ inMin: 60 });
  await o.min(2);
  o.bridge('airPlan', 'change', { window: recovery, tankers: 0 });
  await o.sec(15);
  assert.equal(o.asked('home'), 1);
});

test('two for one recovery; a restart on deck makes no third', async () => {
  const k = tankerKit().start();
  await k.min(1);
  k.plan('LAUNCH', 25);
  k.plan('RECOVERY', 90, { tankers: 2 });
  await k.min(3);
  assert.deepEqual([k.its(0)?.side, k.its(1)?.side], ['727', '728']);
  k.start();
  await k.min(3);
  assert.equal(k.asked('spawn'), 2);
  assert.equal(k.jets().length, 2);
});

test('no answer: the order comes again, and nothing is taken for done', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  await k.min(5);
  k.sky.answers = false;
  k.type('CV_DEP', k.flight().id, '060');
  await k.min(3);
  k.sky.answers = true;
  await k.min(5);
  assert.ok(Math.abs(k.tk().altM - 1829) < 5);
});

test('she is lost: no order for it', async () => {
  const k = tankerKit().start();
  await k.up({ inMin: 90 });
  await k.min(5);
  k.dcs.ships.delete('Carrier');
  const stay = k.onSecond;
  k.gone(2453);
  k.onSecond = () => { const at = k.her; k.her = () => ({ lat: 35, lon: 34.8, headingDeg: 90, kt: 20 }); stay(); k.her = at; };
  await k.sec(20);
  const orders = k.asked('route');
  await k.min(6);
  assert.equal(k.asked('route'), orders);
});

test('a file that does not say so: nothing is ordered', async () => {
  const k = tankerKit({ tanker: { orders: false } }).start();
  k.plan('LAUNCH', 25);
  k.plan('RECOVERY', 90);
  await k.min(5);
  assert.equal(k.sky.asked.length, 0);
  assert.deepEqual(k.tankers.viewOf(SHIP), { missing: [], tankers: [] });
});
