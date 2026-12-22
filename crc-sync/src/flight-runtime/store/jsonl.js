'use strict';

// The flight runtime's per-session jsonl files (flight-history.jsonl, history-log.js; flight-ended.jsonl, ended-log.js):
// reading one, and moving one into the session's archive at a mission reset (archive.js; mid-review R2 M10).
//   textOf(file)       the text, '' when there is no file
//   rowsOf(text)       every line that parses as an object, and the count of lines that do not (a torn last line)
//   tornTail(file)     whether the file's last byte is not a newline (a crash inside an append): the first append after
//                      start puts a newline first, so the next line starts on its own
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

/** Whether `file` is there and its last byte is not a newline (a torn append). */
function tornTail(file) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
  try {
    const { size } = fs.fstatSync(fd);
    if (size === 0) return false;
    const last = Buffer.alloc(1);
    fs.readSync(fd, last, 0, 1, size - 1);
    return last[0] !== 0x0a;
  } finally {
    fs.closeSync(fd);
  }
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

module.exports = { textOf, rowsOf, tornTail, moveFile };
