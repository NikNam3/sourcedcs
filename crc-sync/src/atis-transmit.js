'use strict';

// POST /api/atis-transmit's handler (docs/adr/0158 §5): one ATIS loop tick on one or two frequencies (the airfield's
// UHF and its optional VHF). DCS-gRPC's TransmitRequest carries a single frequency, so a tick starts one SRS Transmit
// per frequency, concurrently, and answers once every one has finished: the client's loop waits for that answer before
// its next tick. Ownership stays per frequency in AtisStore; a start is refused whole when any of its frequencies is
// held by another client, and says which one. A stop releases (and cancels) every frequency of that loop.
//
// The frequencies are the airport's ATIS records, `<ICAO>/ATIS` and `<ICAO>/ATIS-VHF` (atis-frequencies.js,
// docs/wip/DES-SSOT-P05-FREQ.md §5.4): a request names the airport (`icao`), never a frequency. What each owner's loop
// on an airport last started on is kept here, so a record changed mid-loop releases the frequency no longer used at the
// next tick, and a stop releases what the loop started even when the records have changed since.

const { atisBandProblem } = require('./atis-frequencies');

const hzOf = (mhz) => Math.round(mhz * 1e6);

/**
 * The airport's ATIS frequencies in Hz, UHF first: the records', never the request's. Empty with no UHF record. A VHF
 * record outside the VHF band (an admin hand change, which skips crc-sync's check) is skipped, never transmitted:
 * `skipped` gets its warning.
 */
function frequenciesOf(atisFrequencies, icao, skipped) {
  const { uhf, vhf } = atisFrequencies.mhzOf(icao);
  if (uhf == null) return [];
  const problem = vhf == null ? null : atisBandProblem(`${icao}/ATIS-VHF`, vhf);
  if (problem) skipped(problem);
  const useVhf = vhf != null && !problem;
  return [...new Set(useVhf ? [hzOf(uhf), hzOf(vhf)] : [hzOf(uhf)])]; // one record equal to the other: one transmit
}

function mhzText(hz) { return (hz / 1e6).toFixed(3); }

/**
 * @param {object} deps
 * @param {import('./atis-store')} deps.atisStore
 * @param {{transmitAtis: (opts: object) => {call: object|null, promise: Promise<object>}}} deps.grpcClient
 * @param {{setAtisActive: (list: object[]) => void}} deps.wsHub
 * @param {{mhzOf: (icao: string) => {uhf: number|null, vhf: number|null}}} deps.atisFrequencies atis-frequencies.js
 * @param {{warn: (msg: string) => void}} [deps.log]
 * @returns {(req: {body?: object}, res: object) => void}
 */
function createAtisTransmitHandler({ atisStore, grpcClient, wsHub, atisFrequencies, log = console }) {
  const broadcast = () => wsHub.setAtisActive(atisStore.getActive());
  const warned = new Set(); // each out-of-band record's warning once, not every tick
  const skipped = (problem) => {
    if (warned.has(problem)) return;
    warned.add(problem);
    log.warn(`[atis] not transmitting on it: ${problem}`);
  };
  const loops = new Map(); // `${ownerId} ${icao}` -> the Hz its last tick started on

  return function atisTransmit(req, res) {
    const body = req.body || {};
    const { ownerId, icao, stop } = body;
    if (!ownerId) return res.status(400).json({ error: 'ownerId is required' });
    if (typeof icao !== 'string' || !icao) return res.status(400).json({ error: 'icao is required' });
    if (body.frequencies !== undefined || body.frequency !== undefined) {
      return res.status(400).json({ error: "the frequencies are the airport's ATIS records: send icao, not frequencies" });
    }
    const loopKey = `${ownerId} ${icao}`;
    const frequencies = frequenciesOf(atisFrequencies, icao, skipped);
    const last = loops.get(loopKey) || [];

    if (stop) {
      for (const f of new Set([...last, ...frequencies])) atisStore.stop(f, ownerId);
      loops.delete(loopKey);
      broadcast();
      return res.json({ ok: true });
    }

    if (!frequencies.length) {
      return res.status(404).json({ error: `${icao} has no ATIS frequency (${icao}/ATIS)`, reason: 'no-frequency' });
    }

    const refused = atisStore.firstRefused(frequencies, ownerId);
    if (refused != null) {
      return res.status(409).json({
        error: `Another client is already transmitting on ${mhzText(refused)}`,
        reason: 'in-use', frequency: refused,
      });
    }

    // A record changed mid-loop: the frequency no longer used is released (stop only touches this owner's own entries).
    for (const f of last) if (!frequencies.includes(f)) atisStore.stop(f, ownerId);
    loops.set(loopKey, frequencies);

    // What grpc-client.js's transmitAtis reads, with one frequency each.
    const { ssml, text, coalition, position, lat, lon, alt, clientName } = body;
    const calls = frequencies.map((frequency) => {
      const { call, promise } = grpcClient.transmitAtis({ ssml, text, coalition, position, lat, lon, alt, clientName, frequency });
      atisStore.start(frequency, ownerId, call);
      return { frequency, call, promise };
    });
    broadcast();

    Promise.allSettled(calls.map(c => c.promise)).then((results) => {
      calls.forEach(c => atisStore.finish(c.frequency, c.call));
      const failed = results.map((r, i) => ({ r, frequency: calls[i].frequency })).filter(x => x.r.status === 'rejected');
      if (failed.length) {
        const error = failed.map(x => `${mhzText(x.frequency)}: ${(x.r.reason && x.r.reason.message) || 'transmit failed'}`).join('; ');
        return res.status(503).json({ error, frequencies: failed.map(x => x.frequency) });
      }
      const durations = results.map(r => r.value && r.value.duration_ms).filter(d => d != null);
      res.json({ ok: true, duration_ms: durations.length ? Math.max(...durations) : undefined });
    });
  };
}

module.exports = { createAtisTransmitHandler };
