'use strict';

// The drawn charts (docs/adr/0202): the SOT's charts.all, followed and kept in memory, and handed to the clients over HTTP
// (app/http-routes.js) one theater at a time. Nothing in crc-sync reads what a chart draws.
//   start(sot) / stop()   follow, stop following (app/sot-collections.js's followers)
//   of(theater)           `{ json, etag }` of `{ theater, charts: [{ name, kind, geojson }] }`, by name; null with no answer yet

const crypto = require('crypto');
const { followCollection } = require('../sim/collection-follower');

function createCharts() {
  let follower = null;
  let rows = null; // the last answer's records; null before the first
  let made = new Map(); // theater -> what of() answers

  function read(known) {
    if (known.state !== 'OK') return; // an outage keeps what is drawn
    rows = known.value;
    made = new Map();
  }

  function make(theater) {
    const prefix = `${theater}/`;
    const charts = rows.filter(r => r.key.startsWith(prefix)).map(({ key, record: { kind, geojson } }) => ({ name: key.slice(prefix.length), kind, geojson }));
    const json = Buffer.from(JSON.stringify({ theater, charts }));
    return { json, etag: `"${crypto.createHash('sha256').update(json).digest('hex').slice(0, 32)}"` };
  }

  return {
    start(sot) { follower = followCollection({ sot, domain: 'charts', item: 'all', onAnswer: read }); },
    stop() { follower?.stop(); follower = null; },
    of(theater) {
      if (!rows || !theater) return null;
      if (!made.has(theater)) made.set(theater, make(theater));
      return made.get(theater);
    },
  };
}

module.exports = { createCharts };
