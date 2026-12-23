'use strict';

// The ATIS broadcast as sound (docs/adr/0189): the text to speech (speech/piper.js) is asked for one line of the text at a time,
// and a line made once is kept, so a broadcast repeated costs nothing and a new letter only the lines that changed. Between two
// lines there is a short pause of silent frames.

const { asSentence } = require('../spoken');

/** One of the chosen speakers of config/voices.json, a little slower than the pilots: an ATIS is written down. */
const VOICE = Object.freeze({ model: 'en_US-libritts_r-medium', speaker: 623, speed: 1, sound: 'plain' });
/** 40 ms of silence in Opus: two CELT frames of 20 ms, mono. */
const SILENCE = Buffer.from([0xf9, 0xff, 0xfe, 0xff, 0xfe]);
const PAUSE_FRAMES = 8;
/** Lines kept, the one unused longest goes first; far more than the fields on the air say at once. */
const MAX_LINES = 500;

/** @param {{ piper: { isBusy(): boolean, speak(call): Promise<Buffer[]|null> } }} d */
function createAtisSpeech({ piper }) {
  const sounds = new Map(); // line -> frames, the last used at the end

  async function make(lines) {
    for (const line of lines) {
      const frames = await piper.speak({ ...VOICE, text: asSentence(line.replace(/\.$/, '')) });
      if (!frames) return; // asked again at the next tick
      sounds.set(line, frames);
      if (sounds.size > MAX_LINES) sounds.delete(sounds.keys().next().value);
    }
  }

  return {
    /** The frames of a broadcast, or null while they are being made. */
    framesOf(text) {
      const lines = text.split('\n');
      const missing = [...new Set(lines)].filter(l => !sounds.has(l));
      if (missing.length > 0) {
        if (!piper.isBusy()) make(missing);
        return null;
      }
      return lines.flatMap((line, i) => {
        const frames = sounds.get(line);
        sounds.delete(line);
        sounds.set(line, frames);
        return i === 0 ? frames : [...Array(PAUSE_FRAMES).fill(SILENCE), ...frames];
      });
    },
  };
}

module.exports = { createAtisSpeech, SILENCE, PAUSE_FRAMES };
