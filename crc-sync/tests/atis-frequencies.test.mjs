import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServiceFrequencies } from '../src/efsp/service-frequencies.js';
import { createAtisFrequencies, isAtisKey } from '../src/atis/frequencies.js';
import { frequencyAnswer } from './helpers/frequency-answer.mjs';
import WsHub from '../src/ws-hub.js';
import TrackStore from '../src/tracks.js';
import CollaborativeStore from '../src/collab-store.js';

// docs/wip/DES-SSOT-P05-FREQ.md §5.4, docs/adr/0158 §5: an airport's ATIS frequencies are the SOT records <ICAO>/ATIS
// (UHF) and <ICAO>/ATIS-VHF (optional). The airport panel's aptAtisFrequencySet sends the change; the airport-state message carries them.

/** A facility-config.js stand-in with no Facility: every record is OTHER's. */
const noFacilities = {
  getFacilityIds: () => [],
  getFacilityConfig: () => null,
  getSingleFrequencyApproach: () => null,
  setFrequencyOverlay() {},
};

/** A sot-client that follows nothing and answers each send with `answer(body)`. */
function fakeSot(answer = () => ({ ok: true, seq: 1 })) {
  const sent = [];
  return {
    sent,
    get: () => new Promise(() => {}),
    subscribe: () => ({ close() {} }),
    send: async (domain, item, body, actor) => { sent.push({ domain, item, body, actor }); return answer(body); },
  };
}

function setup(answer) {
  const sot = fakeSot(answer);
  const serviceFrequencies = createServiceFrequencies({ facilityConfig: noFacilities });
  serviceFrequencies.start(sot);
  const changes = [];
  const atis = createAtisFrequencies({ serviceFrequencies, onChange: () => changes.push(atis.view()) });
  return { sot, serviceFrequencies, atis, changes };
}

const ACTOR = { sub: 'Viper', name: 'Viper' };

test('UHF set puts LTAG/ATIS', async () => {
  const { sot, atis } = setup();
  const out = await atis.set({ icao: 'LTAG', band: 'UHF', mhz: 251.15 }, ACTOR);
  assert.deepEqual(out, { ok: true });
  assert.equal(sot.sent.length, 1);
  assert.deepEqual(sot.sent[0], { domain: 'frequencies', item: 'all', body: { op: 'put', key: 'LTAG/ATIS', record: { mhz: 251.15 } }, actor: ACTOR });
  await atis.set({ icao: 'LTAG', band: 'VHF', mhz: 121.5 }, ACTOR);
  assert.deepEqual(sot.sent[1].body, { op: 'put', key: 'LTAG/ATIS-VHF', record: { mhz: 121.5 } });
});

test('null deletes, a missing key is fine', async () => {
  const { sot, atis } = setup(() => ({ ok: false, status: 404, error: 'no record LTAG/ATIS-VHF' }));
  const out = await atis.set({ icao: 'LTAG', band: 'VHF', mhz: null }, ACTOR);
  assert.deepEqual(sot.sent[0].body, { op: 'delete', key: 'LTAG/ATIS-VHF' });
  assert.deepEqual(out, { ok: true }, 'the record is gone either way');
  const put = await atis.set({ icao: 'LTAG', band: 'UHF', mhz: 251 }, ACTOR);
  assert.equal(put.ok, false, 'a 404 on a put is no success');
});

test('a non-VHF VHF value is refused and nothing is sent', async () => {
  const { sot, atis } = setup();
  for (const mhz of [251, 117.975, 137, '121.5', NaN]) {
    const out = await atis.set({ icao: 'LTAG', band: 'VHF', mhz }, ACTOR);
    assert.equal(out.ok, false, `refused: ${mhz}`);
    assert.equal(out.reason, 'VALIDATION_ERROR');
  }
  for (const bad of [{ icao: 'LTAG', band: 'HF', mhz: 5 }, { icao: 'x', band: 'UHF', mhz: 251 }, { icao: 'LTAG', band: 'UHF' }]) {
    assert.equal((await atis.set(bad, ACTOR)).reason, 'VALIDATION_ERROR', JSON.stringify(bad));
  }
  assert.equal(sot.sent.length, 0);
});

