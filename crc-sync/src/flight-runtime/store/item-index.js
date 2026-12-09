'use strict';

// The kept items by subject (end review R3a M1): per subject id (retention.js subjectsOf) the items touching it, oldest
// first, built once whenever the kept items change, so `store.items(subjectId)` and the plan link's 1 Hz tick read one
// subject's items instead of scanning every kept item per flight. Pure.

const { subjectsOf } = require('./retention.js');

/** @param {object[]} items oldest first @returns {Map<string, object[]>} */
function indexBySubject(items) {
  const out = new Map();
  for (const item of items) {
    for (const id of subjectsOf(item)) {
      if (!out.has(id)) out.set(id, []);
      out.get(id).push(item);
    }
  }
  return out;
}

module.exports = { indexBySubject };
