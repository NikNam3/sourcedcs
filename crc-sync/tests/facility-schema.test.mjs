// The state-model facility file format (STATE-MODEL-PLAN-S2 Task 3, S1; DES-STATE-MODEL §6.4; questions.md Q16-Q22):
// what one file must say. One row per refusal: [name, mutate(json), /message/]; every message names the key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { validateFacility, OLD_FORMAT } = require('../src/facility/schema.js');
const { checkSectorNames } = require('../src/facility/sector-names.js');

const FIXTURES = path.join(import.meta.dirname, 'fixtures/facility-s2');
const read = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, `efsp-facility-${name}.json`), 'utf8'));
const INCIRLIK = read('incirlik');
const LTAG = (j) => j.fields.LTAG;
const END05 = (j) => LTAG(j).runways[0].ends['05'];
const PAR = Object.freeze({ tdzeFt: null, tchFt: 50, dhFt: 200, angleDeg: 3 });
const route = (j, from, to, when) => j.transfers.find(r => r.from === from && r.to === to && r.when === when);

test('the three fixtures validate', () => {
  for (const name of ['incirlik', 'center', 'konya']) assert.equal(validateFacility(read(name)), null, name);
  assert.equal(validateFacility({ ...read('incirlik'), file: [] }), null, 'file may be empty');
});

test('an untowered field has no surface owners and no LUAW rules (Q17)', () => {
  const j = structuredClone(INCIRLIK);
  const f = LTAG(j);
  f.towered = false;
  delete f.surface;
  for (const end of Object.values(f.runways[0].ends)) delete end.luaw;
  delete j.airportSurfacePositions;
  j.transfers = j.transfers.filter(r => !r.release);
  assert.equal(validateFacility(j), null);
});

test('a Facility with no fields, no transfers and empty halves validates (Q22)', () => {
  const j = read('center');
  j.outbound = {};
  j.inbound = {};
  assert.equal(validateFacility(j), null);
});

const OLD = /old facility format \(ADR 0177\): rewrite the file/;

