'use strict';

// How the simulated pilots talk (docs/adr/0196). A tuning file: the shipped config/voices.json, a copy in state/ layered over it
// key by key, the two name lists name by name. Read at start-up; a value that cannot be used stops it naming the key.

const { readShipped, readLayer } = require('../tuning-file');
const { readPath } = require('../state-paths');
const { BANDS } = require('../radio/bands');

const NAME = 'voices.json';
const NAME_LISTS = Object.freeze(['telephony', 'facilities']);

const isWithin = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
/** What the text to speech can do to a voice (piper/sound.py SOUNDS). */
const SOUNDS = Object.freeze(['plain', 'hard']);
const isSpeakers = (v) => v === null || (Array.isArray(v) && v.length > 0 && v.every(n => Number.isInteger(n) && n >= 0));
const isVoice = (v) => typeof v.model === 'string' && /^[\w-]+$/.test(v.model) && isSpeakers(v.speakers) && isWithin(v.speed, 0.5, 2)
  && SOUNDS.includes(v.sound) && Object.hasOwn(BANDS, v.band);
const isRange = (v) => Array.isArray(v) && v.length === 2 && v.every(s => isWithin(s, 0, 60)) && v[0] <= v[1];
const isNames = (v) => Object.values(v).every(n => typeof n === 'string' && n.trim() !== '');

const VOICE = 'a { model, speakers a list of numbers or null, speed 0.5 to 2, sound plain or hard, band VHF or UHF }';
const RANGE = 'two numbers of seconds from 0 to 60, the smaller first';
const CHECKS = Object.freeze({
  civil: [isVoice, VOICE],
  military: [isVoice, VOICE],
  readbackS: [isRange, RANGE],
  checkInS: [isRange, RANGE],
  gapS: [(v) => isWithin(v, 0.2, 30), 'a number of seconds from 0.2 to 30'],
  giveUpS: [(v) => isWithin(v, 10, 600), 'a number of seconds from 10 to 600'],
  telephony: [isNames, 'letters and what they are called'],
  facilities: [isNames, 'Facility ids and what they are called'],
});

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** @returns {{ civil: object, military: object, readbackS: number[], checkInS: number[], gapS: number, giveUpS: number,
 *   telephony: Record<string, string>, facilities: Record<string, string> }} */
function loadVoiceSettings({ env }) {
  const shipped = readShipped(NAME);
  const layer = readLayer(NAME, readPath(NAME, undefined, env), shipped, { freeMaps: NAME_LISTS }) ?? {};
  const settings = {};
  for (const [key, [fits, what]] of Object.entries(CHECKS)) {
    const over = layer[key];
    const isMap = isPlain(shipped[key]);
    settings[key] = isMap && isPlain(over) ? { ...shipped[key], ...over } : over ?? shipped[key];
    if (isMap !== isPlain(settings[key]) || !fits(settings[key])) throw new Error(`[tuning] ${NAME}: ${key} must be ${what}`);
  }
  return settings;
}

module.exports = { loadVoiceSettings };
