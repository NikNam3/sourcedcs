/* MARSHAL and STATUS BOARD say what comes next with one press, and nobody at a ship needs a typed command
   (docs/superpowers/specs/2026-12-27-recovery-clicks-design.md). */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { keysIn, load, look, placeOf, text, MIN, SHIP } from './helpers/ship-kit.mjs';
import { setFacilityTopology } from '../app/public/js/panels/efsp/facility-topology.js';
import { linesOf } from '../app/public/js/panels/ship/marshal/marshal-model.js';
import { marshalSlots } from '../app/public/js/panels/ship/marshal/marshal-view.js';
import { boardSlots } from '../app/public/js/panels/ship/board/board-view.js';
import { menuOf, MARSHAL_MENU, TOWER_MENU, DEPARTURE_MENU } from '../app/public/js/panels/ship/aircraft-menu.js';
import { calledFor, isUnderWay } from '../app/public/js/panels/ship/hand-over.js';

const HATS = ['CV_STRIKE', 'CV_MARSHAL', 'CV_PRIFLY'];
const may = () => ({ hat: 'H', reason: '' }), mayNot = () => ({ hat: null, reason: '' });
const jetOf = (f, side) => f.snapshot.shipAircraft.find(a => a.side === side);
const flightOf = (f, side) => f.snapshot.records.find(r => r.id === jetOf(f, side).flightId);
const dotted = (who = may) => keysIn(marshalSlots(look(), who).lines).filter(k => k.v === look().aircraft.find(a => a.side === '406').id && ['give', 'next', 'checkin', 'take'].includes(k.a)).map(k => `${k.a} ${k.text}`);
const at = () => setFacilityTopology([{ facilityId: 'CARRIER', displayOrder: 1, positions: [], ships: [{ ship: SHIP, at: null, positions: HATS }] }]);

/** 406 as `values` say, in Case III. */
function jet(state, values = {}, { alt = null, next = null, proposed = {} } = {}) {
  load((f) => {
    placeOf(f).facts.flyingCase.state = 'CASE_3';
    const a = jetOf(f, '406');
    Object.assign(a.facts.recovery, { state, values: { ...a.facts.recovery.values, ...values } });
    flightOf(f, '406').facts.vertical.values.alt = alt;
    flightOf(f, '406').facts.surface.state = 'AIRBORNE';
    const of = (v) => (v === undefined ? {} : { [a.id]: v });
    f.picture.proposed = { level: {}, angels: of(proposed.angels), approachAt: of(proposed.min && f.now + proposed.min * MIN), approach: of(proposed.approach),
      next: next ? { [a.id]: { isAsked: false, ...next, on: next.on === 'jet' ? a.id : a.flightId } } : {} };
  });
}

test('one press after the other: its call, its place, established, commencing, its approach', () => {
  jet('NONE');
  assert.deepEqual(dotted(), ['checkin FUEL']);
  jet('CHECKED_IN', {}, { proposed: { angels: 60, min: 20, approach: 'A' } });
  assert.deepEqual(dotted().map(t => t.split(' ')[0]), ['give', 'give', 'give']);
  assert.deepEqual(dotted(mayNot), [], 'who may not give a place is not asked to');
  const given = { approachAt: 1, approach: 'A' };
  jet('CHECKED_IN', given, { alt: 60, next: { on: 'jet', word: 'ESTB' } });
  assert.deepEqual(dotted(), ['next EST']);
  jet('ESTABLISHED', { ...given, establishedAt: 1 }, { alt: 60, next: { on: 'jet', word: 'COMM' } });
  assert.deepEqual(dotted(), ['next COM']);
  jet('COMMENCED', { ...given, commencedAt: 1 }, { next: { on: 'flight', word: 'CV_APP_A' } });
  assert.deepEqual(dotted(), ['next TO A']);
  jet('COMMENCED', { ...given, commencedAt: 1 }, { next: { on: 'flight', word: 'CV_APP_A', isAsked: true } });
  assert.deepEqual(dotted(), [], 'offered: not to be pressed again');
});

test('Strike alone gives a jet to Marshal; one who works both gives it its angels', () => {
  const both = { next: { on: 'flight', word: 'CV_MARSHAL' }, proposed: { angels: 60 } };
  jet('CHECKED_IN', {}, both);
  assert.deepEqual(dotted(mayNot), ['next CV MARSHAL']);
  assert.deepEqual(dotted(), ['give 6']);
});

