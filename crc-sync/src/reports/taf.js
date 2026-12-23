'use strict';

// A field's TAF out of the forecast (NWSI 10-813): issued with it at 00, 06, 12 and 18Z, valid 24 hours, or to where the
// forecast ends. Everything but fog changes at one moment, a new segment of the forecast: an FM group. Fog and mist
// change by degrees: a BECMG group from one steady category to the next. A chance is PROB30 or TEMPO. Pure.

const { dayTime, windCode, forecastVisibilityCode, weatherCodes, skyCode } = require('./codes.js');
const { forecastAt, chanceAt } = require('./forecast-at.js');
const { categoryOf } = require('./category.js');

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const SAMPLE_MS = 10 * MINUTE_MS;
const STEADY_MS = HOUR_MS; // a category that lasts this long is worth a group

const floorHour = (ms) => Math.floor(ms / HOUR_MS) * HOUR_MS;
const ceilHour = (ms) => Math.ceil(ms / HOUR_MS) * HOUR_MS;
/** ddhh; the end of a period at midnight is 24 of the day before. */
const fromCode = (ms) => dayTime(ms).slice(0, 4);
const untilCode = (ms) => (ms % DAY_MS === 0 ? `${dayTime(ms - 1).slice(0, 2)}24` : fromCode(ms));
const period = (from, until) => `${fromCode(from)}/${untilCode(until)}`;

const seen = (o) => [forecastVisibilityCode(o.visibility), ...weatherCodes(o.presentWeather)].join(' ');
const whole = (o) => `${windCode(o.wind)} ${seen(o)} ${skyCode(o.sky)}`;

/** The stretches of `from` to `until` in which the visibility keeps its category for an hour or more. */
function steadyRuns(source, field, from, until) {
  const runs = [];
  for (let at = from; at < until; at += SAMPLE_MS) {
    const o = forecastAt(source, field, at);
    if (!o) break;
    const kind = categoryOf(o.visibility, null);
    const last = runs.at(-1);
    if (last?.kind === kind) last.until = at + SAMPLE_MS;
    else runs.push({ kind, from: at, until: at + SAMPLE_MS });
  }
  const steady = runs.filter((run, i) => i === 0 || run.until - run.from >= STEADY_MS);
  return steady.filter((run, i) => i === 0 || run.kind !== steady[i - 1].kind);
}

/** The groups after the first line, in time order: `{ from, text, short }`, `short` for "next change"; none for a chance. */
function groupsOf(source, field, from, until) {
  const { forecast } = source;
  const starts = [from, ...forecast.segments.map(s => s.fromZuluMs).filter(at => at > from && at < until)];
  const groups = [];
  starts.forEach((start, i) => {
    const end = starts[i + 1] ?? until;
    if (i > 0) {
      const o = forecastAt(source, field, start);
      if (o) groups.push({ from: start, text: `FM${dayTime(start)} ${whole(o)}`, short: `${seen(o)} ${skyCode(o.sky)}` });
    }
    const runs = steadyRuns(source, field, start, end);
    runs.slice(1).forEach((run, k) => {
      const o = forecastAt(source, field, (run.from + run.until) / 2);
      const [a, b] = [Math.max(floorHour(runs[k].until), start), Math.min(ceilHour(run.from + MINUTE_MS), end)];
      const nothing = o.presentWeather.length === 0 ? ' NSW' : '';
      groups.push({ from: runs[k].until, text: `BECMG ${period(a, Math.max(b, a + HOUR_MS))} ${seen(o)}${nothing}`, short: seen(o) });
    });
  });
  for (const chance of forecast.chances) {
    const [a, b] = [Math.max(floorHour(chance.fromZuluMs), from), Math.min(ceilHour(chance.untilZuluMs), until)];
    const o = b > a ? chanceAt(source, field, chance) : null;
    if (o) groups.push({ from: a, text: `${chance.kind} ${period(a, b)} ${seen(o)}`, short: null });
  }
  return groups.sort((x, y) => x.from - y.from);
}

/**
 * @param {string} icao
 * @param {{ forecast: object|null, simWeather: object|null }} source
 * @param {{ elevM: number, lat: number, lon: number }} field
 * @param {number} now mission Zulu ms
 * @returns {{ text: string, nextChange: { atZuluMs: number, text: string }|null }|null} null without a forecast for now
 */
function tafOf(icao, source, field, now) {
  const { forecast } = source;
  if (!forecast) return null;
  const { issuedAtZuluMs: issued, amendedAtZuluMs: amended } = forecast;
  const from = amended === null ? issued : floorHour(amended);
  const until = Math.min(issued + DAY_MS, floorHour(forecast.untilZuluMs));
  const first = until > from && now < forecast.untilZuluMs ? forecastAt(source, field, from) : null;
  if (!first) return null;
  const groups = groupsOf(source, field, from, until);
  const head = `TAF ${amended === null ? '' : 'AMD '}${icao} ${dayTime(amended ?? issued)}Z ${period(from, until)} ${whole(first)}`;
  const next = groups.find(g => g.short !== null && g.from > now);
  return { text: [head, ...groups.map(g => `  ${g.text}`)].join('\n'), nextChange: next ? { atZuluMs: next.from, text: next.short } : null };
}

module.exports = { tafOf };
