'use strict';

// Numbers and letters as they are said on the radio (7110.65 2-4-16, 2-4-17), in capitals: the ATIS (atis/text.js) and the
// simulated pilots (voices/words.js) speak alike. Pure.

const DIGITS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINER'];
const PHONETIC = Object.freeze({
  A: 'ALFA', B: 'BRAVO', C: 'CHARLIE', D: 'DELTA', E: 'ECHO', F: 'FOXTROT', G: 'GOLF', H: 'HOTEL', I: 'INDIA',
  J: 'JULIETT', K: 'KILO', L: 'LIMA', M: 'MIKE', N: 'NOVEMBER', O: 'OSCAR', P: 'PAPA', Q: 'QUEBEC', R: 'ROMEO',
  S: 'SIERRA', T: 'TANGO', U: 'UNIFORM', V: 'VICTOR', W: 'WHISKEY', X: 'X-RAY', Y: 'YANKEE', Z: 'ZULU',
});

/** Each digit of `n` (a non-negative integer, or digits as text) as a word. */
const digits = (n) => String(n).split('').map(d => DIGITS[Number(d)]).join(' ');

/** A height in feet, to the hundred: "TWO THOUSAND FIVE HUNDRED", "NINER HUNDRED", "ONE TWO THOUSAND". */
function spokenHeight(ft) {
  const thousands = Math.floor(ft / 1000);
  const hundreds = Math.round((ft % 1000) / 100);
  const parts = [];
  if (thousands > 0) parts.push(`${digits(thousands)} THOUSAND`);
  if (hundreds > 0) parts.push(`${digits(hundreds)} HUNDRED`);
  return parts.length ? parts.join(' ') : 'ZERO';
}

/** A line as text to speech wants it: sentences, words in small letters, single letters capital. */
const asSentence = (capitals) => {
  const small = capitals.replace(/[A-Z][A-Z'-]+/g, w => w.toLowerCase());
  return `${small.charAt(0).toUpperCase()}${small.slice(1)}.`;
};

module.exports = { PHONETIC, digits, spokenHeight, asSentence };
