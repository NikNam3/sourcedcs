// The FAA walks (STATE-MODEL-PLAN-S1 Task 16; docs/wip/DES-STATE-MODEL.md §5.9, H211): every file in
// tests/flight-scenarios/ runs through runScenario with its facility's fixture lookups, and the walk fails with each
// mismatch listed. A step marked `pending` is reported (a diagnostic naming the reason) and does not fail the walk:
// the code disagrees with the FAA text there and a ruling is needed (task-16-report.md, "Needs a ruling").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { deepFreeze } from './helpers/flight-kit.mjs';
import { scenarioLookups } from './helpers/flight-scenario-lookups.mjs';

const require = createRequire(import.meta.url);
const { runScenario } = require('../src/flight/scenario/run.js');

const DIR = path.join(import.meta.dirname, 'flight-scenarios');
const FILES = fs.readdirSync(DIR).filter(f => f.endsWith('.json')).sort();
const load = (file) => JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));

const report = (result) => result.steps.filter(r => !r.ok && r.pending === undefined)
  .map(r => `step ${r.i}${r.label ? ` (${r.label})` : ''}: ${r.mismatches.join('; ')}`).join('\n');

test('the walks are there, one file each, named as they say', () => {
  assert.deepStrictEqual(FILES.map(f => f.replace(/\.json$/, '')), ['arrival-5-9-5', 'arrival-sfa', 'climb-out', 'departure-auto',
    'departure-release-required', 'go-around-hand-back', 'lost-comms-emergency', 'luaw-conflicts', 'outside-lso',
    'par-full-stop', 'par-low-approach', 'par-missed-approach', 'pickup-untowered', 'strict-handover', 'undo-with-effects']);
  for (const f of FILES) {
    const s = load(f);
    assert.equal(s.name, f.replace(/\.json$/, ''), f);
    assert.ok(fs.readFileSync(path.join(DIR, f), 'utf8').split('\n').length <= 300, `${f} is over 300 lines`);
  }
});

for (const file of FILES) {
  test(`walk ${file}`, (t) => {
    const scenario = deepFreeze(load(file));
    const result = runScenario(scenario, deepFreeze(scenarioLookups(scenario)));
    for (const r of result.steps.filter(x => x.pending !== undefined)) {
      t.diagnostic(`PENDING step ${r.i}: ${r.pending}${r.ok ? ' (passes now: drop the mark)' : ` — ${r.mismatches.join('; ')}`}`);
    }
    assert.ok(result.ok, `${file}:\n${report(result)}`);
    assert.deepStrictEqual(runScenario(scenario, scenarioLookups(scenario)), result, 'a replay answers the same');
  });
}

test('the runner fails a walk on a wrong expectation, a missing refusal and an unexpected one', () => {
  const base = { name: 'probe', cites: ['local'], facility: 'incirlik-example', now: '12:00:00',
    flights: [{ id: 'F1', callsign: 'VIPER11', rules: 'IFR', control: 'CD', surface: 'PARKED' }] };
  const run = (steps) => runScenario({ ...base, steps }, scenarioLookups(base));
  const wrong = run([{ cite: 'local', expect: { 'F1.control': ['HELD', { holder: 'GC' }] } }]);
  assert.equal(wrong.ok, false);
  assert.match(wrong.steps[0].mismatches[0], /F1\.control\.holder: expected "GC", got "CD"/);
  const missing = run([{ cite: 'local', as: ['CD'], on: 'F1', enter: 'FC GC', refuse: 'NOT_WRITER' }]);
  assert.match(missing.steps[0].mismatches[0], /expected refusal NOT_WRITER, but it applied/);
  const unexpected = run([{ cite: 'local', as: ['GC'], on: 'F1', enter: 'FC LC' }]);
  assert.equal(unexpected.steps[0].refusal.refusal, 'NOT_WRITER');
  const pending = run([{ cite: 'local', pending: 'probe', expect: { 'F1.control': 'NONE' } }]);
  assert.equal(pending.ok, true, 'a pending step does not fail the walk');
  assert.equal(pending.steps[0].ok, false);
  assert.throws(() => run([{ cite: '3-9-4' }]), /cite "3-9-4" is not one of the scenario's cites/);
  assert.throws(() => run([{ cite: 'local', bogus: 1 }]), /unknown key bogus/);
  assert.throws(() => run([{ cite: 'local', as: ['CD'], on: 'F1', enter: 'CAF', event: { on: 'F1', fact: 'surface', kind: 'airborne' } }]), /one action/);
});

test('an answer step carries args (questions.md Q12 d): the release owner grants with a void time', () => {
  const s = { name: 'answer-args', cites: ['4-3-4 f'], facility: 'incirlik-example', now: '12:00:00',
    fixture: { filedDeparture: { F1: 'LTAG' } }, runwayEnds: { 'LTAG/05': 'REQUIRED' },
    flights: [{ id: 'F1', callsign: 'VIPER11', rules: 'IFR', control: 'GC',
      facts: { clearance: ['CLEARED', { asFiled: true }], surface: ['TAXIING', { taxiRoute: ['A'], holdShort: [] }] } }],
    steps: [
      { cite: '4-3-4 f', as: ['GC'], on: 'F1', enter: 'HS 05', expect: { 'F1.request.clearance': ['OPEN', { to: 'AP' }] } },
      { cite: '4-3-4 f', as: ['AP'], answer: 'grant', request: 'last', args: { voidAt: 43_800_000 },
        expect: { 'F1.clearance': ['RELEASED', { voidAt: 43_800_000 }], 'F1.request': 'GRANTED' } },
      { cite: '4-3-4 f', as: ['AP'], answer: 'grant', request: 'last', refuse: 'REQUEST_CLOSED' },
    ] };
  const result = runScenario(s, scenarioLookups(s));
  assert.ok(result.ok, report(result));
});

test('the scenario clock: Zulu times of day on the scenario date, no Date in src (clock.js)', () => {
  const { dayStart, instant } = require('../src/flight/scenario/clock.js');
  for (const d of ['1970-01-01', '2000-02-29', '2026-12-06', '2027-03-01']) {
    const [y, m, day] = d.split('-').map(Number);
    assert.equal(dayStart(d), Date.UTC(y, m - 1, day), d);
  }
  assert.equal(instant('12:10', dayStart('2026-12-06')), Date.UTC(2026, 11, 6, 12, 10));
  assert.equal(instant('23:59:59', 0), Date.UTC(1970, 0, 1, 23, 59, 59));
  assert.throws(() => instant('24:00', 0), /HH:MM/);
  assert.throws(() => dayStart('2026-13-01'), /YYYY-MM-DD/);
});
