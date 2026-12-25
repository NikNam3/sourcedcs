import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServiceFrequencies } from '../src/frequencies/service-frequencies.js';
import { createAtisFrequencies } from '../src/atis/frequencies.js';
import { frequencyAnswer } from './helpers/frequency-answer.mjs';
import WsHub from '../src/ws-hub.js';
import TrackStore from '../src/tracks.js';
import CollaborativeStore from '../src/collab-store.js';

// docs/wip/DES-SSOT-P05-FREQ.md §5.4, docs/adr/0158 §5: an airport's ATIS frequencies are the SOT records <ICAO>/ATIS
// (UHF) and <ICAO>/ATIS-VHF (optional). The airport-state message carries them; they are set on the frequency wire (frequency-wire.test.mjs).

/** A facility directory stand-in with no Facility: every record is OTHER's. */
const noFacilities = { facilityIds: () => [], sfaOf: () => null, frequencyOwnersOf: () => [], positionServicesOf: () => ({}) };

function setup() {
  const serviceFrequencies = createServiceFrequencies({ directory: noFacilities });
  const changes = [];
  const atis = createAtisFrequencies({ serviceFrequencies, onChange: () => changes.push(atis.view()) });
  return { serviceFrequencies, atis, changes };
}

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
