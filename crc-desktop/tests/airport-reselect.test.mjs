import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { reselectTopbarAirport } from '../app/public/js/panels/airport-selector.js';
import * as view from '../app/public/js/view-state.js';

// crc-sync can send the mission data before the SOT names the theater, with every airport's `icao` null, and a second
// message with the ICAOs. The topbar's airport is found again by its name, so it picks the ICAO up.

const before = [{ name: 'Incirlik', icao: null, lat: 37, lon: 35.4 }, { name: 'Adana', icao: null, lat: 37, lon: 35.3 }];
const after = [{ name: 'Incirlik', icao: 'LTAG', lat: 37, lon: 35.4 }, { name: 'Adana', icao: 'LTAF', lat: 37, lon: 35.3 }];

test('new mission data: the topbar airport picks up its ICAO; one the list lacks, or none, stays', () => {
  try {
    view._setSelectedApt(before[1]);
    reselectTopbarAirport(after);
    assert.equal(view.selectedApt, after[1]);
    const gone = { name: 'Nowhere', icao: null };
    view._setSelectedApt(gone);
    reselectTopbarAirport(after);
    assert.equal(view.selectedApt, gone);
    view._setSelectedApt(null);
    reselectTopbarAirport(after);
    assert.equal(view.selectedApt, null);
  } finally { view._setSelectedApt(null); }
});
