'use strict';

// The ATIS transmitter (V26-PLAN-4A step 6, ADR 0189; amends docs/adr/0158 §5): crc-sync plays each field's broadcast
// itself through DCS-gRPC's text-to-speech (grpc-client.js transmitAtis), no longer a client's loop through
// POST /api/atis-transmit. A TransmitRequest carries one frequency, so a play starts one Transmit per frequency (the
// field's UHF and optional VHF records, frequencies.js transmitHz) at once; the next play starts PAUSE_MS after every one
// of them has finished (the Transmit answers when the speech has played), with the text the loop holds then. stop()
// cancels what is in flight. One loop per field, crc-sync's own, so no client owns a frequency any more (the old
// AtisStore is gone). A failed Transmit is warned once per field and error, and tried again after the pause.

const PAUSE_MS = 5000;

/**
 * @param {object} d
 * @param {{ transmitAtis(opts): { call: { cancel(): void }|null, promise: Promise } }} d.grpcClient
 * @param {number} d.coalition the own coalition (CRCSYNC_COALITION): who hears it on SRS
 * @param {{ now(): number }} d.wallClock
 * @param {{ warn }} d.log
 * @returns {{ keep(field, play: { text, hz: number[], position }): void, stop(field): void }}
 */
function createTransmitter({ grpcClient, coalition, wallClock, log }) {
  const plays = new Map(); // field -> { calls, nextAt }
  const warned = new Map(); // field -> the last error warned

  function start(field, { text, hz, position }) {
    const entry = { calls: [], nextAt: Infinity };
    plays.set(field, entry);
    entry.calls = hz.map(frequency => grpcClient.transmitAtis({ text, frequency, coalition, position, clientName: `${field} ATIS` }));
    Promise.allSettled(entry.calls.map(c => c.promise)).then((results) => {
      if (plays.get(field) !== entry) return; // stopped meanwhile
      entry.calls = [];
      entry.nextAt = wallClock.now() + PAUSE_MS;
      const failed = results.find(r => r.status === 'rejected');
      const error = failed ? (failed.reason && failed.reason.message) || 'transmit failed' : null;
      if (error && warned.get(field) !== error) log.warn('ATIS transmit failed', { field, error });
      if (error) warned.set(field, error); else warned.delete(field);
    });
  }

  return {
    keep(field, play) {
      const entry = plays.get(field);
      if (entry && (entry.calls.length > 0 || wallClock.now() < entry.nextAt)) return;
      if (play.hz.length === 0) return;
      start(field, play);
    },
    stop(field) {
      const entry = plays.get(field);
      if (!entry) return;
      plays.delete(field);
      for (const c of entry.calls) if (c.call) c.call.cancel();
    },
  };
}

module.exports = { createTransmitter, PAUSE_MS };
