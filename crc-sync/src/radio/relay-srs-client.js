'use strict';

// One of crc-sync's SRS connections, the relay's (docs/adr/0160), the simulated pilots' (docs/adr/0196) or a field's ATIS
// (docs/adr/0189): TCP sync plus UDP
// voice, its radios tuned to the channels the pool gave it (at most MAX_RADIOS). The protocol code is the hand copy in
// srs/ (crc-desktop's app/srs/, parity test).
//
// What the SRS server is told: the owner's name (RELAY_NAME, unless given), the own coalition (CRCSYNC_COALITION in SRS
// numbering), unit id 1, and no position (0/0/0) unless given. The SRS source (ciribob, read 2026-11-10, docs/wip/RADIO-SRELAY.md) applies no line of
// sight or range on the server; a receiving client checks both against the *sender's* position, and a sender whose
// position is lat 0 / lng 0 counts as having none (`LatLngPosition.IsValid`) and is heard at any range. So the relay
// gets no position on purpose: a relayed transmission is heard as far as the controller's own. An ATIS
// gives its field's position: it is heard as far as its station reaches.
// Coalition 0 would be a spectator, whose audio the server drops under SPECTATORS_AUDIO_DISABLED, and under
// COALITION_AUDIO_SECURITY the server only routes between the same coalition: hence the own coalition.
//
// The two links, their reconnect and backoff are srs/srs-connection.js's.

const { createSrsConnection } = require('./srs/srs-connection');
const { radioInfoDict } = require('./srs/sync-message');
const { makeSrsGuid } = require('./srs/srs-guid');
const { channelOf, RELAY_UNIT_ID } = require('./relay-decision');

const RELAY_NAME = 'CRC RELAY';

/** DCS-gRPC's coalition (2 RED, 3 BLUE; surveillance/iff.js ownCoalitionFrom) as SRS numbers it (1 red, 2 blue). */
const srsCoalitionOf = (dcsCoalition) => (dcsCoalition === 2 ? 1 : 2);

/**
 * @param {object} o
 * @param {string} o.host @param {number} o.port
 * @param {number} o.coalition the SRS coalition (srsCoalitionOf)
 * @param {(packet:object, conn:object) => void} o.onPacket every decoded voice packet this connection hears
 * @param {string} [o.name] the name in the SRS client list
 * @param {{lat:number, lng:number, alt:number}} [o.position] where it transmits from; none is heard at any range
 * @param {() => void} [o.onState] connected, UDP ready or the error changed
 * @param {object} [o.deps] {net, dgram, timers, now, guid} for tests
 * @param {(msg:string) => void} [o.log]
 */
function createRelaySrsClient(o) {
  const deps = o.deps || {};
  const name = o.name || RELAY_NAME;
  return createSrsConnection({
    host: o.host, port: o.port, guid: deps.guid || makeSrsGuid(), getName: () => name, coalition: o.coalition, position: o.position,
    radioInfo: (channels) => radioInfoDict({
      radios: channels.map((key, i) => ({ ...channelOf(key), name: `radio${i + 1}`, model: 'crc' })),
      unit: name, unitId: RELAY_UNIT_ID, selected: 0,
    }),
    onPacket: o.onPacket,
    onState: () => { if (o.onState) o.onState(); },
    deps, log: o.log,
  });
}

module.exports = { createRelaySrsClient, srsCoalitionOf, RELAY_NAME };
