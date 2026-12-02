// The shipped crc-sync facility config and class-dependent permission, built once from the factories
// (crc-sync/src/efsp/facility-config.js's createFacilityConfig, permission.js's createPermission) so the client parity
// tests read the same answers the server gives. The factory results are merged over the modules' static exports, so
// `facilityConfig.getAllBays()` and `permission.canMutate` / `permission.OP_KINDS` both work as they did when these
// were module singletons. Mirrors crc-sync/tests/helpers/permission.mjs.
//
// Both sides' tables are keyed by role (DES-ROLES §4.2), so a client mirror is compared with the server's table as it is.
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
export const permission = { ...permissionModule, ...permissionModule.createPermission({ classOf, directory: permissionModule.directoryOf(facilityInstance) }) };
/** The airspace row a Position gets under the shipped classes and roles. */
export const airspaceRowOf = (positionId) => permission.airspaceRowFor(positionId);

/** Every shipped Position id, in Facility then file order. */
export const shippedPositionIds = () => facilityInstance.getFacilityIds().flatMap(f => facilityInstance.getPositionSet(f));
/**
 * Every shipped Bay descriptor, as the snapshot's `bays` carries them (facility-config.js getAllBays). `racks: false`
 * empties each Bay's Racks, for a panel test whose DOM stub draws no Rack but whose code reads a Bay (create-strip origins).
 */
export const shippedBays = ({ racks = true } = {}) => facilityInstance.getFacilityIds().flatMap(f => facilityInstance.getAllBays(f))
  .map(b => (racks ? b : { ...b, rackIds: [] }));
/** The roles (sorted, each once) of the shipped Positions for which the server answers `pred` true. */
export const shippedRolesWhere = (pred) => [...new Set(shippedPositionIds().filter(pred).map(id => facilityInstance.roleOf(id)))].sort();
/** { positionId: Set<opKind> }: what the server answers for every shipped Position whose role a family registers (opsOf). */
export const opsByPosition = () => Object.fromEntries(shippedPositionIds().filter(p => permission.capabilitiesFor(p)).map(p => [p, permission.opsOf(p)]));
/** { positionId: counterparts } for every shipped Position the server gives TOFI counterparts (tofiCounterparts). */
export const tofiCounterpartsByPosition = () => Object.fromEntries(shippedPositionIds().map(p => [p, permission.tofiCounterparts(p)]).filter(([, c]) => c.length));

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
