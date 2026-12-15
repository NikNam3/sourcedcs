'use strict';
/* The current grades: {[pilot]: {[itemId]: {grade, notes, graded_at, graded_by}}}. */
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

const file = openJson('skill-grades.json', {});

async function all() {
  return ok(file.get());
}

async function forPilot(pilot) {
  return ok(file.get()[pilot] || {});
}

async function set(pilot, itemId, { grade, notes, gradedBy }) {
  const grades = file.get();
  const record = { grade, notes, graded_at: new Date().toISOString(), graded_by: gradedBy };
  return file.put({ ...grades, [pilot]: { ...grades[pilot], [itemId]: record } }) || done(record);
}

async function remove(pilot, itemId) {
  const grades = file.get();
  if (!grades[pilot] || !grades[pilot][itemId]) return refused(404, 'Grade not found');
  const { [itemId]: _removed, ...rest } = grades[pilot];
  return file.put({ ...grades, [pilot]: rest }) || done({ pilot, itemId });
}

async function removePilot(pilot) {
  const { [pilot]: removed, ...rest } = file.get();
  if (!removed) return done({ pilot });
  return file.put(rest) || done({ pilot });
}

module.exports = { all, forPilot, set, remove, removePilot };
