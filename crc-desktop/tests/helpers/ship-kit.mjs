/* A session at the ship, from what the real server sent (tests/fixtures/ship.json; crc-sync tests/helpers/ship-fixture.mjs).
 *   load(change?)   puts it into the client's stores; `change(fixture)` edits a copy first
 *   look()          ship-reads.js's object of the ship
 *   text(markup)    the markup without its tags, blanks collapsed */
import './client-env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { applyFlightSnapshot } from '../../app/public/js/panels/flight/flight-store.js';
import { applyShipPicture } from '../../app/public/js/panels/ship/ship-store.js';
import { shipNow } from '../../app/public/js/panels/ship/ship-reads.js';
import { setFacilityTopology } from '../../app/public/js/panels/efsp/facility-topology.js';
import { updateGameTime } from '../../app/public/js/mission-clock.js';

const RAW = fs.readFileSync(path.join(import.meta.dirname, '../fixtures/ship.json'), 'utf8');
export const SHIP = 'CVN72';
export const MIN = 60_000;

export function load(change = () => {}) {
  const f = JSON.parse(RAW);
  change(f);
  updateGameTime({ zuluMs: f.now, source: 'MISSION_HELD' }); // the clock stands
  setFacilityTopology([{ facilityId: 'CARRIER', displayOrder: 1, positions: [], decks: f.decks }]);
  applyFlightSnapshot(f.snapshot);
  applyShipPicture({ ships: [f.picture] });
  return f;
}
export const look = () => shipNow(SHIP);
export const placeOf = (f, id = SHIP) => f.snapshot.places.find(p => p.id === id);
export const text = (markup) => markup.text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
/** The keys in a markup: [{ a, v, isOff, isOn, text }]. */
export const keysIn = (markup) => [...markup.text.matchAll(/<button type="button" data-a="([^"]*)" data-v="([^"]*)"[^>]*class="([^"]*)"( disabled)?>([^<]*)</g)]
  .map(([, a, v, cls, off, t]) => ({ a, v, isOff: Boolean(off), isOn: cls.split(' ').includes('on'), text: t }));
