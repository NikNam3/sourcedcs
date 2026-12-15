'use strict';

// One strip as plain data (STATE-MODEL-PLAN-S3 Task 8): every text, tone and button it shows, so strip-view.js only makes
// elements and a strip whose data did not change is not redrawn. A field is drawn when it has something to say or this
// hat may write it; whether it may, and why not, is the server's (`options`, crc-sync src/flight/options.js).

import { facilityOfPosition } from '../efsp/facility-topology.js';
import { factText, instructionText, onGround, previousText, proposedText, routeText } from './fact-text.js';
import { fieldTone, marksOf, requestButton, sentHere } from './strip-marks.js';
import { flightRecord, itemsOf, openRequestsFor, optionsAt, relationsOf, sectionAt, viewMarksAt } from './flight-store.js';

/** The facts whose last value stays readable, struck out, beside the new one (2-3-1: an item is never erased). */
const STRUCK = ['vertical', 'speed'];

const filedAltitude = (record) => (record.filed?.altitude ?? '').replace(/^FL?(?=\d)/, '');

/** The fields before the marks, in the strip's order. */
function fieldList(record, ground) {
  return [
    { fact: 'surface', label: ground ? 'TAXI' : 'RWY' },
    ...(ground ? [{ fact: 'clearance', label: 'CLNC' }] : []),
    { fact: 'vertical', label: 'ALT', filed: ground ? filedAltitude(record) : '' },
    ...(ground ? [] : [{ fact: 'speed', label: 'SPD' }]),
  ];
}

/** Says nothing and cannot be written: null. */
function fieldOf({ fact, label, filed = '' }, record, options, dimmed, items) {
  const text = factText(fact, record);
  const writable = options?.[fact]?.writable === true && !dimmed;
  if (!text && !filed && !writable) return null;
  return { fact, label, text, filed: text ? '' : filed, writable, tone: fieldTone(fact, record), tip: writable ? label : options?.[fact]?.reason ?? label,
    old: text && STRUCK.includes(fact) ? previousText(fact, record, items) : null };
}

/** The handoff's field: there for the Position that can send the flight on, while nothing is on its way. */
function sendField(record, options, dimmed, requests) {
  const open = record.facts.control.values.receiving !== null || requests.some(r => r.fact === 'control');
  return options?.frequency?.writable === true && !dimmed && !open
    ? { fact: 'frequency', label: 'FC', text: '', filed: '', writable: true, tone: '', tip: 'contact, with the handoff', old: null } : null;
}

function routeOf(record, options, dimmed) {
  const writable = !dimmed && (options?.lateral?.writable === true || options?.clearance?.writable === true);
  const [now, text] = [instructionText(record), routeText(record)];
  return now || text || writable ? { now, text, writable } : null;
}

/**
 * @param {{ id: string, hat: string, key: string }} row strip-rows.js
 * @returns {object} what strip-view.js draws
 */
export function stripModel({ id, hat, key }) {
  const record = flightRecord(id);
  const options = optionsAt(id, hat);
  const { dimmed } = sectionAt(id, hat);
  const requests = openRequestsFor(id);
  const marks = viewMarksAt(facilityOfPosition(hat), id) ?? {};
  const { type, wake } = record.aircraft;
  const mine = requests.filter(r => r.to === hat);
  const holder = record.facts.control.values.holder;
  return {
    key, id, hat, dimmed, mine: holder === hat, holder, colour: marks.colour ?? null, remarks: marks.remarks ?? '',
    callsign: record.callsign, typeLine: [[type, wake].filter(Boolean).join('/'), record.beacon].filter(Boolean).join(' '),
    rules: factText('rules', record), proposed: proposedText(record),
    fields: [...fieldList(record, onGround(record)).map(f => fieldOf(f, record, options, dimmed, itemsOf(id))), sendField(record, options, dimmed, requests)].filter(Boolean),
    marks: marksOf(record, hat, { requests, relations: relationsOf(id), nameOf: (other) => flightRecord(other)?.callsign ?? null }),
    route: routeOf(record, options, dimmed),
    requests: mine.map(r => ({ id: r.id, ...requestButton(r) })),
    checkIn: mine.length === 0 && sentHere(record, hat) && options?.frequency?.writable === true,
  };
}