const ROWS = [
  // keys
  ['an unknown key', (j) => { j.extra = 1; }, /^extra: unknown key/],
  ['a missing key', (j) => { delete j.sections; }, /^sections: missing required key/],
  ['a missing kept key', (j) => { delete j.positionLetters; }, /^positionLetters: missing required key/],
  ['a key of the wrong type', (j) => { j.transfers = {}; }, /^transfers: must be a list/],
  ['a bad Facility id', (j) => { j.facility = 'incirlik'; }, /^facility: .*not a Facility id/],
  ['a bad displayOrder', (j) => { j.displayOrder = 0; }, /^displayOrder: must be a positive integer/],
  ['an empty Position list', (j) => { j.positions = []; }, /^positions: must be a non-empty list of unique Position ids/],
  ['a repeated Position', (j) => { j.positions.push('OPS'); }, /^positions: must be a non-empty list of unique Position ids/],
  // old format (the human: no coexistence)
  ...['bays', 'hiddenBlocks', 'dataOnly', 'aitAuthorized', 'departureHandoff', 'arrivalFrom', 'handBack', 'tofiPartners',
    'receivers', 'runwayStatus', 'parApproaches', 'approachButtons', 'blockVisibility', 'standingReleases',
    'positionFrequencies']
    .map(key => [`old-format key ${key}`, (j) => { j[key] = {}; }, new RegExp(`^${key}: ${OLD.source}`)]),
  ['old-format key singleFrequencyApproach.jurisdiction', (j) => { j.singleFrequencyApproach.jurisdiction = 'AP'; },
    new RegExp(`^singleFrequencyApproach.jurisdiction: ${OLD.source}`)],
  ['an old file missing the new keys still says old format', (j) => { delete j.sections; delete j.fields; j.bays = {}; },
    new RegExp(`^bays: ${OLD.source}`)],
  // roles and sections
  ['a Position without a role', (j) => { delete j.positionRoles.PAR; }, /^positionRoles: no role for Position PAR/],
  ['a role outside the vocabulary', (j) => { j.positionRoles.PAR = 'RADAR'; }, /^positionRoles.PAR: "RADAR" is not a role/],
  ['a role for an unknown Position', (j) => { j.positionRoles.X = 'LC'; }, /^positionRoles: names unknown Position X/],
  ['a Position without sections', (j) => { delete j.sections.PAR; }, /^sections: no list for Position PAR/],
  ['a section list that is none', (j) => { j.sections.PAR = 'inbound'; }, /^sections.PAR: must be a list of sections/],
  // a Position that works no strips (H303)
  ['it makes one', (j) => { j.create.push('OPS'); }, /^create: OPS works no strips/],
  ['it is sent one', (j) => { j.transfers.push({ from: 'CD', to: 'OPS', flow: 'outbound' }); }, /^transfers\[8\]: OPS works no strips/],
  ['it sends one', (j) => { j.transfers.push({ from: 'OPS', to: 'CD', flow: 'outbound' }); }, /^transfers\[8\]: OPS works no strips/],
  ['it takes one from another Facility', (j) => { j.inbound.OPS = { controlAt: 'CHECK_IN' }; }, /^inbound: OPS works no strips/],
  ['it is covered', (j) => { j.consolidation.OPS = ['CD']; }, /^consolidation: OPS works no strips/],
  ['it covers', (j) => { j.consolidation.CD.push('OPS'); }, /^consolidation.CD: OPS works no strips/],
  ['it owns the surface of a field', (j) => { j.sections.OPS = []; LTAG(j).surface.movementArea = 'OPS'; j.airportSurfacePositions = ['OPS', 'LC']; }, /^fields: OPS works no strips/],
  ['sections for an unknown Position', (j) => { j.sections.X = ['inbound']; }, /^sections: names unknown Position X/],
  ['an unknown section', (j) => { j.sections.PAR = ['final']; }, /^sections.PAR: "final" is not a section/],
  ['a section twice', (j) => { j.sections.AP = ['inbound', 'inbound']; }, /^sections.AP: names inbound twice/],
  ['an unknown groupBy', (j) => { j.sections.LC[0].outbound.groupBy = 'sfaFrequency'; }, /^sections.LC: outbound groupBy "sfaFrequency" is not one of runwayEnd/],
  ['a grouped section with another key', (j) => { j.sections.LC[0].outbound.sort = 'x'; }, /^sections.LC: outbound takes only groupBy/],
  // create and consolidation
  ['create names an unknown Position', (j) => { j.create.push('X'); }, /^create: names unknown Position X/],
  ['create names a Position twice', (j) => { j.create.push('CD'); }, /^create: names CD twice/],
  // file: the Positions that may file a plan (DES-STEREO §5); a Position that works no strips may (OPS, H303)
  ['a missing file', (j) => { delete j.file; }, /^file: missing required key/],
  ['file names an unknown Position', (j) => { j.file.push('X'); }, /^file: names unknown Position X/],
  ['file names a Position twice', (j) => { j.file.push('OPS'); }, /^file: names OPS twice/],
  ['consolidation names an unknown Position', (j) => { j.consolidation.X = ['AP']; }, /^consolidation: names unknown Position X/],
  ['consolidation names another file\'s Position (Q18)', (j) => { j.consolidation.AP = ['CTR']; }, /^consolidation.AP: names unknown Position CTR/],
  ['consolidation names the Position itself', (j) => { j.consolidation.LC = ['LC']; }, /^consolidation.LC: names itself/],
  ['an empty consolidation list', (j) => { j.consolidation.LC = []; }, /^consolidation.LC: must not be empty/],
  // fields
  ['a bad field id', (j) => { j.fields['lt/ag'] = j.fields.LTAG; delete j.fields.LTAG; }, /^fields: "lt\/ag" is not a field id/],
  ['an unknown field key', (j) => { LTAG(j).hours = 'H24'; }, /^fields.LTAG: unknown key hours/],
  ['towered not a boolean', (j) => { LTAG(j).towered = 'yes'; }, /^fields.LTAG.towered: must be true or false/],
  ['a field without positions (Q16)', (j) => { delete LTAG(j).positions; }, /^fields.LTAG.positions: missing/],
  ['a field naming an unknown Position', (j) => { LTAG(j).positions.push('CTR'); }, /^fields.LTAG.positions: names unknown Position CTR/],
  ['a towered field without surface (Q17)', (j) => { delete LTAG(j).surface; }, /^fields.LTAG.surface: required on a towered field/],
  ['a field without a runway owner', (j) => { delete LTAG(j).surface.runways; }, /^fields.LTAG.surface.runways: no runway owner/],
  ['a field without a movement-area owner', (j) => { delete LTAG(j).surface.movementArea; }, /^fields.LTAG.surface.movementArea: no movement-area owner/],
  ['a runway owner not of the Facility', (j) => { LTAG(j).surface.runways = 'CTR'; }, /^fields.LTAG.surface.runways: CTR is not a Position of this Facility/],
  ['a surface owner not working the field (Q16)', (j) => { LTAG(j).positions = LTAG(j).positions.filter(p => p !== 'GC'); }, /^fields.LTAG.surface.movementArea: GC does not work the field/],
  ['a surface with an unknown key', (j) => { LTAG(j).surface.ramp = 'GC'; }, /^fields.LTAG.surface: unknown key ramp/],
  ['an untowered field with surface (Q17)', (j) => { LTAG(j).towered = false; }, /^fields.LTAG.surface: refused on an untowered field/],
  ['a Position that works no field (Q16)', (j) => { LTAG(j).positions = LTAG(j).positions.filter(p => p !== 'PAR'); }, /^fields: Position PAR works no field/],
  ['airportSurfacePositions not the surface owners (Q16)', (j) => { j.airportSurfacePositions = ['LC']; }, /^airportSurfacePositions: must be the fields' surface owners \(GC, LC\)/],
  ['a field with no runways', (j) => { LTAG(j).runways = []; }, /^fields.LTAG.runways: must be a non-empty list/],
  ['a runway id that is not its ends', (j) => { LTAG(j).runways[0].id = '06/24'; }, /^fields.LTAG.runways\[0\]: id 06\/24 does not name its ends 05\/23/],
  ['a bad runway end', (j) => { const r = LTAG(j).runways[0]; r.id = '05/99'; r.ends['99'] = r.ends['23']; delete r.ends['23']; }, /^fields.LTAG.runways\[0\].ends: "99" is not a runway end/],
  ['an end on two runways', (j) => { LTAG(j).runways.push(structuredClone(LTAG(j).runways[0])); }, /^fields.LTAG.runways\[1\]: end 05 is on two runways/],
  ['approaches that are none', (j) => { END05(j).approaches = ['ILS', 'PA']; }, /^fields.LTAG.runways\[0\].ends.05.approaches: must be a list of ILS, /],
  ['an end key unknown', (j) => { END05(j).elevationFt = 200; }, /^fields.LTAG.runways\[0\].ends.05: unknown key elevationFt/],
  ['a threshold off the globe', (j) => { END05(j).threshold.lat = 91; }, /^fields.LTAG.runways\[0\].ends.05.threshold: must be \{ lat, lon \} in degrees/],
  ['a heading out of range', (j) => { END05(j).headingTrue = 360; }, /^fields.LTAG.runways\[0\].ends.05.headingTrue: must be degrees true/],
  ['two ends with one heading (R2 M2)', (j) => { LTAG(j).runways[0].ends['23'].headingTrue = END05(j).headingTrue; },
    /^fields.LTAG.runways\[0\]: runway 05\/23's ends are 180.0° off reciprocal/],
  ['two ends 11° off reciprocal (R2 M2)', (j) => { LTAG(j).runways[0].ends['23'].headingTrue = (END05(j).headingTrue + 191) % 360; },
    /^fields.LTAG.runways\[0\]: runway 05\/23's ends are 11.0° off reciprocal \(.*at most 10°\)/],
  ['two ends on one threshold (R2 M2)', (j) => { LTAG(j).runways[0].ends['23'].threshold = { ...END05(j).threshold }; },
    /^fields.LTAG.runways\[0\]: runway 05\/23's thresholds are 0 m apart \(at least 300 m\)/],
  ['fafNm missing', (j) => { delete END05(j).fafNm; }, /^fields.LTAG.runways\[0\].ends.05.fafNm: missing/],
  ['fafNm not a distance', (j) => { END05(j).fafNm = -1; }, /^fields.LTAG.runways\[0\].ends.05.fafNm: must be a distance in NM or null/],
  ['luaw missing on a towered field', (j) => { delete END05(j).luaw; }, /^fields.LTAG.runways\[0\].ends.05.luaw: required on a towered field/],
  ['luaw without departurePointVisible', (j) => { delete END05(j).luaw.departurePointVisible; }, /^fields.LTAG.runways\[0\].ends.05.luaw.departurePointVisible: must be true or false/],
  ['luaw intersections not names', (j) => { END05(j).luaw.notVisible = [3]; }, /^fields.LTAG.runways\[0\].ends.05.luaw.notVisible: must be a list of unique intersection names/],
  // S4 Task 11: runway width, glidepath, taxiways
  ['a runway without a width', (j) => { delete LTAG(j).runways[0].widthFt; }, /^fields.LTAG.runways\[0\].widthFt: must be the runway's width in feet/],
  ['a runway width of 0', (j) => { LTAG(j).runways[0].widthFt = 0; }, /^fields.LTAG.runways\[0\].widthFt: must be the runway's width in feet/],
  ['a glidepath with a stray key', (j) => { END05(j).glidepath = { angleDeg: 3, tchFt: 50, gs: 1 }; }, /^fields.LTAG.runways\[0\].ends.05.glidepath: must be \{ angleDeg, tchFt \}/],
  ['a glidepath angle out of range', (j) => { END05(j).glidepath = { angleDeg: 12, tchFt: 50 }; }, /^fields.LTAG.runways\[0\].ends.05.glidepath.angleDeg: must be degrees above 0, at most 10/],
  ['a glidepath without a TCH', (j) => { END05(j).glidepath = { angleDeg: 3 }; }, /^fields.LTAG.runways\[0\].ends.05.glidepath.tchFt: must be feet above 0, at most 200/],
  // V26-PLAN-4A: the calm-wind runway (3-5-1 a) and the ATIS observation interval
  ['a windUse that is none', (j) => { LTAG(j).runways[0].ends['05'].windUse = 'BOTH'; }, /ends.05.windUse: must be ARRIVALS or DEPARTURES/],
  ['a landing end with no parallel to depart', (j) => { LTAG(j).runways[0].ends['05'].windUse = 'ARRIVALS'; }, /windUse ARRIVALS at 05, and no parallel end takes the DEPARTURES/],
  ['a calm-wind end the field does not have', (j) => { LTAG(j).calmWindEnd = '06'; }, /^fields.LTAG.calmWindEnd: 06 is not an end of the field \(05, 23\)/],
  ['an observation interval of 0', (j) => { LTAG(j).atisObservationMin = 0; }, /^fields.LTAG.atisObservationMin: must be whole minutes, 15 to 180/],
  ['an observation interval not whole', (j) => { LTAG(j).atisObservationMin = 30.5; }, /^fields.LTAG.atisObservationMin: must be whole minutes, 15 to 180/],
  // V26-PLAN-PAR Task 1: a PAR on a runway end (ADR 0190)
  ['a par with a stray key', (j) => { END05(j).par = { ...PAR, gs: 1 }; }, /^fields.LTAG.runways\[0\].ends.05.par: must be \{ tdzeFt, tchFt, dhFt, angleDeg \}/],
  ['a par without a DH', (j) => { const { dhFt, ...p } = PAR; END05(j).par = p; }, /^fields.LTAG.runways\[0\].ends.05.par.dhFt: must be from 100 to 1000 ft/],
  ['a par angle out of range', (j) => { END05(j).par = { ...PAR, angleDeg: 3.6 }; }, /^fields.LTAG.runways\[0\].ends.05.par.angleDeg: must be from 2.5 to 3.5 deg/],
  ['a par angle past hundredths', (j) => { END05(j).par = { ...PAR, angleDeg: 3.001 }; }, /^fields.LTAG.runways\[0\].ends.05.par.angleDeg: must be from 2.5 to 3.5 deg, to 0.01/],
  ['a par TCH out of range', (j) => { END05(j).par = { ...PAR, tchFt: 201 }; }, /^fields.LTAG.runways\[0\].ends.05.par.tchFt: must be from 0 to 200 ft/],
  ['a par TDZE not whole feet', (j) => { END05(j).par = { ...PAR, tdzeFt: 238.5 }; }, /^fields.LTAG.runways\[0\].ends.05.par.tdzeFt: must be from -1500 to 15000 ft, to 1, or null/],
  ['taxiways not a list', (j) => { LTAG(j).taxiways = {}; }, /^fields.LTAG.taxiways: must be a list of \{ id, widthFt, line \}/],
  ['a taxiway of one point', (j) => { LTAG(j).taxiways = [{ id: 'A', widthFt: 75, line: [{ lat: 37, lon: 35.42 }] }]; }, /^fields.LTAG.taxiways\[0\].line: must be at least two \{ lat, lon \} points/],
  ['a taxiway outside the field', (j) => { LTAG(j).taxiways = [{ id: 'A', widthFt: 75, line: [{ lat: 37, lon: 35.42 }, { lat: 38, lon: 35.42 }] }]; },
    /^fields.LTAG.taxiways\[0\].line\[1\]: more than 5000 m from every threshold of the field/],
  ['two taxiways with one id', (j) => { const t = { id: 'A', widthFt: 75, line: [{ lat: 37, lon: 35.42 }, { lat: 37.001, lon: 35.421 }] }; LTAG(j).taxiways = [t, t]; },
    /^fields.LTAG.taxiways\[1\].id: A names two taxiways/],
  ['luaw on an untowered field', (j) => { LTAG(j).towered = false; delete LTAG(j).surface; delete j.airportSurfacePositions; j.transfers = j.transfers.filter(r => !r.release); },
    /^fields.LTAG.runways\[0\].ends.05.luaw: refused on an untowered field/],
  // transfers
  ['a route from an unknown Position', (j) => { j.transfers[0].from = 'X'; }, /^transfers\[0\].from: X is not a Position of this Facility/],
  ['a route to an unknown Position', (j) => { j.transfers[0].to = 'CTR'; }, /^transfers\[0\].to: CTR is not a Position of this Facility/],
  ['a route with neither to nor outside', (j) => { delete j.transfers[0].to; }, /^transfers\[0\]: names a receiver Position \(to\) or an outside agency \(outside\), one of them/],
  ['a route with both to and outside', (j) => { j.transfers[0].outside = 'LSO'; }, /^transfers\[0\]: names a receiver Position \(to\) or an outside agency \(outside\), one of them/],
  ['a bad outside name', (j) => { delete j.transfers[0].to; j.transfers[0].outside = 'lso'; }, /^transfers\[0\].outside: "lso" is not an agency name/],
  ['a route with an unknown key', (j) => { j.transfers[0].note = 'x'; }, /^transfers\[0\]: unknown key note/],
  ['a route with a bad flow', (j) => { j.transfers[0].flow = 'out'; }, /^transfers\[0\].flow: "out" is not one of outbound, inbound, transit/],
  ['a route with an unknown trigger', (j) => { j.transfers[2].controlAt = 'LANDED'; }, /^transfers\[2\].controlAt: trigger "LANDED"/],
  ['a route with a bad fix shape', (j) => { j.transfers[2].controlAt = { atFix: 3 }; }, /^transfers\[2\].controlAt: atFix is not a fix/],
  ['a route with an unknown when', (j) => { route(j, 'AP', 'LC', 'SFA').when = 'NIGHT'; }, /^transfers\[4\].when: "NIGHT" is not one of GO_AROUND, SFA/],
  ['a route with a bad frequency', (j) => { j.transfers[2].frequency = 'call'; }, /^transfers\[2\].frequency: "call" is not one of contact, monitor, stays/],
  ['a route with a bad release', (j) => { j.transfers[2].release = 'yes'; }, /^transfers\[2\].release: must be true or false/],
  ['a route with a bad separation', (j) => { j.transfers[3].separation = 'approach'; }, /^transfers\[3\].separation: must be receiver/],
  ['two routes no typed word tells apart', (j) => { j.transfers.push({ from: 'CD', to: 'GC', flow: 'inbound' }); },
    /^transfers\[8\]: CD to GC again, and no typed word tells it from transfers\[0\] \(route-pick CHOOSE\)/],
  ['two routes with one when', (j) => { j.transfers.push({ from: 'AP', to: 'LC', flow: 'inbound', when: 'SFA' }); },
    /^transfers\[8\]: AP to LC again, and no typed word tells it from transfers\[4\]/],
  ['an outside route with IN_AIRSPACE', (j) => { j.transfers.push({ from: 'AP', outside: 'LSO', flow: 'inbound', controlAt: 'IN_AIRSPACE' }); },
    /^transfers\[8\].controlAt: IN_AIRSPACE cannot be met for an outside agency/],
  ['release from a Position that owns no runways', (j) => { j.transfers[1].release = true; }, /^transfers\[1\].release: GC is not a field's runway owner/],
  ['two release routes from one runway owner (Q19)', (j) => { j.transfers.push({ from: 'LC', to: 'PAR', flow: 'outbound', release: true }); },
    /^transfers\[8\].release: LC already names its release owner in transfers\[2\]/],
  // the halves
  ['an outbound half for an unknown Position', (j) => { j.outbound.X = { released: true, frequency: 'contact' }; }, /^outbound: names unknown Position X/],
  ['an outbound half without released', (j) => { delete j.outbound.AP.released; }, /^outbound.AP.released: must be true or false/],
  ['an outbound half with a bad frequency', (j) => { j.outbound.AP.frequency = 'call'; }, /^outbound.AP.frequency: "call" is not one of contact, monitor, stays/],
  ['an outbound half with an unknown key', (j) => { j.outbound.AP.controlAt = 'CHECK_IN'; }, /^outbound.AP: unknown key controlAt/],
  ['an inbound half with an unknown trigger', (j) => { j.inbound.AP.controlAt = 'LANDED'; }, /^inbound.AP.controlAt: trigger "LANDED"/],
  ['an inbound half without controlAt', (j) => { j.inbound.AP = {}; }, /^inbound.AP.controlAt: missing/],
  // kept keys (copied from src/efsp/facility-schema.js and frequency-config.js)
  ['a Position without a class', (j) => { delete j.positionClasses.PAR; }, /^positionClasses: no class for Position PAR/],
  ['a class for an unknown Position', (j) => { j.positionClasses.X = 'MILITARY_ATC'; }, /^positionClasses: names unknown Position X/],
  ['a Position without a letter', (j) => { delete j.positionLetters.PAR; }, /^positionLetters: no letter for Position PAR/],
  ['a bad letter', (j) => { j.positionLetters.PAR = 'pp'; }, /^positionLetters.PAR: must be one to three characters A-Z or 0-9/],
  ['four letters', (j) => { j.positionLetters.PAR = '15LX'; }, /^positionLetters.PAR: must be one to three/],
  ['a small letter', (j) => { j.positionLetters.PAR = '15l'; }, /^positionLetters.PAR: must be one to three/],
  ['a bad radar selector', (j) => { j.positionRadars.LC = [{ kind: 'sonar' }]; }, /^positionRadars.LC: unknown radar kind "sonar"/],
  ['radars for an unknown Position', (j) => { j.positionRadars.X = []; }, /^positionRadars: names unknown Position X/],
  ['a service of an owner not listed', (j) => { j.positionServices.LC = ['LTAN/TWR']; }, /^positionServices.LC: LTAN\/TWR is not one of this Facility's frequencyOwners/],
  ['an SFA pool with two rotating', (j) => { j.singleFrequencyApproach.pool.uses['4'] = 'SPARE'; }, /^singleFrequencyApproach.pool: marks 2 frequencies ROTATION/],
  ['singleFrequencyApproach with another key', (j) => { j.singleFrequencyApproach.rack = 'x'; }, /^singleFrequencyApproach: unknown key rack/],
  ['a bad Mode C intruder', (j) => { j.modeCIntruder.baseAltitudeFt = 600; }, /^modeCIntruder.baseAltitudeFt: must be a number from 0 to 500/],
  ['a bad plan field', (j) => { j.planFields = ['ltag']; }, /^planFields: "ltag" is not a field/],
  ['a bad planPurgeMin', (j) => { j.planPurgeMin = 0; }, /^planPurgeMin: must be a whole number of minutes/],
];

for (const [name, mutate, want] of ROWS) {
  test(`refused: ${name}`, () => {
    const j = structuredClone(INCIRLIK);
    mutate(j);
    const problem = validateFacility(j);
    assert.match(String(problem), want);
  });
}

test('the old-format message is the one the plan names', () => {
  assert.equal(OLD_FORMAT, 'old facility format (ADR 0177): rewrite the file');
});

test('not an object', () => {
  assert.match(String(validateFacility([])), /must be an object/);
});

test('a glidepath and taxiways validate; the Konya fixture has two crossing runways (S4 Task 11)', () => {
  const j = structuredClone(INCIRLIK);
  END05(j).glidepath = { angleDeg: 3, tchFt: 50 };
  LTAG(j).taxiways = [{ id: 'A', widthFt: 75, line: [{ lat: 37, lon: 35.42 }, { lat: 37.001, lon: 35.421 }] }];
  assert.equal(validateFacility(j), null);
  assert.equal(read('konya').fields.LTAN.runways.length, 2);
});

test('the shipped LTAG has its width and both ILS glidepaths (3.00°, TCH 50 ft: the charts, 2026-12-21)', () => {
  const ltag = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../config/efsp-facility-incirlik.json'), 'utf8')).fields.LTAG;
  assert.equal(ltag.runways[0].widthFt, 148);
  for (const e of ['05', '23']) assert.deepEqual(ltag.runways[0].ends[e].glidepath, { angleDeg: 3, tchFt: 50 });
});

test('a runway\'s ends up to 10° off reciprocal validate (R2 M2: the bound is inclusive)', () => {
  const j = structuredClone(INCIRLIK);
  LTAG(j).runways[0].ends['23'].headingTrue = (END05(j).headingTrue + 190) % 360;
  assert.equal(validateFacility(j), null);
});

test('a PAR on an end validates, towered or not; a TDZE may be a number or null (V26-PLAN-PAR Task 1)', () => {
  const j = structuredClone(INCIRLIK);
  END05(j).par = { ...PAR, tdzeFt: 238 };
  LTAG(j).runways[0].ends['23'].par = { ...PAR };
  assert.equal(validateFacility(j), null);
  const u = structuredClone(j);
  LTAG(u).towered = false;
  delete LTAG(u).surface;
  for (const end of Object.values(LTAG(u).runways[0].ends)) delete end.luaw;
  delete u.airportSurfacePositions;
  u.transfers = u.transfers.filter(r => !r.release);
  assert.equal(validateFacility(u), null, 'an untowered field may have a PAR');
});

test('the shipped LTAG has a PAR on both ends (Q5: 3.00°, TCH 50, DH 200, TDZE from the terrain) and the routes from PAR', () => {
  const j = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../config/efsp-facility-incirlik.json'), 'utf8'));
  for (const e of ['05', '23']) assert.deepEqual(j.fields.LTAG.runways[0].ends[e].par, { tdzeFt: null, tchFt: 50, dhFt: 200, angleDeg: 3 });
  for (const to of ['GC', 'LC', 'AP']) {
    assert.deepEqual(j.transfers.find(r => r.from === 'PAR' && r.to === to),
      { from: 'PAR', to, flow: 'inbound', controlAt: 'CHECK_IN', frequency: 'contact' }, to);
  }
  assert.equal(validateFacility(j), null);
});

// --- which Positions one controller may hold together, and the pickup target (Ankara's sectors) ----------------------

test('combinesWith and planPickup: a complete file passes; a scope letter may have three characters', () => {
  const j = structuredClone(INCIRLIK);
  j.combinesWith = { GC: ['LC'], LC: ['GC', 'AP'], AP: ['LC'] };
  j.planPickup = 'AP';
  j.positionLetters.AP = 'APP';
  assert.equal(validateFacility(j), null);
});

test('a sector: its Position id is the Center\'s code and its number, one code for all of them (ADR 0198)', () => {
  const at = (letters) => validateFacility({ ...structuredClone(INCIRLIK), positionLetters: { ...INCIRLIK.positionLetters, ...letters } }) ?? 'null';
  assert.match(at({ AP: '15L' }), /^positionLetters\.AP: a sector's Position id is its Center's code and its number/);
  const named = (config) => checkSectorNames({ positions: Object.keys(config), positionLetters: config });
  assert.equal(named({ LTAA15L: '15L', LTAA15U: '15U', LTAA7: '7', AP: 'A' }), null);
  assert.match(named({ LTAA15L: '15U' }), /^positionLetters\.LTAA15L:/);
  assert.match(named({ LTAA15L: '15L' }), /^positionLetters\.LTAA15L:/, 'a letter alone names no Center');
  assert.match(named({ LTAAX15L: '15L' }), /^positionLetters\.LTAAX15L:/);
  assert.match(named({ LTAA15L: '15L', LCCC16L: '16L' }), /^positions: LTAA15L and LCCC16L are sectors of one Center/);
});

for (const [name, value, want] of [
  ['not an object', ['GC'], /^combinesWith: must be an object/],
  ['an unknown Position', { GC: ['XX'], XX: ['GC'] }, /^combinesWith.*unknown Position XX/],
  ['a list naming an unknown Position', { GC: ['XX'] }, /^combinesWith.GC: names unknown Position XX/],
  ['not a list', { GC: 'LC' }, /^combinesWith.GC: must be a list/],
  ['a Position itself', { GC: ['GC'] }, /^combinesWith.GC: names itself/],
  ['one side only', { GC: ['LC'] }, /^combinesWith.GC: names LC, but combinesWith.LC does not name GC/],
]) {
  test(`combinesWith is refused: ${name}`, () => {
    assert.match(validateFacility({ ...structuredClone(INCIRLIK), combinesWith: value }) ?? 'null', want);
  });
}

test('planPickup names a Position of its own file', () => {
  assert.match(validateFacility({ ...structuredClone(INCIRLIK), planPickup: 'CTR' }) ?? 'null', /^planPickup: names unknown Position "CTR"/);
});
