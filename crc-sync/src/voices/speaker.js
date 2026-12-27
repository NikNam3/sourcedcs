'use strict';

// Says the waiting calls (docs/adr/0196): each tick it has the next one spoken by the text to speech while the pilot still
// "thinks", and puts the first one that is due, ready and has a gap on the air. The calls of a frequency go in their order; a
// frequency in use holds up its own calls only. What goes on the air is the text of this very tick: sound made for an older
// one is made again. A call on the air is finished, whatever happens on the strip or at the Position meanwhile.

const { createHash } = require('node:crypto');

/**
 * The flight's speaker, always the same one: of the list, or with none a number of which the text to speech makes one of its
 * model's.
 */
function speakerOf(flightId, speakers) {
  const n = createHash('sha256').update(flightId).digest().readUInt32BE(0);
  return speakers ? speakers[n % speakers.length] : n;
}

/**
 * @param {object} d
 * @param {{ waiting(), over(id, { isSaid, call }) }} d.calls @param {{ voiceOf }} d.pilots @param {object} d.piper @param {object} d.radio
 * @param {{ gapS: number }} d.settings @param {{ now() }} d.wallClock
 */
function createSpeaker({ calls, pilots, piper, radio, settings, wallClock }) {
  const sounds = new Map(); // call id -> { text, frames }

  const isReady = (call) => sounds.get(call.id)?.text === call.text;

  async function makeSound(call) {
    const { id, text, flight } = call;
    const { model, speakers, speed, sound } = pilots.voiceOf(flight);
    const frames = await piper.speak({ text, model, speaker: speakerOf(flight.id, speakers), speed, sound });
    if (frames) sounds.set(id, { text, frames }); else calls.over(id, { isSaid: false, call });
  }

  /** @param {object[]} waiting calls.js's, the one due first at the front */
  function firstToSay(waiting) {
    const now = wallClock.now();
    const heads = waiting.filter((c, i) => waiting.findIndex(o => o.channel === c.channel) === i);
    return heads.find(c => c.dueAt <= now && isReady(c) && radio.quietMs(c.channel) >= settings.gapS * 1000);
  }

  return {
    say(waiting) {
      for (const id of sounds.keys()) if (!waiting.some(c => c.id === id)) sounds.delete(id);
      const toMake = waiting.find(c => !isReady(c));
      if (toMake && !piper.isBusy()) makeSound(toMake);
      const call = radio.isOnAir() ? undefined : firstToSay(waiting);
      if (!call) return;
      const { frames } = sounds.get(call.id);
      calls.over(call.id, { isSaid: true, call });
      sounds.delete(call.id);
      radio.transmit(call.channel, frames);
    },
  };
}

module.exports = { createSpeaker, speakerOf };
