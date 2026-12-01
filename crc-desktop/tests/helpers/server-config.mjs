// The shipped crc-sync facility config and class-dependent permission, built once from the factories
// (crc-sync/src/efsp/facility-config.js's createFacilityConfig, permission.js's createPermission) so the client parity
// tests read the same answers the server gives. The factory results are merged over the modules' static exports, so
// `facilityConfig.getAllBays()` and `permission.PERMISSIONS` / `permission.OP_KINDS` both work as they did when these
// were module singletons. Mirrors crc-sync/tests/helpers/permission.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SHIPPED, frequencyAnswer } from '../../../crc-sync/tests/helpers/frequency-answer.mjs';
const require = createRequire(import.meta.url);

const facilityModule = require('../../../crc-sync/src/efsp/facility-config.js');
const permissionModule = require('../../../crc-sync/src/efsp/permission.js');
const authority = require('../../../crc-sync/src/efsp/authority/index.js');

// The shipped files only: an empty state/ (a developer's crc-sync/state/ is not the shipped config), and the frequencies
// the files carried before they moved to the SOT (docs/adr/0171), as crc-sync's own tests hand them over.
const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crc-desktop-server-config-'));
const facilityInstance = facilityModule.createFacilityConfig({ env: { ...process.env, CRCSYNC_STATE_DIR: stateDir } });
facilityInstance.setFrequencyOverlay(new Map(Object.entries(SHIPPED).map(([key, mhz]) => [key, { mhz }])));
export const facilityConfig = { ...facilityModule, ...facilityInstance };
export const classOf = facilityInstance.getPositionClass;
export const permission = { ...permissionModule, ...permissionModule.createPermission({ classOf }) };
/** authority.airspaceRowOf as it was: the airspace row a Position gets under the shipped classes. */
export const airspaceRowOf = (positionId) => authority.airspaceRowFor(positionId, classOf);

const { createServiceFrequencies } = require('../../../crc-sync/src/efsp/service-frequencies.js');

/**
 * The frequency rows crc-sync sends (service-frequencies.js, docs/adr/0171) for an answer, built by crc-sync itself from
 * the shipped facility files, so a client test reads the real row shape. Its own facility instance: the answer never
 * moves `facilityConfig`'s overlay. `extra` adds records (`{ <key>: mhz }`), `old` marks the answer old.
 */
export function serverFrequencyRows(extra = {}, { old = false, setBy = 'test' } = {}) {
  const instance = facilityModule.createFacilityConfig({ env: { ...process.env, CRCSYNC_STATE_DIR: stateDir } });
  const frequencies = createServiceFrequencies({ facilityConfig: instance });
  frequencies.noteAnswer(frequencyAnswer({ ...SHIPPED, ...extra }, { old, setBy }));
  const owners = Object.fromEntries(instance.getFacilityIds().map(f => [f, [...(instance.getFacilityConfig(f).frequencyOwners || [])]]));
  const bays = instance.getFacilityIds().flatMap(f => instance.getAllBays(f));
  return { rows: frequencies.getAll(), state: frequencies.state(), owners, bays };
}
