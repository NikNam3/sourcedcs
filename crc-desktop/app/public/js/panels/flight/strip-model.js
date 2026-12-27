'use strict';

// One strip as plain data (STATE-MODEL-PLAN-S3 Task 8): every text, tone and button it shows, so strip-view.js only makes
// elements and a strip whose data did not change is not redrawn. A field is drawn when it has something to say or this
// hat may write it; whether it may, and why not, is the server's (`options`, crc-sync src/flight/options.js).

import { facilityOfPosition } from '../efsp/facility-topology.js';
import { altFieldText, factText, hasClearance, instructionText, onGround, previousText, proposedText, routeText } from './fact-text.js';
import { fieldTone, marksOf, requestButton, sectorTip, sentHere } from './strip-marks.js';
import { asksToMe } from '../sign-on/asks-state.js';
import { tracks } from '../../picture.js';
import { altitudeShort, receivedCodeText } from '../../track-label.js';
import { flightRecord, itemsOf, openRequestsFor, optionsAt, relationsOf, sectionAt, viewMarksAt } from './flight-store.js';

/** The facts whose last value stays readable, struck out, beside the new one (2-3-1: an item is never erased). */
const STRUCK = ['vertical', 'speed'];

/** The bound track's Mode C hundreds as this scope's data block has it, '' without one (field B). */
function reportedModeC(record) {
  const t = tracks.get(String(record.bindings?.track ?? ''));
  return t?.altitude?.source === 'MODE_C' ? altitudeShort(t) : '';
}

/**
 * The code the bound track squawks while it is not the flight's assigned one (5-4-6 e; S4 Task 9), '' otherwise: the
 * strip shows it beside the assigned code until the pilot sets it.
 */
export function stripReceivedCode(record, track = tracks.get(String(record.bindings?.track ?? ''))) {
  return record.beacon && track ? receivedCodeText(track, record.beacon) : '';
}

const filedAltitude = (record) => (record.filed?.altitude ?? '').replace(/^FL?(?=\d)/, '');

/** The fields before the marks, in the strip's order. */
function fieldList(record, ground) {
  return [
    { fact: 'surface', label: ground ? 'TAXI' : 'RWY' },
    ...(ground && hasClearance(record) ? [{ fact: 'clearance', label: 'CLNC' }] : []),
    { fact: 'vertical', label: 'ALT', filed: ground ? filedAltitude(record) : '', fieldB: !ground },
    ...(ground ? [] : [{ fact: 'speed', label: 'SPD' }]),
  ];
}

/** Says nothing and cannot be written: null. */
function fieldOf({ fact, label, filed = '', fieldB = false }, record, options, dimmed, items) {
  const assigned = factText(fact, record);
  const text = fieldB && assigned ? altFieldText(assigned, record.altMark ?? null, reportedModeC(record)) : assigned;
  const writable = options?.[fact]?.writable === true && !dimmed;
  if (!text && !filed && !writable) return null;
  return { fact, label, text, filed: text ? '' : filed, writable, tone: fieldTone(fact, record), tip: writable ? label : options?.[fact]?.reason ?? label,
    old: text && STRUCK.includes(fact) ? previousText(fact, record, items) : null };
}

function routeOf(record, options, dimmed) {
  const writable = !dimmed && (options?.lateral?.writable === true || options?.clearance?.writable === true);
  const [now, text] = [instructionText(record), routeText(record)];
  return now || text || writable ? { now, text, writable } : null;
}

/** Is somebody asking this controller for that Position? */
const isAskedFor = (hat) => asksToMe().some(a => [...a.positions, ...(a.along ?? [])].includes(hat));

/** Which of the bay's sectors: a tooltip, and on the strip only while that sector may be given away. */
function sectorOf(record, hat, hats) {
  return hats.length < 2 ? { sector: '', sectorTip: '' } : { sector: isAskedFor(hat) ? hat : '', sectorTip: sectorTip(record, hat) };
}

/** A request's button; with several sectors its tooltip says to which. */
function buttonOf(r, hats) {
  const { label, tip } = requestButton(r);
  return { id: r.id, label, tip: hats.length > 1 ? `${tip}, to ${r.to}` : tip };
}

/**
 * @param {{ id: string, hat: string, hats: string[], key: string }} row strip-rows.js
 * @returns {object} what strip-view.js draws
 */
export function stripModel({ id, hat, hats, key }) {
  const record = flightRecord(id);
  const options = optionsAt(id, hat);
  const { dimmed } = sectionAt(id, hat);
  const requests = openRequestsFor(id);
  const marks = viewMarksAt(facilityOfPosition(hat), id) ?? {};
  const { type, wake } = record.aircraft;
  const mine = requests.filter(r => hats.includes(r.to));
  const holder = record.facts.control.values.holder;
  const called = sentHere(record, hats);
  return {
    key, id, hat, ...sectorOf(record, hat, hats), dimmed, mine: hats.includes(holder), holder, colour: marks.colour ?? null, remarks: marks.remarks ?? '',
    callsign: record.callsign, typeLine: [[type, wake].filter(Boolean).join('/'), record.beacon].filter(Boolean).join(' '),
    received: stripReceivedCode(record),
    rules: factText('rules', record), proposed: proposedText(record),
    fields: fieldList(record, onGround(record)).map(f => fieldOf(f, record, options, dimmed, itemsOf(id))).filter(Boolean),
    marks: marksOf(record, hats, { requests, relations: relationsOf(id), nameOf: (other) => flightRecord(other)?.callsign ?? null }),
    route: routeOf(record, options, dimmed),
    requests: mine.map(r => buttonOf(r, hats)),
    checkIn: mine.length === 0 && called !== null && optionsAt(id, called)?.frequency?.writable === true ? called : null,
  };
}
