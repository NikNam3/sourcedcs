'use strict';
/* One JSON file under DATA_DIR, for the data module that owns it. It goes when
   the last collection is in the SOT (docs/wip/DES-SSOT-P06.md, step 6).

   A module reads (`get`), checks and saves (`put`) without an `await` in
   between: otherwise two requests overwrite each other. */
const path = require('path');
const jsonFile = require('../json-file');
const log = require('../logger');
const { DATA_DIR } = require('../store');
const { refused } = require('./answers');

function openJson(fileName, fallback, { upgrade = (raw) => raw } = {}) {
  const file = path.join(DATA_DIR, fileName);
  let loaded = false;
  let value;
  let lastId = null;

  /* The live value: for the module only, never handed out. */
  function get() {
    if (!loaded) {
      value = upgrade(jsonFile.loadJSON(file, fallback));
      loaded = true;
    }
    return value;
  }

  /* Saves, then replaces the value. Answers null, or the refusal when the save
     failed: the old value stays then, unless `keep`. */
  function put(next, { keep = false } = {}) {
    get();
    try {
      jsonFile.saveJSON(file, next);
    } catch (err) {
      log.error('[records] saving ' + fileName + ' failed:', err.message);
      if (keep) value = next;
      return refused(500, err.message);
    }
    value = next;
    return null;
  }

  /* Never gives an id twice in one run, so a deleted record's id is not used again. */
  function nextId() {
    if (lastId === null) lastId = get().reduce((max, record) => Math.max(max, record.id || 0), 0);
    lastId += 1;
    return lastId;
  }

  return { get, put, nextId };
}

module.exports = { openJson };
