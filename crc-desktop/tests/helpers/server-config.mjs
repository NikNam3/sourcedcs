// What the shipped crc-sync config answers, built from crc-sync's own modules so the client parity tests read the same
// answers the server gives: the facility directory and its kept-facility view (src/facility/load.js,
// src/efsp/kept-facility.js, ADR 0177), the airspace rows the airspace registry binds (src/efsp/stores.js:
// authority/airspace.js rowFor over the Position's role and class), and the frequency rows (service-frequencies.js).
//
// Both sides' tables are keyed by role (DES-ROLES §4.2), so a client mirror is compared with the server's table as it is.
import { createRequire } from 'node:module';
import { SHIPPED, frequencyAnswer } from '../../../crc-sync/tests/helpers/frequency-answer.mjs';
import { shippedFacility } from './topology-fixture.mjs';

const require = createRequire(import.meta.url);
const { rowFor } = require('../../../crc-sync/src/efsp/authority/airspace.js');
const { createServiceFrequencies } = require('../../../crc-sync/src/efsp/service-frequencies.js');

const { facility } = shippedFacility();
export const classOf = facility.getPositionClass;
/** The airspace row a Position gets under the shipped classes and roles, as the airspace registry binds it. */
export const airspaceRowOf = (positionId) => rowFor(positionId, { role: facility.roleOf(positionId), classOf });

/**
 * The frequency rows crc-sync sends (service-frequencies.js, docs/adr/0171) for an answer, built by crc-sync itself from
 * the shipped facility files, so a client test reads the real row shape. `extra` adds records (`{ <key>: mhz }`), `old`
 * marks the answer old.
 */
export function serverFrequencyRows(extra = {}, { old = false, setBy = 'test' } = {}) {
  const frequencies = createServiceFrequencies({ facilityConfig: facility });
  frequencies.noteAnswer(frequencyAnswer({ ...SHIPPED, ...extra }, { old, setBy }));
  const owners = Object.fromEntries(facility.getFacilityIds().map(f => [f, [...(facility.getFacilityConfig(f).frequencyOwners || [])]]));
  return { rows: frequencies.getAll(), state: frequencies.state(), owners };
}
