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

// Parts of refdata/ that are not reference data (the check's dependencies and code, the build tools).
const NON_DATA_DIRS = new Set(['node_modules', 'check', 'tools']);

/**
 * Middleware for the /refdata/v1 mount, before express.static: 404 for node_modules/, check/, tools/
 * and package*.json, so only the data files and their schemas are served. The path is decoded once; a `..`
 * segment or a malformed encoding is also a 404.
 */
function refdataGuard(req, res, next) {
  let segments;
  try {
    segments = decodeURIComponent(req.path).split('/').filter((s) => s !== '' && s !== '.');
  } catch {
    return res.sendStatus(404);
  }
  // express.static normalizes `..` after this guard runs, so a `..` (also from %2e%2e or an embedded %2f)
  // could climb into a hidden directory: refuse any.
  if (segments.includes('..')) return res.sendStatus(404);
  const name = segments[segments.length - 1] || '';
  if (NON_DATA_DIRS.has(segments[0]) || name.startsWith('package')) return res.sendStatus(404);
  return next();
}

module.exports = { refdataDir, assertRefdata, refdataGuard, SERVED_FILES };
