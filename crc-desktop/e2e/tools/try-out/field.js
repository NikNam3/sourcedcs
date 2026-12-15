'use strict';

/* Incirlik as the try-out's pilots know it: the runway ends of the facility file, and where they park and hold short. */

const facility = require('../../../../crc-sync/config/efsp-facility-incirlik.json');
const { ahead, norm } = require('./geo');

const HOLD_SHORT_NM = 0.1; // clear of the runway's edge
const RAMP_NM = 0.3;
const FIELD_FT = 230;
const FAF_NM = 8;

const ends = {};
for (const [field, f] of Object.entries(facility.fields)) {
  for (const runway of f.runways) {
    for (const [name, e] of Object.entries(runway.ends)) {
      ends[`${field}/${name}`] = { threshold: e.threshold, course: e.headingTrue, holdShort: ahead(e.threshold, norm(e.headingTrue + 90), HOLD_SHORT_NM),
        final: ahead(e.threshold, norm(e.headingTrue + 180), FAF_NM) };
    }
  }
}
const first = Object.values(ends)[0];
/** Parking place `n`, beside the middle of the runway. */
const ramp = (n) => ahead(ahead(first.threshold, first.course, 0.8 + n * 0.04), norm(first.course + 90), RAMP_NM);

module.exports = { ends, ramp, FIELD_FT, FAF_NM };
