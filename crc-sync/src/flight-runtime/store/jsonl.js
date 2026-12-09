'use strict';

// The flight runtime's per-session jsonl files (flight-history.jsonl, history-log.js; flight-ended.jsonl, ended-log.js):
// reading one, and moving one into the session's archive at a mission reset (archive.js; mid-review R2 M10).
//   textOf(file)       the text, '' when there is no file
//   rowsOf(text)       every line that parses as an object, and the count of lines that do not (a torn last line)
//   moveFile(file, dest)  rename, or copy and remove across devices; the caller then starts an empty file

const fs = require('fs');
const { ensureDirFor } = require('../../state-paths.js');

function textOf(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return '';
    throw e;
  }
}

function rowsOf(text) {
  const rows = [];
  let unreadable = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { unreadable += 1; continue; }
    if (row === null || typeof row !== 'object' || Array.isArray(row)) { unreadable += 1; continue; }
    rows.push(row);
  }
  return { rows, unreadable };
}

/** @throws the move's error (the file is then still where it was) */
function moveFile(file, dest) {
  ensureDirFor(dest);
  try { fs.renameSync(file, dest); } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    fs.copyFileSync(file, dest, fs.constants.COPYFILE_EXCL);
    fs.rmSync(file);
  }
}

module.exports = { textOf, rowsOf, moveFile };
