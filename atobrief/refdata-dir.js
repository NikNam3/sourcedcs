'use strict';
// refdata-dir.js — where atobrief finds the shared reference data (repo refdata/), and the start-up check
// that every file it serves to the browser at /refdata/v1 is there and parses. A missing directory or
// file stops start-up with its path; there is no fallback to an empty table (docs/wip/DES-SSOT.md §4).

const fs = require('fs');
const path = require('path');

// The files the browser fetches from /refdata/v1 (public/js/app.js, public/js/loadout.js).
const SERVED_FILES = ['sam-systems.json', 'weapons/short-codes.json'];

/** `REFDATA_DIR` if set, else `<service root>/../refdata`. */
function refdataDir(env = process.env) {
  if (env.REFDATA_DIR) return env.REFDATA_DIR;
  return path.resolve(__dirname, '..', 'refdata');
}

/** Throws `refdata: cannot read <dir>/<file>: <reason>` for the first served file that is missing or not JSON. */
function assertRefdata(dir) {
  for (const rel of SERVED_FILES) {
    const abs = path.join(dir, rel);
    try {
      JSON.parse(fs.readFileSync(abs, 'utf8'));
    } catch (err) {
      throw new Error(`refdata: cannot read ${abs}: ${err.message}`);
    }
  }
}

module.exports = { refdataDir, assertRefdata, SERVED_FILES };
