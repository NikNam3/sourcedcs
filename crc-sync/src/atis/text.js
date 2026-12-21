'use strict';

// The ATIS broadcast (V26-PLAN-4A step 5, ADR 0189), in the order of 7110.65 2-9-3, words as spoken (numbers digit by
// digit, 2-4-17; the phonetic alphabet, 2-4-16; heights in thousands and hundreds). One text: crc-sync sends it to the
// DCS-gRPC text-to-speech and the airport panel shows it. Pure. In 2-9-3's order:
//   - the field and the letter, the time of the weather, wind, visibility with the obstructions to vision and present
//     weather, sky, temperature, altimeter, then the remarks it must always carry: with a thunderstorm, "LIGHTNING.
//     CUMULONIMBUS." (DCS gives no direction, so none is said). No dew point (DCS has no humidity) and no transition
//     altitude (the FAA format has none);
//   - the approaches in use ("<approach> RUNWAY <r> APPROACH IN USE"), the landing runways that have none, and the
//     departure runways only where they differ from the landing ones;
//   - the closures that impact airport operations: each runway not OPEN (runway-status.js);
//   - the statement to read back hold short instructions;
//   - "ADVISE ON INITIAL CONTACT YOU HAVE INFORMATION <letter>".
// The NOTAM, PIREP and bird-activity items come with DES-V26 §7.4. Every input is known here: the on-air rule
// (on-air.js) keeps an ATIS with an unknown wind, sky or runway off the air.

const DIGITS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINER'];
const PHONETIC = Object.freeze({
  A: 'ALFA', B: 'BRAVO', C: 'CHARLIE', D: 'DELTA', E: 'ECHO', F: 'FOXTROT', G: 'GOLF', H: 'HOTEL', I: 'INDIA',
  J: 'JULIETT', K: 'KILO', L: 'LIMA', M: 'MIKE', N: 'NOVEMBER', O: 'OSCAR', P: 'PAPA', Q: 'QUEBEC', R: 'ROMEO',
  S: 'SIERRA', T: 'TANGO', U: 'UNIFORM', V: 'VICTOR', W: 'WHISKEY', X: 'X-RAY', Y: 'YANKEE', Z: 'ZULU',
});
const SIDES = Object.freeze({ L: 'LEFT', C: 'CENTER', R: 'RIGHT' });
const COVERS = Object.freeze({ FEW: 'FEW', SCT: 'SCATTERED', BKN: 'BROKEN', OVC: 'OVERCAST' });
const WEATHER = Object.freeze({ RAIN: 'RAIN', THUNDERSTORM: 'THUNDERSTORM', SNOW: 'SNOW', SNOWSTORM: 'HEAVY SNOW', FOG: 'FOG', MIST: 'MIST', DUST: 'DUST' });
// lateral-args.js's APPROACH_TYPES, as said.
const APPROACHES = Object.freeze({
  ILS: 'I L S', PA: 'P A R', SA: 'A S R', VA: 'VISUAL', CT: 'CONTACT', TAC: 'TACAN', RNAV: 'R NAV', GPS: 'G P S',
  NDB: 'N D B', VR: 'V O R', BC: 'BACK COURSE', FMS: 'F M S VISUAL',
});
const FRACTIONS = Object.freeze({ 0.25: 'ONE QUARTER', 0.5: 'ONE HALF', 0.75: 'THREE QUARTERS' });
// A runway that is not open, as the ATIS says it (runway-status.js's states).
const CLOSURES = Object.freeze({ CLOSED: 'CLOSED', SUSPENDED_WORKS: 'CLOSED, WORK IN PROGRESS', SUSPENDED_INSPECTION: 'CLOSED FOR INSPECTION' });

/** Each digit of `n` (a non-negative integer, or digits as text) as a word. */
const digits = (n) => String(n).split('').map(d => DIGITS[Number(d)]).join(' ');

/** A whole number as said: "MINUS" before a negative. */
const signed = (n) => (n < 0 ? `MINUS ${digits(-n)}` : digits(n));

/** A sky height in feet: "TWO THOUSAND FIVE HUNDRED", "NINER HUNDRED", "ONE TWO THOUSAND". */
function spokenHeight(ft) {
  const thousands = Math.floor(ft / 1000);
  const hundreds = Math.round((ft % 1000) / 100);
  const parts = [];
  if (thousands > 0) parts.push(`${digits(thousands)} THOUSAND`);
  if (hundreds > 0) parts.push(`${digits(hundreds)} HUNDRED`);
  return parts.length ? parts.join(' ') : 'ZERO';
}

