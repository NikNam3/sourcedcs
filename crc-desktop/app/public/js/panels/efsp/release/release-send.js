'use strict';
import { sendEfsp } from '../efsp-ws.js';

// The release family's one sender (crc-sync docs/adr/0174, wire/families/release.js): RequestRelease, AnswerRelease and
// SetReleaseMode. A request is about a flight, not a Strip, so there is no Strip baseRev: an answer carries the REQUEST's
// rev (the first answer wins, a second is STALE_REV). Not a pending mutation, for the reason the MARSA and runway-status
// sends give: §5.6.3's replay is keyed on Strip identity, and a release op is cheap to reissue by hand.

/**
 * @param {string} actingPositionId a Position this controller is Primary at
 * @param {object} op `{ kind: 'RequestRelease'|'AnswerRelease'|'SetReleaseMode', ... }`
 * @param {{baseRev?: number, onAck?: Function}} [opts]
 */
export function sendEfspReleaseMutation(actingPositionId, op, { baseRev, onAck } = {}) {
  return sendEfsp({
    version: 1, type: 'efsp-release-mutation',
    clientMutationId: crypto.randomUUID(),
    actingPositionId, ...(Number.isInteger(baseRev) ? { baseRev } : {}), op,
  }, { onAck });
}
