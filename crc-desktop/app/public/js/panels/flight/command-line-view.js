'use strict';

// The command line's field, its chips and its keys (STATE-MODEL-PLAN-S3 Task 9). What a line means and does is
// line-runner.js's. The chips are the strips a typed callsign may mean and the words valid now on the selected strip
// behind what is typed, the words of the airspaces, or the whole entries the server asked to choose from. A change of the flights never touches the
// text, the caret or the highlighted chip. It takes the focus only when focusCommandLine() is called (a click on a strip
// or its target).

import { focusAcross } from '../../windows.js';
import { ORDER, onEfspChanged } from '../efsp/efsp-change-bus.js';
import { matchLine, matchWords, normal, stripsNamed } from './command-line-model.js';
import { element } from './element.js';
import { flightHats, flightRecord } from './flight-store.js';
import { shownBays } from './strip-bays.js';
import { advance, finishedHere, runLine, stripsOf } from './line-runner.js';
import { clearSelection, selectStrip, selectedStrip } from './selection.js';
import { undo, versionsNow } from './strip-actions.js';
import { sayOnStripLine } from './strip-line.js';
import { areaLines, askBehind, currentParts } from './suggestions.js';
import { wordNote } from './word-notes.js';

const CHIPS_SHOWN = 40;

let _input = null;

/** The keyboard goes to the line, the caret where it was. */
export function focusCommandLine() { focusAcross(_input); }

/**
 * @param {HTMLElement} box
 * @param {() => object[]} shownRows the strips as the panel shows them
 */
export function createCommandLine(box, shownRows) {
  const target = element('span', 'strips-target');
  const input = element('input', 'strips-input');
  const chipBox = element('div', 'strips-chips');
  input.type = 'text';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Strip entry');
  box.replaceChildren(chipBox, target, input);
  _input = input;

  let on = null;         // the highlighted chip's key
  let choice = null;     // { entries } or { strips, then } to choose from
  let refused = false;   // the text in the line was not taken
  let sending = false;
  let seen = null;       // the selected strip's versions when the line was last typed in

  const isEmpty = () => input.value.trim() === '';
  const stripChip = (s, then) => ({ key: `strip ${s.id}@${s.hat}`, label: shownBays().length > 1 ? `${s.callsign} ${s.hat}` : s.callsign, tip: 'select', strip: s, then });
  const entryChip = (text) => ({ key: `entry ${text}`, label: text, tip: wordNote(text), text });
  const wordChip = (w) => ({ key: `word ${w.before}${w.text}`, label: w.open ? `${w.text.trim()} …` : w.text, tip: wordNote(w.text, w), text: `${w.before}${w.text}`, open: w.open });

  function chips() {
    if (choice?.entries?.length) return choice.entries.map(entryChip);
    if (choice?.strips) return choice.strips.map(s => stripChip(s, choice.then));
    const text = normal(input.value);
    const named = stripsNamed(text.trim(), stripsOf(shownRows())).map(s => stripChip(s));
    const ofAreas = matchWords(text, areaLines()).map(w => ({ ...w, before: '' }));
    return [...named, ...[...matchLine(text, currentParts()), ...ofAreas].map(wordChip)].slice(0, CHIPS_SHOWN);
  }

  function draw() {
    const at = selectedStrip();
    const record = at && flightRecord(at.id);
    target.textContent = record ? [record.callsign, flightHats().length > 1 && at.hat].filter(Boolean).join(' ') : '';
    const list = chips();
    if (!list.some(c => c.key === on)) on = null;
    chipBox.replaceChildren(...list.map(c => {
      const node = element('button', c.key === on ? 'strips-chip is-on' : 'strips-chip', c.label, c.tip);
      node.addEventListener('mousedown', (e) => e.preventDefault()); // the line keeps the focus
      node.addEventListener('click', () => take(c));
      return node;
    }));
    chipBox.hidden = list.length === 0;
  }

  /** The line as typed anew: what it is based on is what is on the strip now. */
  function setLine(text) {
    const at = selectedStrip();
    input.value = text;
    [on, choice, refused, seen] = [null, null, false, at && versionsNow(at.id)];
    askBehind(finishedHere(text, shownRows()));
    draw();
  }

  async function run(text) {
    if (sending) return;
    sending = true;
    const typed = input.value;
    const out = await runLine(text, shownRows(), seen);
    sending = false;
    if (input.value !== typed) return; // typed on meanwhile: that line is a new one
    if (out.done) { setLine(''); return; }
    refused = out.refused === true;
    if (out.stale) seen = versionsNow(selectedStrip()?.id); // the controller was told: Enter again is based on the new value
    choice = out.entries?.length || out.strips ? out : null;
    draw();
  }

  function take(chip) {
    if (chip.strip) {
      setLine(chip.then ?? '');
      selectStrip(chip.strip.id, chip.strip.hat);
      if (chip.then) { setLine(chip.then); run(chip.then); }
    } else if (chip.open) setLine(chip.text);
    else run(chip.text);
  }

  function commit() {
    const chip = chips().find(c => c.key === on);
    if (chip) take(chip); else run(input.value);
  }

  function moveChip(step) {
    const list = chips();
    if (list.length === 0) return;
    const at = list.findIndex(c => c.key === on);
    on = list[at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length].key;
    draw();
  }

  function moveSelection(step) {
    const strips = shownRows().flatMap(r => r.strips);
    if (strips.length === 0) return;
    const now = selectedStrip();
    const at = strips.findIndex(s => s.id === now?.id && s.hat === now.hat);
    const next = strips[at < 0 ? (step > 0 ? 0 : strips.length - 1) : (at + step + strips.length) % strips.length];
    selectStrip(next.id, next.hat);
  }

  function escape() {
    if (isEmpty()) { clearSelection(); return; }
    sayOnStripLine('');
    setLine('');
  }

  const KEYS = {
    Enter: () => commit(),
    Escape: escape,
    ArrowDown: () => (isEmpty() ? moveSelection(1) : moveChip(1)),
    ArrowUp: () => (isEmpty() ? moveSelection(-1) : moveChip(-1)),
  };

  /** What the key does here, or undefined: the field's own. */
  function actionOf(e) {
    if (e.key === 'Tab') return isEmpty() ? undefined : () => moveChip(e.shiftKey ? -1 : 1);
    if (e.key === ' ') return isEmpty() ? () => { input.value = ''; advance(shownRows()); } : undefined;
    if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { const at = selectedStrip(); return isEmpty() && at ? () => undo(at.hat, at.id) : undefined; }
    return KEYS[e.key];
  }

  input.addEventListener('keydown', (e) => {
    const action = actionOf(e);
    if (!action) return;
    e.preventDefault();
    action();
  });
  input.addEventListener('input', () => { sayOnStripLine(''); setLine(input.value); });

  onEfspChanged('selection', () => {
    if (refused) sayOnStripLine('');
    setLine(refused ? '' : input.value);
  }, { order: ORDER.PANEL });
  onEfspChanged(['flights', 'stripWords', 'airspace'], draw, { order: ORDER.PANEL });
  draw();
}
