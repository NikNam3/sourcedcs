'use strict';

// The repository's shared reference data (refdata/, docs/wip/DES-SSOT.md): facts about DCS and the world that more
// than one service reads, kept once. crc-sync reads it, never writes it, and a state/ copy never overrides it.
//
// Resolved and read per call, never when this file is required (ADR 0095 §4, tests/no-require-time-config.test.mjs).
// A missing directory or file is an error naming the path, never an empty table.

const fs = require('fs');
const path = require('path');

/**
 * The refdata directory: `CRCSYNC_REFDATA_DIR`, then `REFDATA_DIR`, then the checkout's refdata/ (the image copies it
 * to /refdata, which is the same place relative to /app/src).
 * @param {NodeJS.ProcessEnv} [env]
 */
function refdataDir(env = process.env) {
  return env.CRCSYNC_REFDATA_DIR || env.REFDATA_DIR || path.join(__dirname, '../../refdata');
}

/**
 * One refdata file, parsed.
 * @param {string} rel path under the refdata directory, e.g. 'theaters.json'
 * @param {NodeJS.ProcessEnv} [env]
 */
function readRefdata(rel, env = process.env) {
  const file = path.resolve(refdataDir(env), rel);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`[refdata] cannot read ${file}: ${e.message}`);
  }
}

module.exports = { refdataDir, readRefdata };
