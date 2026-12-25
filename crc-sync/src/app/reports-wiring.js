'use strict';

// The airports' weather reports for the website (docs/adr/0192): every facility file's field gets its report
// (reports/field-report.js) from the ATIS's own observations (app/atis-wiring.js) and the SOT's weather.forecast, followed
// here; with the area forecast they go to the SOT's weather.fields when they say something new. The website reads them
// there; nobody calls crc-sync. Without mission time nothing is sent: the last reports stay, with their time.

const { followCollection } = require('../sim/collection-follower');
const { atisOf, endsInUse } = require('../flight/world-reads.js');
const { areaForecast } = require('../reports/area.js');
const { fieldReport } = require('../reports/field-report.js');

const REPORTS_TICK_MS = 10_000;
// The mission clock against wall time is measured anew each time; within this it is the same clock.
const SAME_CLOCK_MS = 60_000;

/**
 * @param {object} d
 * @param {object} d.directory the facility directory
 * @param {object} d.atis app/atis-wiring.js: observations, officialOf, frequencies, offReasons, weather
 * @param {{ world(): object }} d.store the flight store
 * @param {{ now(): number, source: string }} d.missionClock
 * @param {{ now(): number }} d.wallClock
 * @param {{ entry(): object|null }} d.theaterContext
 * @param {{ warn }} d.log
 */
function buildReports({ directory, atis, store, missionClock, wallClock, theaterContext, log }) {
  let sot = null;
  let forecast = null;
  let offsetMs = null;
  let said = null;
  let sending = false;
  let problem = null;

  function failed(reason) {
    if (reason !== problem) log.warn('the weather reports were not sent', { reason });
    problem = reason;
  }

  function reportOf(icao, source, now) {
    const airport = atis.airportOf(icao);
    if (!airport) return null;
    const ends = directory.endsOfField(icao);
    const idOf = (end) => end.slice(icao.length + 1);
    const world = store.world();
    const fact = atisOf(world, icao);
    const off = atis.offReasons()[icao] ?? null;
    const calmWindEnd = directory.calmWindEnd(icao);
    return fieldReport({
      icao, airport, source, now, utcOffsetHours: theaterContext.entry()?.utcOffsetHours ?? null,
      ends: ends.map(end => ({ id: idOf(end), headingTrue: directory.endGeometry(end).headingTrue, approaches: directory.approachesOf(end), windUse: directory.windUseOf(end) })),
      calmWindEnd: calmWindEnd && idOf(calmWindEnd),
      inUse: endsInUse(world, ends).filter(e => e.use !== 'DEPARTURES').map(e => idOf(e.end)),
      official: atis.officialOf(icao),
      atis: { ...atis.frequencies.mhzOf(icao), off, letter: off === null ? fact?.letter ?? null : null, text: off === null ? fact?.text ?? null : null },
    });
  }

  function value() {
    const now = missionClock.now();
    const offset = now - wallClock.now();
    if (offsetMs === null || Math.abs(offset - offsetMs) > SAME_CLOCK_MS) offsetMs = Math.round(offset);
    const known = forecast ? forecast.last() : null;
    const source = { forecast: known?.state === 'OK' ? known.value : null, simWeather: atis.weather.weather() };
    const reports = directory.fieldIds().map(icao => [icao, reportOf(icao, source, now)]).filter(([, report]) => report !== null);
    return { offsetMs, atZuluMs: now, fields: Object.fromEntries(reports), area: areaForecast(source, now) };
  }

  /** Sends what changed; a send that failed is tried again at the next tick. */
  async function tick() {
    if (!sot || sending || missionClock.source === 'WALL') return;
    sending = true;
    try {
      const next = value();
      const text = JSON.stringify({ ...next, atZuluMs: 0 });
      if (Object.keys(next.fields).length === 0 || text === said) return;
      const sent = await sot.send('weather', 'fields', { op: 'set', value: next });
      if (sent.ok) { said = text; problem = null; return; }
      failed(`${sent.status} ${sent.error} ${sent.detail ?? ''}`.trim());
    } catch (err) {
      failed(err && err.message);
    } finally {
      sending = false;
    }
  }

  return {
    ticker: { name: 'weather-reports', periodMs: REPORTS_TICK_MS, tick },
    follower: {
      start(client) {
        this.stop();
        sot = client;
        forecast = followCollection({ sot, domain: 'weather', item: 'forecast' });
      },
      stop() {
        if (forecast) forecast.stop();
        forecast = null;
        sot = null;
        said = null;
      },
    },
  };
}

module.exports = { buildReports, REPORTS_TICK_MS };
