'use strict';

// The weather at one field (V26-PLAN-4A step 3, DES-V26 §7.2): the mission's weather (the SOT's sim.weather, one for
// the whole map, true, SI units, heights above mean sea level, its fog the one of this moment: fog-at.js) as an
// observer at the field reports it. Pure: the field's
// elevation and position come from the mission picture's airport, the magnetic conversion from the theater context.
//   wind         magnetic, from, 001 to 360 (north is 360, never 000); calm under 3 kt; a gust only when the peak is
//                10 kt or more above the mean (FMH-1)
//   visibility   the least of the mission's visibility, the fog when the field is below the fog's top, the dust, and
//                "less than 1/4" when the field is inside a BKN or OVC layer; rounded down to a reportable value
//   present wx   the sky's precipitation; an obscuration only while the visibility is under 7 SM (FMH-1 8.3.4): fog
//                under 5/8 SM (FG), else mist (BR); dust (DU)
//   sky          layers above the field, height AGL to the nearest reportable value (FMH-1, a tie down); in a BKN
//                or OVC layer the sky is obscured, ceiling 0; a layer wholly below the field is not in its sky
//   temperature  at the field's elevation (the standard lapse, 1.98 °C per 1,000 ft); DCS has no dew point
//   altimeter    inches of mercury truncated to hundredths; QNH and QFE in whole hPa
// The magnetic wind is null when the variation is unknown, never the true wind in its place.

const FT_PER_M = 3.28084;
const KT_PER_MPS = 1.94384;
const M_PER_SM = 1609.344;
const HPA_PER_INHG = 33.8639;
const LAPSE_C_PER_FT = 0.00198;
const CALM_KT = 3;
const GUST_MIN_KT = 10;
const FOG_MAX_SM = 5 / 8;
const OBSCURATION_BELOW_SM = 7;
const OBSCURING_COVERS = Object.freeze(['BKN', 'OVC']);
// The reportable visibilities from 1/4 SM up (FMH-1 table 6-1, the values a tower reads); below 1/4 is "less than".
const VISIBILITIES_SM = Object.freeze([0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 4, 5, 6, 7, 8, 9, 10]);
// A sky height's reportable step by band (FMH-1 9.5.4): 100 ft to 5,000, 500 ft to 10,000, 1,000 ft above.
const HEIGHT_BANDS = Object.freeze([{ upToFt: 5000, stepFt: 100 }, { upToFt: 10000, stepFt: 500 }, { upToFt: Infinity, stepFt: 1000 }]);

/** @returns {{ sm: number, less: boolean }} the reportable visibility at or below `m` metres */
function reportableVisibility(m) {
  const sm = m / M_PER_SM;
  const below = VISIBILITIES_SM.filter(v => v <= sm + 1e-9);
  if (below.length === 0) return { sm: VISIBILITIES_SM[0], less: true };
  return { sm: below[below.length - 1], less: false };
}

/** @returns {number} `ft` to the nearest reportable height of its band, a tie to the lower */
function reportableHeightFt(ft) {
  const { stepFt } = HEIGHT_BANDS.find(b => ft <= b.upToFt);
  return Math.ceil(ft / stepFt - 0.5) * stepFt;
}

/** A direction in whole degrees, 1 to 360. */
const direction = (deg) => Math.round(deg) % 360 || 360;

function windAt(wind, magneticOf) {
  const speedKt = Math.round(wind.speedMps * KT_PER_MPS);
  const peakKt = Math.round((wind.speedMps + wind.turbulenceMps) * KT_PER_MPS);
  const fromTrue = direction(wind.fromDegTrue);
  const magnetic = magneticOf(wind.fromDegTrue);
  return {
    calm: speedKt < CALM_KT,
    fromTrue,
    fromMagnetic: magnetic == null ? null : direction(magnetic),
    speedKt,
    gustKt: peakKt - speedKt >= GUST_MIN_KT ? peakKt : null,
  };
}

/** The sky from the field: its layers above, and whether it is inside a BKN or OVC one. */
function skyAt(sky, elevM) {
  if (sky.state !== 'OK') return { ...sky };
  const inCloud = sky.layers.some(l => OBSCURING_COVERS.includes(l.cover) && l.baseM <= elevM && elevM < l.baseM + l.thicknessM);
  if (inCloud) return { state: 'OK', clear: false, obscured: true, layers: [], ceilingFt: 0 };
  const layers = sky.layers.filter(l => l.baseM > elevM)
    .map(l => ({ cover: l.cover, heightFt: reportableHeightFt((l.baseM - elevM) * FT_PER_M) }));
  const ceiling = layers.find(l => OBSCURING_COVERS.includes(l.cover));
  return { state: 'OK', clear: layers.length === 0, obscured: false, layers, ceilingFt: ceiling ? ceiling.heightFt : null };
}

/**
 * @param {object} weather sim.weather's value
 * @param {{ elevM: number, lat: number, lon: number }} field
 * @param {(trueDeg: number) => number|null} magneticOf the field's true-to-magnetic, null when the variation is unknown
 */
function observeField(weather, field, magneticOf) {
  const { elevM } = field;
  const sky = skyAt(weather.sky, elevM);
  const inFog = weather.fog !== null && elevM <= weather.fog.thicknessM;
  const metres = [weather.visibilityM];
  if (inFog) metres.push(weather.fog.visibilityM);
  if (weather.dust !== null) metres.push(weather.dust.visibilityM);
  const visibility = sky.obscured ? { sm: VISIBILITIES_SM[0], less: true } : reportableVisibility(Math.min(...metres));
  const obscures = (m) => m / M_PER_SM < OBSCURATION_BELOW_SM;
  const presentWeather = [];
  if (weather.sky.state === 'OK' && weather.sky.precipitation !== 'NONE') presentWeather.push(weather.sky.precipitation);
  if (inFog && obscures(weather.fog.visibilityM)) presentWeather.push(weather.fog.visibilityM / M_PER_SM < FOG_MAX_SM ? 'FOG' : 'MIST');
  if (weather.dust !== null && obscures(weather.dust.visibilityM)) presentWeather.push('DUST');
  const elevFt = elevM * FT_PER_M;
  const qfeHpa = weather.qnhHpa * Math.pow(1 - (0.0065 * elevM) / 288.15, 5.2559);
  return {
    wind: windAt(weather.wind, magneticOf),
    visibility,
    presentWeather,
    sky,
    temperatureC: Math.round(weather.temperatureSeaLevelC - LAPSE_C_PER_FT * elevFt),
    altimeterInHg: Math.floor((weather.qnhHpa / HPA_PER_INHG) * 100) / 100,
    qnhHpa: Math.floor(weather.qnhHpa),
    qfeHpa: Math.floor(qfeHpa),
  };
}

module.exports = { observeField, reportableVisibility, reportableHeightFt };