/** A flight of FACSFAC's the ship has no record of, offered to Strike, or taken and not called in. */
function visitor(isTaken) {
  load((f) => {
    const flight = structuredClone(flightOf(f, '406'));
    Object.assign(flight, { id: 'f900', callsign: 'CHEVY11' });
    Object.assign(flight.facts.control, { state: isTaken ? 'TRANSFER_AGREED' : 'HELD', values: { ...flight.facts.control.values, holder: 'FACSFAC', receiving: isTaken ? { position: 'CV_STRIKE' } : null } });
    Object.assign(flight.facts.frequency, { state: isTaken ? 'SENT' : 'NONE', values: { ...flight.facts.frequency.values, position: isTaken ? 'CV_STRIKE' : null } });
    f.snapshot.records.push(flight);
    f.snapshot.requests = isTaken ? [] : [{ id: 'r900', subjectId: 'f900', fact: 'control', state: 'OPEN', to: 'CV_STRIKE', args: {} }];
  });
  at();
}

test('a jet another controller gives: one press takes it, one says that it calls; no strip', () => {
  visitor(false);
  const line = () => linesOf(look()).find(l => l.a.flight?.callsign === 'CHEVY11');
  assert.deepEqual([line().isOffered, line().isToCheckIn, line().isGone, line().remark], [true, false, false, 'FROM FACSFAC']);
  assert.match(marshalSlots(look(), may).lines.text, /class="m-sug" data-a="take" data-v="f900"/);
  assert.match(text(boardSlots(look(), may).lines), /CHEVY11 .*TAKE IT/);
  assert.equal(isUnderWay(line().a), false);
  visitor(true);
  assert.deepEqual([line().isOffered, line().isToCheckIn, calledFor(line().a.flight)], [false, true, 'CV_STRIKE']);
  assert.ok(keysIn(marshalSlots(look(), may).lines).some(k => k.a === 'checkin' && k.v === 'f900'));
  assert.doesNotMatch(boardSlots(look(), may).lines.text, /undefined|null/);
});

test('the menus: fuel, urgency, a formation and its end; to call in is no receiver', () => {
  const word = (t, fact = 'x', open = false) => ({ text: t, fact, open, subjectId: 's', hat: 'H' });
  const words = [word('MINFUEL'), word('PAN'), word('CI', 'frequency'), word('CV_APP_A', 'frequency'), word('FORM ', 'formation', true), word('X FORM CHEVY12'), word('LIST')];
  assert.deepEqual(menuOf(words, MARSHAL_MENU).map(i => i.label), ['MINIMUM FUEL', 'URGENCY', 'TO CV APP A', 'BREAK UP CHEVY12']);
  assert.deepEqual(menuOf(words, TOWER_MENU).map(i => i.label), ['ON THE LAUNCH LIST', 'MINIMUM FUEL', 'URGENCY', 'BREAK UP CHEVY12']);
  assert.ok(menuOf(words, DEPARTURE_MENU).length === 4);
});

const require = createRequire(import.meta.url);
const SYNC = path.join(import.meta.dirname, '../../crc-sync/src/flight'), PANELS = path.join(import.meta.dirname, '../app/public/js/panels/ship');
/** Words the search below cannot see, each with where it is pressed. */
const NOT_IN_A_PANEL = {
  '^X HELM$': 'helm-panel.js: the mode key puts X before ORDER',
  '^X (SPARE|DOWN)$': 'deck-panel.js: the lit SPARE or DOWN key puts X before its word',
};

test('every word a ship and her aircraft take has its place in a panel', () => {
  const { PLACE_FACTS, SHIP_AIRCRAFT_FACTS } = require(path.join(SYNC, 'facts/index.js'));
  const ofShip = new Set([...Object.keys(SHIP_AIRCRAFT_FACTS), ...Object.values(PLACE_FACTS).filter(f => f.placeKinds?.some(k => ['ship', 'catapult'].includes(k))).map(f => f.name)]);
  const modules = fs.readdirSync(path.join(SYNC, 'grammar')).filter(n => n.endsWith('.js') && n !== 'index.js').flatMap((n) => { const m = require(path.join(SYNC, 'grammar', n)); return m.tokens ? [m] : Object.values(m).filter(x => x?.tokens); });
  const ships = modules.filter(m => ofShip.has(m.fact));
  assert.ok(ships.length > 8, `${ships.length} grammars of a ship`);
  const code = fs.readdirSync(PANELS, { recursive: true }).filter(n => n.endsWith('.js')).map(n => fs.readFileSync(path.join(PANELS, n), 'utf8')).join('\n');
  const said = new Set([...code.matchAll(/['`]((?:X )?[A-Z][A-Z0-9]*)(?=[ '`$])/g)].map(m => m[1]));
  const missing = ships.flatMap(m => m.tokens.filter(t => !Object.hasOwn(NOT_IN_A_PANEL, t) && ![...said].some(w => new RegExp(t).test(w))).map(t => `${m.fact} ${t}`));
  assert.deepEqual(missing, []);
});
