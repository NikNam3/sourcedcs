'use strict';

// The typed words of a ship aircraft's way back, on the ship aircraft (facts/ship-aircraft/recovery.js; short, local words).
//   SWEET                    friendly                            CKIN [5.5] · FUEL 4.1   checked in; fuel in thousands of pounds
//   EAT 26 [A|B]             its approach time, the minute or the hour and minute, and which approach
//   ESTB [5.5] · COMM [5.5]  it holds; it commences              X COMM                  back to the stack or the tanker
//   WO · SPIN · ZONE         wave off; up and round again; into the ship's zone
//   HOOKUP · HOOKDN          touch and goes, or a landing        AGAIN · X AGAIN         it lands and launches again

const { grammarOf, single, noMoreThan, missingWord, extraWord } = require('./words.js');
const { hhmmAfter } = require('./time.js');
const { refuse } = require('../refusal.js');

const FUEL = /^\d{1,2}(\.\d)?$/;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** A kind with a fuel state behind it, `optional` or not. */
const withFuel = (kind, optional) => (words) => {
  if (optional && words.length === 1) return { kind, args: {} };
  return missingWord(words, 1, 'fuel') ?? (FUEL.test(words[1]) ? noMoreThan(words, 2) ?? { kind, args: { fuelLb: Math.round(Number(words[1]) * 1000) } }
    : extraWord(words[1]));
};

/** The next time the clock shows minute `mm`; `hhmm` its first moment from now on. */
function timeOf(word, now) {
  if (/^\d{4}$/.test(word)) return hhmmAfter(word, now);
  if (!/^[0-5]\d$/.test(word)) return null;
  const at = Math.floor(now / HOUR_MS) * HOUR_MS + Number(word) * MINUTE_MS;
  return at >= now ? at : at + HOUR_MS;
}

function approachTime(words, ctx) {
  const missing = missingWord(words, 1, 'time');
  if (missing) return missing;
  const approachAt = timeOf(words[1], ctx.now);
  if (approachAt === null) return refuse('BAD_ARGS', { detail: `not a time: ${words[1]}` });
  if (words.length === 2) return { kind: 'assign', args: { approachAt } };
  return /^[AB]$/.test(words[2]) ? noMoreThan(words, 3) ?? { kind: 'assign', args: { approachAt, approach: words[2] } } : extraWord(words[2]);
}

module.exports = grammarOf('recovery', {
  '^SWEET$': single('friendly'),
  '^CKIN$': withFuel('checkIn', true),
  '^FUEL$': withFuel('fuel', false),
  '^EAT$': approachTime,
  '^ESTB$': withFuel('established', true),
  '^COMM$': withFuel('commence', true),
  '^X COMM$': single('resume'),
  '^WO$': single('waveOff'),
  '^SPIN$': single('spin'),
  '^ZONE$': single('clearZone'),
  '^HOOKUP$': single('hook', { up: true }),
  '^HOOKDN$': single('hook', { up: false }),
  '^AGAIN$': single('again', { on: true }),
  '^X AGAIN$': single('again', { on: false }),
});
