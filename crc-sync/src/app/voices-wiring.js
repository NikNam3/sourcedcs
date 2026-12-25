'use strict';

// The simulated pilots' voices (docs/adr/0196), put together for createApp. CRCSYNC_PIPER_URL names the text to speech (the
// piper container); without it there are no voices, and nothing here runs. The overflights themselves know nothing of it.

const SrsClient = require('../srs-client');
const { createRelaySrsClient, srsCoalitionOf } = require('../radio/relay-srs-client');
const { piperUrlOf } = require('../speech/piper');
const { createVoices } = require('../voices/index.js');
const { loadVoiceSettings } = require('../voices/settings.js');

const TICK_MS = 250;
/** The pilots' name in the SRS client list. */
const PILOTS_NAME = 'CRC PILOTS';

/**
 * @param {object} d
 * @param {object} d.env @param {object} d.flight the flight runtime @param {(pos) => string} d.whoWorks traffic-wiring.js's
 * @param {{ positionFrequencies(facilityId) }} d.serviceFrequencies @param {{ transitionAltFt(), theatre }} d.theaterContext
 * @param {{ nameFor(theater, icao) }} d.airfields airfields.js
 * @param {() => Record<string, string|null>} d.atisOffReasons app/atis-wiring.js: field -> why its ATIS is not on the air, null when it is
 * @param {number} d.ownCoalition DCS-gRPC numbering @param {{ now() }} d.missionClock @param {{ now() }} d.wallClock
 * @param {() => number} [d.random] @param {Function} [d.createConnection] tests: replaces the SRS connection
 * @param {typeof fetch} [d.fetch] @param {{ warn, info }} d.log
 * @returns {{ tickers: object[], stop(): void }}
 */
function createVoicesWiring({ env, flight, whoWorks, serviceFrequencies, theaterContext, airfields, atisOffReasons, ownCoalition, missionClock, wallClock,
  random = Math.random, createConnection, fetch, log }) {
  const url = piperUrlOf(env);
  if (url === null) return { tickers: [], stop() {} };
  const srs = { ...SrsClient.endpointOf(env), coalition: srsCoalitionOf(ownCoalition), name: PILOTS_NAME };
  const voices = createVoices({ piper: { url, fetch }, settings: loadVoiceSettings({ env }), flight, whoWorks,
    positionFrequencies: (facilityId) => serviceFrequencies.positionFrequencies(facilityId),
    transitionAltFt: () => theaterContext.transitionAltFt(), airportName: (icao) => airfields.nameFor(theaterContext.theatre || null, icao),
    isAtisOnAir: (field) => atisOffReasons()[field] === null,
    createConnection: createConnection || ((on) => createRelaySrsClient({ ...srs, ...on })),
    clock: missionClock, wallClock, random, log });
  return { tickers: [{ name: 'voices', periodMs: TICK_MS, tick: () => voices.tick() }], stop: () => voices.stop() };
}

module.exports = { createVoicesWiring };
