'use strict';

// crc-sync docs/adr/0156: the carrier items of a Strip's "…" menu, as rules. Imports only the role vocabulary and lookup: the menu
// (strip-menu.js) and node:test both call it with what they know. Each item is the server's own rule (carrier/handoffs.js,
// permission.js mayActBesideOwner) seen from the client: an item a Position can never use is left out, one it cannot use
// now is listed disabled with the reason. The Marshal is the acting Position with the CV_MARSHAL role (DES-ROLES §4.2); the
// approach lanes are the Strip's carrier's (carrier-lanes.js, DES-ROLES §4.3a), passed in.

import { ROLES } from './roles.js';
import { roleOf } from './facility-topology.js';

/**
 * @param {object} strip
 * @param {object} a
 * @param {string[]} a.acting         the Positions this controller acts at (Primary)
 * @param {'I'|'II'|'III'|null} a.shipCase
 * @param {'I'|'II'|'III'|null} a.flightCase  carrier-state.js carrierFlightCase(strip)
 * @param {{positionId:string, label:string}[]} a.lanes  the Strip's carrier's approach lanes, in feed order (carrier-lanes.js)
 * @returns {{key:string, label:string, enabled:boolean, reason?:string, as:string, op?:object, form?:string}[]}
 */
export function carrierMenuItems(strip, { acting = [], shipCase = null, flightCase = null, lanes = [] } = {}) {
  if (!strip || !['CV_LAUNCH', 'CV_RECOVERY'].includes(strip.stripType) || strip.state === 'DROPPED') return [];
  const out = [];
  const owner = strip.ownerPositionId;
  const holdsOwner = acting.includes(owner);
  // Set callsign: the owner, any carrier Strip; the ATO line comes with it (crc-sync set-block.js).
  if (holdsOwner) out.push({ key: 'carrier-callsign', label: 'Set callsign…', enabled: true, as: owner, form: 'callsign' });
  if (strip.stripType !== 'CV_RECOVERY') return out;

  // The one Marshal-role Position this controller holds, or null (none, or several: no silent pick).
  const marshals = acting.filter(p => roleOf(p) === ROLES.CV_MARSHAL);
  const marshal = marshals.length === 1 ? marshals[0] : null;
  const sequenced = flightCase === 'II' || flightCase === 'III';
  // Back to stack: the Marshal from COMMENCED on (the lane's Strip too), the lane from its own approach. Not from BULLSEYE.
  const backStates = ['COMMENCED', 'FINAL_APPROACH', 'DIRTY'];
  if (sequenced && backStates.includes(strip.state)) {
    const laneOwns = lanes.some(l => l.positionId === owner) && holdsOwner;
    if (marshal || laneOwns) {
      out.push({ key: 'carrier-back-to-stack', label: 'Back to stack', enabled: true, as: marshal || owner,
        op: { kind: 'CarrierHandoff', transfer: 'RETURN_TO_STACK' } });
    }
  }
  // The other lane, before TO APPR.
  if (marshal && sequenced && strip.state === 'COMMENCED' && roleOf(owner) === ROLES.CV_MARSHAL) {
    for (const lane of lanes) {
      out.push({ key: `carrier-to-${lane.positionId.toLowerCase()}`, label: `To ${lane.label}`, enabled: true, as: marshal,
        op: { kind: 'CarrierHandoff', transfer: 'TO_APPROACH', toPositionId: lane.positionId } });
    }
  }
  // Abort a Case I flight to the Case II/III stack: only while the ship is in II or III.
  // From the stack, or once PriFly has it cleared to land (SIGNAL_CHARLIE, crc-sync docs/adr/0157).
  if (marshal && flightCase === 'I' && ['STACK', 'SIGNAL_CHARLIE'].includes(strip.state)) {
    const open = shipCase === 'II' || shipCase === 'III';
    out.push({ key: 'carrier-abort', label: 'Abort to Case II/III stack', enabled: open, reason: open ? '' : 'Case I is active', as: marshal,
      op: { kind: 'CarrierHandoff', transfer: 'ABORT_TO_STACK' } });
  }
  return out;
}
