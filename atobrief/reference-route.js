'use strict';
// reference-route.js: the browser's /refdata/v1 reference tables, answered from the SOT
// (docs/wip/DES-SSOT-P05.md section 5.4). Each SOT answer is mapped back to the shape of the refdata/ file the
// browser was served before (public/js/app.js reads sam-systems.json, public/js/loadout.js short-codes.json).
// No answer, or no SOT, is 503, and so is an answer with no SAM system or no loadout code: an empty table is never
// right (the import has not run). An old answer is served with X-SOT-As-Of. A fresh OK table is kept for FRESH_MS, so
// a public request does not always reach the SOT; an old one is not kept. Every other path is 404.

const express = require('express');
const log = require('./logger');

const UNAVAILABLE = { error: 'reference data unavailable' };
const FRESH_MS = 30_000;

/** The answers for `items` ([domain, item] pairs), or null when any is not OK. */
async function readAll(sot, items) {
  if (!sot) return null;
  try {
    const answers = await Promise.all(items.map(([domain, item]) => sot.get(domain, item)));
    return answers.every((a) => a && a.state === 'OK' && Array.isArray(a.value)) ? answers : null;
  } catch (err) {
    log.warn('[sot] reference read failed:', err.message);
    return null;
  }
}

/** The oldest asOf among the old answers, or null when none is old. */
function oldestAsOf(answers) {
  const old = answers.filter((a) => a.old).map((a) => a.asOf).sort();
  return old.length ? old[0] : null;
}

/** sam-systems.json: the SAM units in priority order, each record without kind and priority. */
function samSystems([units]) {
  const sams = units.value.filter((row) => row.record && row.record.kind === 'SAM');
  sams.sort((a, b) => a.record.priority - b.record.priority || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return {
    schemaVersion: 1,
    systems: sams.map(({ record }) => {
      const { kind, priority, ...system } = record;
      return system;
    }),
  };
}

const byKey = (rows) => Object.fromEntries(rows.map(({ key, record }) => [key, record]));

/** weapons/short-codes.json: codes (the decoder half) and byDcsName (the encoder half). */
function shortCodes([codes, dcsNames]) {
  return { schemaVersion: 1, codes: byKey(codes.value), byDcsName: byKey(dcsNames.value) };
}

// `filled` says the built table is not empty where an empty one is never right.
const TABLES = {
  '/sam-systems.json': { items: [['units', 'all']], build: samSystems, filled: (t) => t.systems.length > 0 },
  '/weapons/short-codes.json': {
    items: [['weapons', 'codes'], ['weapons', 'dcs-names']],
    build: shortCodes,
    filled: (t) => Object.keys(t.codes).length > 0,
  },
};

/** The table built from the SOT's answers, with the oldest old asOf, or null when it is unavailable. */
async function readTable(sot, { items, build, filled }) {
  const answers = await readAll(sot, items);
  if (!answers) return null;
  const table = build(answers);
  return filled(table) ? { table, asOf: oldestAsOf(answers) } : null;
}

/**
 * @param {object} d
 * @param {() => object|null} d.getSot
 * @param {() => number} [d.now] the clock the kept tables age by
 */
function createReferenceRouter({ getSot, now = Date.now }) {
  const router = express.Router({ strict: true, caseSensitive: true });
  for (const [route, spec] of Object.entries(TABLES)) {
    let kept = null; // { table, at }: the last fresh OK table
    router.get(route, async (_req, res) => {
      if (kept && now() - kept.at < FRESH_MS) return res.json(kept.table);
      const read = await readTable(getSot(), spec);
      kept = null;
      if (!read) return res.status(503).json(UNAVAILABLE);
      if (read.asOf) res.set('X-SOT-As-Of', read.asOf);
      if (!read.asOf) kept = { table: read.table, at: now() };
      return res.json(read.table);
    });
  }
  router.use((_req, res) => res.sendStatus(404));
  return router;
}

/** At start: one read of every table, so a missing answer is in the log before the first browser asks. */
async function checkReferenceData({ getSot }) {
  const sot = getSot();
  if (!sot) return;
  for (const [route, spec] of Object.entries(TABLES)) {
    if (await readTable(sot, spec)) log.info(`[sot] reference table ${route.slice(1)} available`);
    else log.warn(`[sot] reference table ${route.slice(1)} unavailable: /refdata/v1${route} answers 503`);
  }
}

module.exports = { createReferenceRouter, checkReferenceData, FRESH_MS };