/** A reportable visibility in statute miles (field-weather.js): "ONE AND ONE QUARTER", "LESS THAN ONE QUARTER". */
function spokenVisibility({ sm, less }) {
  const whole = Math.floor(sm);
  const part = FRACTIONS[sm - whole];
  const said = whole === 0 ? part : (part ? `${digits(whole)} AND ${part}` : digits(whole));
  return less ? `LESS THAN ${said}` : said;
}

/** `LTAG/28R` -> "TWO EIGHT RIGHT". */
function spokenRunway(end) {
  const [, number, side] = /\/(\d{2})([LCR]?)$/.exec(end) ?? [null, end, ''];
  return side ? `${digits(number)} ${SIDES[side]}` : digits(number);
}

function windLine({ calm, fromMagnetic, speedKt, gustKt }) {
  if (calm) return 'WIND CALM.';
  const gusts = gustKt === null ? '' : ` GUSTS ${digits(gustKt)}`;
  return `WIND ${digits(String(fromMagnetic).padStart(3, '0'))} AT ${digits(speedKt)}${gusts}.`;
}

function skyLine(sky) {
  if (sky.obscured) return 'INDEFINITE CEILING ZERO.';
  if (sky.clear) return 'SKY CLEAR.';
  // The ceiling is the lowest broken or overcast layer (field-weather.js); it is said "CEILING" (2-9-3 a, FMH-1).
  const ceilingAt = sky.layers.findIndex(l => l.cover === 'BKN' || l.cover === 'OVC');
  const layers = sky.layers.map((l, i) => `${i === ceilingAt ? 'CEILING ' : ''}${spokenHeight(l.heightFt)} ${COVERS[l.cover]}`);
  return `${layers.join(', ')}.`;
}

/** `LTAG/10L-28R` (a runway place) -> "ONE ZERO LEFT TWO EIGHT RIGHT". */
function spokenPavement(runway) {
  const [field, ends] = runway.split('/');
  return ends.split('-').map(e => spokenRunway(`${field}/${e}`)).join(' ');
}

/** The remarks 2-9-3 always wants: lightning and cumulonimbus with a thunderstorm. */
const remarkLines = (o) => (o.presentWeather.includes('THUNDERSTORM') ? ['LIGHTNING. CUMULONIMBUS.'] : []);

/** The approaches in use, landing runways without one, departure runways where they differ (2-9-3). */
function runwayLines(ends) {
  const lines = [];
  for (const { end, use, approach } of ends) {
    if (use === 'DEPARTURES') continue;
    if (approach) lines.push(`${APPROACHES[approach]} RUNWAY ${spokenRunway(end)} APPROACH IN USE.`);
    else lines.push(`${use === 'BOTH' ? 'LANDING AND DEPARTING' : 'LANDING'} RUNWAY ${spokenRunway(end)}.`);
  }
  for (const { end, use } of ends) if (use === 'DEPARTURES') lines.push(`DEPARTING RUNWAY ${spokenRunway(end)}.`);
  return lines;
}

/**
 * @param {{ name: string, letter: string, observedAt: number, observation: object,
 *   ends: Array<{ end: string, use: string, approach: string|null }>,
 *   closed?: Array<{ runway: string, status: string }> }} i observation: field-weather.js's observeField; ends:
 *   world-reads.js endsInUse; closed: world-reads.js runwaysNotOpen; observedAt: the observation's mission time (Zulu ms)
 * @returns {string} one line per item
 */
function atisText({ name, letter, observedAt, observation: o, ends, closed = [] }) {
  const at = new Date(observedAt);
  const hhmm = `${String(at.getUTCHours()).padStart(2, '0')}${String(at.getUTCMinutes()).padStart(2, '0')}`;
  const weather = o.presentWeather.map(w => WEATHER[w]);
  return [
    `${name.toUpperCase()} INFORMATION ${PHONETIC[letter]}.`,
    `${digits(hhmm)} ZULU.`,
    windLine(o.wind),
    `VISIBILITY ${[spokenVisibility(o.visibility), ...weather].join(', ')}.`,
    skyLine(o.sky),
    `TEMPERATURE ${signed(o.temperatureC)}.`,
    `ALTIMETER ${digits(o.altimeterInHg.toFixed(2).replace('.', ''))}.`,
    ...remarkLines(o),
    ...runwayLines(ends),
    ...closed.map(c => `RUNWAY ${spokenPavement(c.runway)} ${CLOSURES[c.status]}.`),
    'READ BACK ALL RUNWAY HOLD SHORT INSTRUCTIONS.',
    `ADVISE ON INITIAL CONTACT YOU HAVE INFORMATION ${PHONETIC[letter]}.`,
  ].join('\n');
}

module.exports = { atisText, spokenHeight, spokenVisibility, PHONETIC };
