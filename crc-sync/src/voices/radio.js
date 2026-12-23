'use strict';

// The simulated pilots on SRS (docs/adr/0196): the shared connection pool (radio/srs/connection-pool.js) with connections of its
// own, tuned to the frequencies the pilots are on, so it hears when one is free. It sends a call as any client does, never as a
// relayed one: the relay (radio/relay-service.js), another client to the server, hears it and brings it once to the
// frequencies linked with it. That copy comes back here on those, which keeps them busy, as they are.
// One call at a time over all frequencies: receivers tell voices apart by the sending GUID, and two calls on linked
// frequencies would start on top of each other.

const { createConnectionPool } = require('../radio/srs/connection-pool');
const { notReadyReason } = require('../radio/srs/srs-connection');
const { channelOf, segmentKey, RELAY_UNIT_ID } = require('../radio/relay-decision');

const FRAME_MS = 40;
/** Later than this the rest of a call moves back; sent all at once, the late frames would play over each other. */
const MAX_LATE_MS = 80;

/**
 * @param {object} d
 * @param {({ onPacket, onState }) => object} d.createConnection radio/relay-srs-client.js
 * @param {{ now() }} d.wallClock
 * @param {{ setTimeout, clearTimeout }} [d.timers]
 */
function createPilotRadio({ createConnection, wallClock, timers = { setTimeout, clearTimeout } }) {
  const quietSince = new Map(); // channel -> since when it is quiet and listened to
  let packetNumber = 0;
  let onAir = null; // { channel, timer } while a call goes out

  function onPacket(packet) {
    packet.frequencies.forEach((hz, i) => {
      const channel = segmentKey(hz, packet.modulations[i]);
      if (quietSince.has(channel)) quietSince.set(channel, wallClock.now());
    });
  }
  const pool = createConnectionPool({ createConnection: () => createConnection({ onPacket, onState() {} }) });
  const readyOn = (channel) => pool.connections().find(c => c.channels().includes(channel) && notReadyReason(c.state()) === null);

  function frame(channel, audio) {
    const { hz, modulation } = channelOf(channel);
    const conn = readyOn(channel);
    packetNumber += 1;
    return Boolean(conn) && conn.send({ audio, frequencies: [hz], modulations: [modulation], encryptions: [0], unitId: RELAY_UNIT_ID,
      packetNumber, retransmissionCount: 0, originalGuid: conn.guid, guid: conn.guid });
  }

  return {
    /**
     * The channels to be tuned now, whole; the one a call goes out on stays. Called every tick, which also finds those that
     * began or ceased to be heard.
     */
    tune(channels) {
      const want = [...new Set(onAir ? [...channels, onAir.channel] : channels)];
      const now = pool.connections().flatMap(c => c.channels());
      if (want.length !== now.length || want.some(c => !now.includes(c))) pool.setChannels(want);
      for (const c of quietSince.keys()) if (!want.includes(c) || !readyOn(c)) quietSince.delete(c);
      for (const c of want) if (!quietSince.has(c) && readyOn(c)) quietSince.set(c, wallClock.now());
    },
    /** How long the channel has been quiet, in ms; -1 when it is not listened to. */
    quietMs: (channel) => (quietSince.has(channel) ? wallClock.now() - quietSince.get(channel) : -1),
    isOnAir: () => onAir !== null,
    /** Sends the Opus frames in real time. A connection lost meanwhile ends the call there. */
    transmit(channel, frames) {
      let start = wallClock.now();
      let next = 0;
      const step = () => {
        onAir = null;
        const lateMs = wallClock.now() - (start + next * FRAME_MS);
        if (lateMs > MAX_LATE_MS) start += lateMs;
        while (next < frames.length && start + next * FRAME_MS <= wallClock.now()) if (!frame(channel, frames[next++])) return;
        if (quietSince.has(channel)) quietSince.set(channel, wallClock.now());
        // the last frame is heard for its 40 ms before another call may start
        if (wallClock.now() < start + frames.length * FRAME_MS) {
          onAir = { channel, timer: timers.setTimeout(step, start + next * FRAME_MS - wallClock.now()) };
        }
      };
      step();
    },
    stop() {
      if (onAir) timers.clearTimeout(onAir.timer);
      onAir = null;
      pool.stop();
    },
  };
}

module.exports = { createPilotRadio, FRAME_MS };
