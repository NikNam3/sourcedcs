// What the shipped crc-sync config answers, built from crc-sync's own modules so the client parity tests read the same
// answers the server gives: the facility directory (src/facility/load.js, ADR 0177) and the frequency rows
// (service-frequencies.js).
//
// Both sides' tables are keyed by role (DES-ROLES §4.2), so a client mirror is compared with the server's table as it is.
import { createRequire } from 'node:module';
import { SHIPPED, frequencyAnswer } from '../../../crc-sync/tests/helpers/frequency-answer.mjs';
import { shippedFacility } from './topology-fixture.mjs';

const require = createRequire(import.meta.url);
const { createServiceFrequencies } = require('../../../crc-sync/src/frequencies/service-frequencies.js');

const { directory } = shippedFacility();
export const classOf = directory.positionClassOf;

/**
 * The frequency rows crc-sync sends (service-frequencies.js, docs/adr/0171) for an answer, built by crc-sync itself from
 * the shipped facility files, so a client test reads the real row shape. `extra` adds records (`{ <key>: mhz }`), `old`
 * marks the answer old.
 */
export function serverFrequencyRows(extra = {}, { old = false, setBy = 'test' } = {}) {
  const frequencies = createServiceFrequencies({ directory });
  frequencies.noteAnswer(frequencyAnswer({ ...SHIPPED, ...extra }, { old, setBy }));
  const owners = Object.fromEntries(directory.facilityIds().map(f => [f, directory.frequencyOwnersOf(f)]));
  return { rows: frequencies.getAll(), state: frequencies.state(), owners };
}
