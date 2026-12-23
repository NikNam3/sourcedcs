'use strict';
// The SRS side of one renderer connection (ADR 0158 §1, 0195): the radio slots, the push-to-talk and the state, once,
// on as many SRS connections as the slots need (connection-pool.js). It holds no audio: Opus frames come in from the
// renderer and go out to it as they are.
//
// Transmit: `ptt(true, radioIds)` names the radios; every Opus frame then goes out as one packet carrying every
// frequency of them (ADR 0158 §4, controller side), retransmissionCount 0, as client.py. One connection sends it, also
// for frequencies another one is tuned to: the SRS server does not look at the sender's radios, and a packet per
// connection would be heard twice by a listener tuned to both. The first ready connection keeps the whole transmission;
// when it drops, the next frame leaves on another. With none ready a press is refused in the state (S-RADIO-1 RQ4).
// Receive: a packet is handed on with every radio it matches (radio-slots.js), whichever connection heard it. One that
// matches none is dropped and counted: the server sent something we did not tune. Two things are dropped:
//  - a packet whose `originalGuid` is one of ours: our own voice, back on another of our connections or relayed by
//    crc-sync (docs/adr/0160) onto a frequency we hear. No echo;
//  - a further copy of a packet (rx-dedupe.js): heard by two connections, or the relay's copy of a pilot heard directly.
// Intercom (H183, client.py add_intercom/set_intercom_unit): SRS routes an intercom packet to the clients with the
// sender's unit id. Joining another client's intercom is taking its unit id as our own, `setIntercomUnit(id)`; null
// goes back to the shared intercom, SHARED_INTERCOM_UNIT_ID (docs/adr/0166). Only the connection with the intercom radio
// reports the unit id, so a controller is in the others' intercom picker once.

const { createSrsConnection, notReadyReason } = require('./srs-connection');
const { createConnectionPool, MAX_CHANNELS } = require('./connection-pool');
const { radioInfoDict, Modulation } = require('./sync-message');
const { buildSlots, slotsOf, matchRadioIds, txChannels, selectedSlot } = require('./radio-slots');
const { createClientList } = require('./srs-client-list');
const { createRxDedupe } = require('./rx-dedupe');

/**
 * The unit id every CRC sends unless it joined an intercom: SRS's own shared intercom for clients outside DCS,
 * `DCSPlayerRadioInfo.UnitIdOffset` (100000000) + `IntercomOffset` 1, as SRS's external AWACS mode sends it
 * (docs/adr/0166). SRS routes an intercom packet by unit id, so every CRC and every SRS client in external AWACS mode on
 * intercom 1 share it. The unit id means nothing on a packet that is not intercom.
 */
const SHARED_INTERCOM_UNIT_ID = 100000001;

const NO_TX = Object.freeze({ frequencies: [], modulations: [], encryptions: [], radioIds: [] });
const isReady = (conn) => notReadyReason(conn.state()) === null;

/**
 * @param {object} o
 * @param {string} o.host @param {number} o.port
 * @param {ReturnType<import('./own-guids').createOwnGuids>} o.guids one per app run
 * @param {string} o.name until setName @param {number} [o.coalition]
 * @param {(state:object) => void} o.onState
 * @param {(rx:{header:object, opus:Buffer}) => void} o.onRx
 * @param {boolean} [o.debug] CRC_SRS_DEBUG=1 (srs-route.js)
 * @param {object} [o.deps] {net, dgram, timers, now} for tests
 * @param {(msg:string) => void} [o.log]
 */
