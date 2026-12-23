'use strict';
// One SRS client (docs/adr/0195): its GUID, the TCP sync link and the UDP voice link, joined. crc-desktop's session and
// crc-sync's relay both hold a pool of these (connection-pool.js); what the radios are called and what the server is
// told about them is the owner's (`getName`, `radioInfo`).
//
// The voice socket opens on every sync connect, and greets the server a second time when the server has answered our
// SYNC. The SRS server (UDPVoiceRouter.cs) echoes a GUID it does not know yet without storing the address, so a first
// greeting that overtook the SYNC would leave this client deaf until the next keepalive, 15 s later.
// Reconnect and backoff are sync-link.js's; a TCP reconnect keeps the GUID.

const { createSyncLink } = require('./sync-link');
const { createVoiceLink } = require('./voice-link');
const { MAX_RADIOS, MsgType } = require('./sync-message');
const { encodeVoicePacket } = require('./voice-packet');

/**
 * Why a connection in this state cannot hear and transmit, or null when it can.
 * @param {{connected:boolean, udpReady:boolean, error:string|null}} state
 */
function notReadyReason(state) {
  if (state.connected && state.udpReady) return null;
  return state.error || (state.connected ? 'SRS voice link not ready' : 'not connected to SRS');
}

/**
 * @param {object} o
 * @param {string} o.host @param {number} o.port @param {string} o.guid
 * @param {() => string} o.getName the name in the SRS client list
 * @param {number} o.coalition as SRS numbers it
 * @param {{lat:number, lng:number, alt:number}} [o.position] sync-link.js's
 * @param {(channels:string[]) => object} o.radioInfo the RadioInfo (sync-message.js) for the channels it is tuned to
 * @param {(packet:object, conn:object) => void} o.onPacket every decoded voice packet it hears
 * @param {() => void} o.onState its state changed
 * @param {(msg:object) => void} [o.onMessage] every sync message of the server
 * @param {object} [o.deps] {net, dgram, timers, now} for tests
 * @param {(msg:string) => void} [o.log]
 */
function createSrsConnection(o) {
  const deps = o.deps || {};
  let channels = [];
  let started = false;
  let lastConnected = false;

  const sync = createSyncLink({
    host: o.host, port: o.port, guid: o.guid, getName: o.getName, coalition: o.coalition, position: o.position,
    getRadioInfo: () => o.radioInfo(channels),
    onState: (s) => {
      if (s.connected && !lastConnected) voice.reopen();
      lastConnected = s.connected;
      o.onState();
    },
    onMessage: (m) => {
      if (m.MsgType === MsgType.SYNC) voice.ping();
      if (o.onMessage) o.onMessage(m);
    },
    net: deps.net, timers: deps.timers, now: deps.now, log: o.log,
  });
  const voice = createVoiceLink({
    host: o.host, port: o.port, guid: o.guid, dgram: deps.dgram, timers: deps.timers, log: o.log,
    onReady: () => o.onState(),
    onEcho: () => sync.heard(),
    onPacket: (p) => o.onPacket(p, conn),
  });

  const conn = {
    guid: o.guid,
    /** The channels its radios are tuned to, at most MAX_RADIOS. The first call starts the links. */
    setChannels(next) {
      if (next.length > MAX_RADIOS) throw new Error(`an SRS client has ${MAX_RADIOS} radios`);
      channels = next.slice();
      if (!started) { started = true; sync.start(); return; }
      sync.radiosChanged();
    },
    channels: () => channels.slice(),
    /** What the owner says about the radios, or the name, may have changed: the server is told if it did. */
    refresh() { sync.radiosChanged(); },
    /** @returns {boolean} false when UDP is not ready: nothing sent */
    send(packet) { return voice.send(encodeVoicePacket(packet)); },
    stop() { started = false; sync.stop(); voice.close(); },
    state() {
      const s = sync.state();
      return {
        connected: s.connected, udpReady: voice.isReady(), versionMismatch: s.versionMismatch, error: s.error || null,
        droppedPackets: voice.droppedPackets(),
      };
    },
  };
  return conn;
}

module.exports = { createSrsConnection, notReadyReason };