test('the SOT\'s refusals are the frequency ops\' reasons', async () => {
  const cases = [
    [{ ok: false, status: 400, error: 'bad', detail: 'not a channel' }, { ok: false, reason: 'VALIDATION_ERROR', detail: 'not a channel' }],
    [{ ok: false, status: 0, error: 'ECONNREFUSED' }, { ok: false, reason: 'SOT_UNAVAILABLE' }],
  ];
  for (const [answer, want] of cases) {
    const { atis } = setup(() => answer);
    const out = await atis.set({ icao: 'LTAG', band: 'UHF', mhz: 251.15 }, ACTOR);
    assert.equal(out.ok, want.ok);
    assert.equal(out.reason, want.reason);
    if (want.detail) assert.equal(out.detail, want.detail);
    assert.equal('unaudited' in out, false, 'the APRT ack carries no tap flag');
  }
});

test('the airport-state message carries atis from the answer, and goes to everyone only when it says something new', () => {
  const { serviceFrequencies, atis, changes } = setup();
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), atisFrequencies: atis });
  assert.deepEqual(hub._airportStateMsg().atis, {});
  assert.equal(hub._airportStateMsg().atisState, 'NONE');

  serviceFrequencies.noteAnswer(frequencyAnswer({ 'LTAG/ATIS': 251.15, 'LTAG/ATIS-VHF': 121.5, 'UGKO/ATIS-VHF': 119.1, 'LTAG/GND': 275.8 }));
  const msg = hub._airportStateMsg();
  assert.deepEqual(msg.atis, { LTAG: { uhf: 251.15, vhf: 121.5 }, UGKO: { uhf: null, vhf: 119.1 } });
  assert.equal(msg.atisState, 'OK');
  assert.equal(changes.length, 1, 're-broadcast once');

  serviceFrequencies.noteAnswer(frequencyAnswer({ 'LTAG/ATIS': 251.15, 'LTAG/ATIS-VHF': 121.5, 'UGKO/ATIS-VHF': 119.1, 'LTAG/GND': 270 }));
  assert.equal(changes.length, 1, 'a change to another service is not an ATIS change');

  serviceFrequencies.noteAnswer(frequencyAnswer({ 'LTAG/ATIS': 251.15, 'LTAG/ATIS-VHF': 121.5, 'UGKO/ATIS-VHF': 119.1 }, { old: true }));
  assert.equal(changes.length, 2);
  assert.equal(hub._airportStateMsg().atisState, 'OLD');
  assert.equal(atis.mhzOf('LTAG').uhf, 251.15);
  assert.deepEqual(atis.mhzOf('XXXX'), { uhf: null, vhf: null });

  const sent = [];
  hub._broadcast = (m) => sent.push(m);
  hub.noteAirportState();
  hub.noteAirportState();
  assert.deepEqual(sent.map(m => [m.type, m.observations, m.weather, m.atisOff]), [['airport-state', {}, null, {}]]);
});

test('the hub answers aptAtisFrequencySet to the sender with its requestId', async () => {
  const { sot, atis } = setup();
  const hub = new WsHub({ trackStore: new TrackStore(), collabStore: new CollaborativeStore(), atisFrequencies: atis });
  const out = [];
  const ws = { readyState: 1, send: (s) => out.push(JSON.parse(s)) };
  const session = { who: 'Viper', controllerId: 'Viper' };
  await hub._setAtisFrequency(ws, session, { type: 'aptAtisFrequencySet', icao: 'LTAG', band: 'UHF', mhz: 251.15, requestId: 'r1' });
  assert.deepEqual(sot.sent[0].actor, ACTOR);
  assert.deepEqual(out, [{ version: 1, type: 'apt-atis-frequency-ack', requestId: 'r1', ok: true }]);
});

test('isAtisKey: an airport\'s ATIS and ATIS-VHF, nothing else (the frequency family refuses them, APRT sets them)', () => {
  for (const key of ['LTAG/ATIS', 'LTAG/ATIS-VHF']) assert.equal(isAtisKey(key), true, key);
  for (const key of ['LTAG/GND', 'LTAG/ATIS2', 'ATIS', 'LTAG/atis', null]) assert.equal(isAtisKey(key), false, String(key));
});
