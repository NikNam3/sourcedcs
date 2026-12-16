'use strict';

// The words valid now on the selected strip, and those of the airspaces, which need no strip (STATE-MODEL-PLAN-S3 Task 9; H290): asked of the server when a strip is
// selected, when a word of the typed line is finished (askBehind) and REASK_MS after the strip's last change. An answer
// that comes after another strip was selected, or after a later question, is dropped. While a new answer is under way the
// old words stay.

import { markEfspChanged, onEfspChanged, ORDER } from '../efsp/efsp-change-bus.js';
import { airspaceAreas, areaWords } from '../airspace/airspace-store.js';
import { flightRecord, openRequestsFor, optionsAt, relationsOf } from './flight-store.js';
import { askWords } from './flight-ws.js';
import { selectedStrip } from './selection.js';

const REASK_MS = 150;

const START = '';

let _start = [];      // the words at the start of a line
let _typed = START;   // the finished words of the line
let _parts = [];      // the words behind them, as askWords() answers
let _key = null;      // the strip they are for
const _question = { start: 0, behind: 0 };
let _seen = [];       // the selected strip's parts as last asked about
let _timer = null;

const keyOf = (s) => s && `${s.id}@${s.hat}`;
const partsOf = ({ id, hat }) => [flightRecord(id), optionsAt(id, hat), ...openRequestsFor(id), ...relationsOf(id)];
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The words at the start of a line. @returns {{ text: string, open: boolean, fact: string }[]} */
export const currentWords = () => _start;

/** The words behind what is typed. @returns {{ before: string, words: object[] }[]} */
export const currentParts = () => (_typed === START ? [{ before: '', words: _start }] : _parts);

/** What this session may say about the areas now: `MOAE HOT`, found by the area's name too. */
export const areaLines = () => airspaceAreas().flatMap(({ id, name }) => areaWords(id).map(word => ({ text: `${id} ${word}`, open: false, fact: 'area', note: name })));

/** The answer's parts, or null when it is no answer or no longer the one asked for. */
async function ask(which, text) {
  const question = ++_question[which];
  const strip = selectedStrip();
  if (!strip) return null;
  const answer = await askWords(strip.hat, strip.id, text);
  return question === _question[which] && answer.ok ? answer.parts : null;
}

async function refreshBehind() {
  const parts = _typed === START ? null : await ask('behind', _typed);
  if (!parts) return;
  _parts = parts;
  markEfspChanged('stripWords');
}

/** The words behind `text`, the finished words of the line, asked for when they are others than before. */
export async function askBehind(text) {
  if (text === _typed) return;
  if (_typed === START) _parts = currentParts();
  _question.behind++;
  _typed = text;
  await refreshBehind();
}

/** Asks now. @returns {Promise<object[]>} the words at the start of a line, as they are when the answer is in */
export async function refreshWords() {
  const strip = selectedStrip();
  clearTimeout(_timer);
  _seen = strip ? partsOf(strip) : [];
  if (_key !== keyOf(strip)) {
    [_key, _start, _typed, _parts] = [keyOf(strip), [], START, []];
    _question.behind++;
    markEfspChanged('stripWords');
  }
  refreshBehind();
  const parts = await ask('start', START);
  if (parts) { _start = parts[0].words; markEfspChanged('stripWords'); }
  return _start;
}

onEfspChanged('selection', refreshWords, { order: ORDER.RESOLVE });
onEfspChanged('flights', () => {
  const strip = selectedStrip();
  if (keyOf(strip) !== _key) { refreshWords(); return; }
  if (!strip || same(partsOf(strip), _seen)) return;
  _seen = partsOf(strip);
  clearTimeout(_timer);
  _timer = setTimeout(refreshWords, REASK_MS);
}, { order: ORDER.RESOLVE });