function createSrsSession(o) {
  const deps = o.deps || {};
  const log = o.log || (() => {});
  const now = deps.now || Date.now; // housekeeping: the dedupe window
  let name = o.name, slots = [], invalid = [];
  let pttDown = false, tx = NO_TX, sender = null, pttError = null;
  let packetNumber = 0, unmatched = 0, duplicates = 0, unitId = SHARED_INTERCOM_UNIT_ID;
  const dedupe = createRxDedupe();
  const clients = createClientList({ isOwn: o.guids.has });

  const nameOf = (index) => (index === 0 ? name : `${name} ${index + 1}`);

  function radioInfo(index, channels) {
    const own = slotsOf(slots, channels);
    const intercom = own.some(s => s.modulation === Modulation.INTERCOM);
    return radioInfoDict({
      radios: own.map(s => ({
        hz: s.hz, modulation: s.modulation, name: s.name, model: 'crc',
        intercomUnitId: s.modulation === Modulation.INTERCOM ? unitId : 0,
      })),
      unit: nameOf(index), unitId: intercom ? unitId : 0, selected: selectedSlot(own, tx.radioIds),
    });
  }

  const pool = createConnectionPool({
    minConnections: 1, // in the SRS client list also with no radio
    createConnection: (index) => createSrsConnection({
      host: o.host, port: o.port, guid: index === 0 ? o.guids.app : o.guids.fresh(),
      getName: () => nameOf(index), coalition: o.coalition || 0,
      radioInfo: (channels) => radioInfo(index, channels),
      onPacket, onState, onMessage: (m) => { if (clients.heard(m)) emit(); },
      deps, log,
    }),
  });

  function onState() {
    if (!pool.connections().some(c => c.state().connected)) clients.clear();
    emit();
  }

  // One log line per received transmission, to see whose audio arrives on what.
  const traced = new Map();
  function traceRx(p) {
    const key = `${p.originalGuid}|${p.guid}`, t = now();
    if (t - (traced.get(key) || 0) > 2000) {
      log(`rx from=${p.guid} original=${p.originalGuid}${o.guids.has(p.originalGuid) ? ' (OURS)' : ''} rt=${p.retransmissionCount} unit=${p.unitId} freqs=${p.frequencies.map(f => (f / 1e6).toFixed(3)).join(',')}`);
    }
    traced.set(key, t);
  }

  function onPacket(p) {
    if (o.debug) traceRx(p);
    if (o.guids.has(p.originalGuid)) return;
    const radioIds = matchRadioIds(slots, p.frequencies, p.modulations, p.encryptions);
    if (!radioIds.length) { unmatched++; return; }
    if (!dedupe.first(p, now())) { duplicates++; return; }
    o.onRx({
      header: { radioIds, guid: p.guid, originalGuid: p.originalGuid, packetNumber: p.packetNumber, retransmissionCount: p.retransmissionCount },
      opus: p.audio,
    });
  }

  /** The connection this transmission leaves on: the one it began on while that works, else the first ready one, or null. */
  function currentSender() {
    const open = pool.connections();
    if (!sender || !open.includes(sender) || !isReady(sender)) sender = open.find(isReady) || null;
    return sender;
  }

  const namesOn = (channels) => slotsOf(slots, channels).map(s => s.name).join(', ');

  function connectionError(open) {
    const down = open.filter(c => !isReady(c));
    if (!down.length) return null;
    if (down.length === open.length) return down[0].state().error;
    return `not receiving ${down.map(c => namesOn(c.channels())).join(', ')}: ${notReadyReason(down[0].state())}`;
  }

  function state() {
    const open = pool.connections();
    const states = open.map(c => c.state());
    const untuned = pool.untuned();
    return {
      connected: states.some(s => s.connected),
      udpReady: open.some(isReady),
      versionMismatch: states.some(s => s.versionMismatch),
      error: (untuned.length ? `more than ${MAX_CHANNELS} channels; not tuned: ${namesOn(untuned)}` : null)
        || pttError || connectionError(open),
      invalidRadioIds: invalid,
      txRadioIds: pttDown ? tx.radioIds : [],
      unmatchedPackets: unmatched,
      droppedPackets: states.reduce((n, s) => n + s.droppedPackets, 0),
      duplicatePackets: duplicates,
      unitId,
      srsClients: clients.list(),
    };
  }
  function emit() { o.onState(state()); }
  /** The name, the slots, the selection or the unit id changed: each connection tells the server what is new on it. */
  function changed() {
    for (const c of pool.connections()) c.refresh();
    emit();
  }

  return {
    start() { pool.setChannels(slots.map(s => s.key)); },
    stop() { pool.stop(); },
    /** @param {Array<{id:string, mhz:number, modulation?:string, label?:string}>} radios */
    setRadios(radios) {
      ({ slots, invalid } = buildSlots(radios));
      if (pttDown) tx = txChannels(slots, tx.radioIds);
      pool.setChannels(slots.map(s => s.key));
      changed();
    },
    ptt(down, radioIds) {
      if (down) {
        tx = txChannels(slots, radioIds || []);
        pttError = !currentSender() ? 'SRS voice link not ready: not transmitting' : (!tx.frequencies.length ? 'no tuned radio to transmit on' : null);
        pttDown = !pttError;
      } else {
        pttDown = false; pttError = null; sender = null;
      }
      changed();
    },
    /** The name in the SRS client list; the connections stay up. */
    setName(next) { name = next; changed(); },
    /** Join another client's intercom by taking its unit id; null for the shared default. */
    setIntercomUnit(id) {
      const next = Number.isInteger(id) && id > 0 ? id : SHARED_INTERCOM_UNIT_ID;
      if (next === unitId) return;
      unitId = next;
      changed();
    },
    /** One Opus frame from the renderer's encoder. Sent only while the key is down. */
    txFrame(opus) {
      if (!pttDown || !tx.frequencies.length) return false;
      packetNumber++;
      const conn = currentSender();
      if (!conn) return false;
      return conn.send({
        audio: opus, frequencies: tx.frequencies, modulations: tx.modulations, encryptions: tx.encryptions,
        unitId, packetNumber, retransmissionCount: 0, originalGuid: conn.guid, guid: conn.guid,
      });
    },
    state,
  };
}

module.exports = { createSrsSession, SHARED_INTERCOM_UNIT_ID };
