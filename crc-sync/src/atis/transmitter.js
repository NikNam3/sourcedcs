'use strict';

// The ATIS transmitter (docs/adr/0189): crc-sync plays each field's broadcast itself. A field on the air has one SRS connection
// (radio/relay-srs-client.js), named `<ICAO> ATIS` and placed at the field, tuned to its UHF and optional VHF records
// (frequencies.js transmitHz); every packet carries both. It is opened once, kept over all broadcasts and closed when the field
// goes off the air. The next play starts PAUSE_MS after the last one ended, with the text the loop holds then. What keeps a
// field silent is warned once, until it has played again.
//
// Never through DCS-gRPC's SRS Transmit: every call opens a new SRS connection inside DCS and never closes it, however the call
// ends (DCS-gRPC srs/src/stream.rs, up to 0.8.1). On 2026-12-23 there were 1,300 of them after six hours.

const { playFrames } = require('../radio/play-frames');
const { notReadyReason } = require('../radio/srs/srs-connection');
const { segmentKey, RELAY_UNIT_ID } = require('../radio/relay-decision');
const { Modulation } = require('../radio/srs/sync-message');

const PAUSE_MS = 5000;

/**
 * @param {object} d
 * @param {{ framesOf(text): Buffer[]|null }} d.speech atis/speech.js
 * @param {(o: { name, position, onPacket }) => object} d.createConnection radio/relay-srs-client.js
 * @param {{ now(): number }} d.wallClock
 * @param {{ setTimeout, clearTimeout }} [d.timers]
 * @param {{ warn, info }} d.log
 * @returns {{ keep(field, play: { text, hz: number[], position }): void, stop(field): void, stopAll(): void }}
 */
function createTransmitter({ speech, createConnection, wallClock, timers = { setTimeout, clearTimeout }, log }) {
  const stations = new Map(); // field -> { conn, play, isPlaying, nextAt, packetNumber }
  const said = new Map(); // field -> the last error warned, null once it has played

  function note(field, error) {
    if (said.get(field) === error) return;
    said.set(field, error);
    if (error) log.warn('ATIS transmit failed', { field, error }); else log.info('ATIS broadcast sent', { field });
  }

  function open(field, { lat, lon, alt }) {
    const conn = createConnection({ name: `${field} ATIS`, position: { lat, lng: lon, alt }, onPacket() {} });
    const station = { conn, play: null, isPlaying: false, nextAt: 0, packetNumber: 0 };
    stations.set(field, station);
    return station;
  }

  function start(field, station, frames, hz) {
    const { conn } = station;
    const segments = { frequencies: hz, modulations: hz.map(() => Modulation.AM), encryptions: hz.map(() => 0) };
    const send = (audio) => notReadyReason(conn.state()) === null && conn.send({ audio, ...segments, unitId: RELAY_UNIT_ID, packetNumber: station.packetNumber += 1,
      retransmissionCount: 0, originalGuid: conn.guid, guid: conn.guid });
    station.isPlaying = true;
    station.play = playFrames({ frames, send, wallClock, timers, onDone(isWhole) {
      station.isPlaying = false;
      station.nextAt = wallClock.now() + PAUSE_MS;
      note(field, isWhole ? null : 'the SRS connection was lost');
    } });
  }

  function stop(field) {
    const station = stations.get(field);
    if (!station) return;
    stations.delete(field);
    if (station.play) station.play.stop();
    station.conn.stop();
  }

  return {
    keep(field, { text, hz, position }) {
      if (hz.length === 0) return;
      const frames = speech.framesOf(text); // asked while the last one still plays, so a new letter is ready after it
      const station = stations.get(field) ?? open(field, position);
      const channels = hz.map(h => segmentKey(h, Modulation.AM));
      if (station.conn.channels().join() !== channels.join()) station.conn.setChannels(channels);
      if (station.isPlaying || frames === null || wallClock.now() < station.nextAt) return;
      const state = station.conn.state();
      if (notReadyReason(state) === null) start(field, station, frames, hz);
      else if (state.error) note(field, state.error); // without one it is still connecting
    },
    stop,
    stopAll: () => [...stations.keys()].forEach(stop),
  };
}

module.exports = { createTransmitter, PAUSE_MS };
