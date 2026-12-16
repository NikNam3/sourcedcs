'use strict';

// A booking's callsign against a flight's (docs/wip/DES-AIRSPACE.md §3.4): typed by hand on two sides, so case and spaces do not
// count: `VIPER 11` booked is VIPER11 filed.

const bare = (callsign) => callsign.replace(/\s+/g, '').toUpperCase();
const sameCallsign = (a, b) => bare(a) === bare(b);

module.exports = { sameCallsign };
