'use strict';
/* The website's records are read and changed through records/ only
   (docs/wip/DES-SSOT-P06.md section 4, step 0). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SKIP = new Set(['node_modules', 'public', 'test', 'records', 'data', 'json-file.js']);
const FORBIDDEN = /store\.state|saveJSON|_FILE\b|records\/json-store/;

/* Not moved yet. A task that moves a file takes it out. */
const PENDING = [
  'activity-daily-job.js', 'auth.js', 'booking-notices.js', 'discord-client.js', 'discord-gateway.js', 'fp-shared.js',
  'routes/applications.js', 'routes/bookings-local.js', 'routes/bookings.js', 'routes/events.js', 'routes/flight-plans.js',
  'routes/fpl1801.js', 'routes/gallery.js', 'routes/grading-requests.js', 'routes/members.js', 'routes/roster.js',
  'routes/skill-tree.js', 'routes/squadrons.js', 'scripts/backfill-activity-scores.js', 'server.js', 'store.js',
];

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith('.js') ? [path.relative(ROOT, full)] : [];
  });
}

test('no file outside records/ touches the stored data directly', () => {
  const found = sources(ROOT).filter(f => FORBIDDEN.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  assert.deepEqual(found.sort(), PENDING);
});
