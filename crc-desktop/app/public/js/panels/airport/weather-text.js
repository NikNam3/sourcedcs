'use strict';

// The airport panel's weather words (V26-PLAN-4A step 9, docs/adr/0189): crc-sync's observation of a field (sim/
// field-weather.js: magnetic wind, reportable visibility and sky heights, altimeter truncated) as the controller reads
// it. Pure. The line is METAR-like (wind, visibility, sky, weather; altimeter and temperature beside it); amber in IFR
// (ceiling under 1,000 ft or visibility under 3 SM), orange in LIFR (under 500 ft or 1 SM), grey otherwise: the dark
// cockpit's degraded and cannot-be-used. A wind whose magnetic direction is unknown is `---`, never the true one.

const COVER_WORDS = { FEW: 'few', SCT: 'scattered', BKN: 'broken', OVC: 'overcast' };
const WEATHER = { RAIN: 'RA', THUNDERSTORM: 'TS', SNOW: 'SN', SNOWSTORM: '+SN', FOG: 'FG', MIST: 'BR', DUST: 'DU' };
const FRACTIONS = { 0.25: '1/4', 0.5: '1/2', 0.75: '3/4' };
const IFR = { ceilingFt: 1000, visSm: 3 };
const LIFR = { ceilingFt: 500, visSm: 1 };

const pad3 = (n) => String(n).padStart(3, '0');
const ft = (n) => `${n.toLocaleString('en-US')} ft`;

/** An UPPER_SNAKE reason in words: NO_PRESET_RECORD -> "no preset record". */
export const reasonText = (reason) => (reason ? reason.toLowerCase().replaceAll('_', ' ') : '');

function windText(w) {
  if (w.calm) return 'CALM';
  const from = w.fromMagnetic === null ? '---' : pad3(w.fromMagnetic);
  return `${from}/${w.speedKt}${w.gustKt === null ? '' : `G${w.gustKt}`}`;
}

function visText({ sm, less }) {
  if (less) return '<1/4';
  const whole = Math.floor(sm);
  const part = FRACTIONS[sm - whole];
  if (!part) return String(whole);
  return whole === 0 ? part : `${whole} ${part}`;
}

function skyText(sky) {
  if (sky.state !== 'OK') return 'SKY ?';
  if (sky.obscured) return 'OBSC';
  if (sky.clear) return 'CLR';
  return sky.layers.map(l => `${l.cover}${pad3(Math.round(l.heightFt / 100))}`).join(' ');
}

function toneOf(o) {
  if (o.sky.state !== 'OK') return 'attn';
  const ceiling = o.sky.ceilingFt ?? Infinity;
  const vis = o.visibility.less ? 0 : o.visibility.sm;
  if (ceiling < LIFR.ceilingFt || vis < LIFR.visSm) return 'bad';
  if (ceiling < IFR.ceilingFt || vis < IFR.visSm) return 'attn';
  return '';
}

/** @returns {{ value: string, extra: string, tone: ''|'attn'|'bad' }} the closed WEATHER section's line */
export function weatherLine(o) {
  const value = [windText(o.wind), `VIS ${visText(o.visibility)}`, skyText(o.sky), ...o.presentWeather.map(w => WEATHER[w])].join(' ');
  return { value, extra: `A${Math.round(o.altimeterInHg * 100)} · ${o.temperatureC}°C`, tone: toneOf(o) };
}

function skyDetail(sky) {
  if (sky.state !== 'OK') return `sky unknown: ${reasonText(sky.reason)}`;
  if (sky.obscured) return 'the field is in cloud: indefinite ceiling 0';
  if (sky.clear) return 'sky clear';
  const layers = sky.layers.map(l => `${COVER_WORDS[l.cover]} ${ft(l.heightFt)}`).join(', ');
  return sky.ceilingFt === null ? layers : `${layers}: ceiling ${ft(sky.ceilingFt)}`;
}

/** @returns {string[]} the open WEATHER section: each number and where it is from */
export function weatherDetail(o) {
  const w = o.wind;
  const from = w.fromMagnetic === null ? `${pad3(w.fromTrue)}°T (variation unknown)` : `${pad3(w.fromMagnetic)}°M (${pad3(w.fromTrue)}°T)`;
  const weather = o.presentWeather.map(x => WEATHER[x]);
  return [
    w.calm ? `wind calm (${w.speedKt} kt)` : `wind ${from} at ${w.speedKt} kt${w.gustKt === null ? '' : `, gusts ${w.gustKt}`}`,
    `visibility ${o.visibility.less ? 'less than 1/4' : visText(o.visibility)} SM${weather.length ? ` · ${weather.join(' ')}` : ''}`,
    skyDetail(o.sky),
    `temperature ${o.temperatureC}°C at the field · no dew point in DCS`,
    `altimeter ${o.altimeterInHg.toFixed(2)} inHg · QNH ${o.qnhHpa} hPa · QFE ${o.qfeHpa} hPa`,
  ];
}

/**
 * The wind on a runway end, its heading read from its number (magnetic, as the controller reads it).
 * @param {object} w the observation's wind  @param {string} end `LTAG/05`
 * @returns {{ headKt, crossKt, side: 'L'|'R', text }|{ text: 'CALM' }|null} null when the magnetic wind is unknown
 */
export function endWind(w, end) {
  if (w.calm) return { text: 'CALM' };
  if (w.fromMagnetic === null) return null;
  const heading = Number(/\/(\d{2})/.exec(end)?.[1] ?? NaN) * 10;
  const a = ((w.fromMagnetic - heading) * Math.PI) / 180;
  const head = Math.round(w.speedKt * Math.cos(a));
  const cross = Math.round(w.speedKt * Math.sin(a));
  const side = cross >= 0 ? 'R' : 'L';
  return { headKt: head, crossKt: Math.abs(cross), side, text: `${Math.abs(cross)} X ${side} · ${Math.abs(head)} ${head >= 0 ? 'HEAD' : 'TAIL'}` };
}
