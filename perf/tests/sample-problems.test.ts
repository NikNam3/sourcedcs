/**
 * The manual's worked examples, run on the extracted data: step 0's gate (TOLD.md 0.6). Every expected value of
 * every spec's sample problems, after the documented errata, must come out of the data within 2 %, or within the
 * absolute bound the sample's `tolerance_abs` gives that key (a value near zero, one minor grid division).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { applyErrata, loadErrata } from './helpers/errata.ts';
import { SAMPLE_RUNNERS } from './helpers/sample-runners.ts';
import { loadSpecs, sampleWithin, type SampleProblem } from './helpers/specs.ts';

const specs = loadSpecs().filter((spec) => (spec.sample_problems?.length ?? 0) > 0);
const errata = loadErrata();

describe('sampleWithin', () => {
  const problem = (expected: number, toleranceAbs?: Record<string, number>): SampleProblem => ({
    inputs: {},
    expected: { time_min: expected, fuel_lb: 1000 },
    ...(toleranceAbs === undefined ? {} : { tolerance_abs: toleranceAbs }),
  });

  test('without tolerance_abs a value is within 2 % of the expected one', () => {
    assert.equal(sampleWithin(problem(0.4), 'fuel_lb', 1019), true);
    assert.equal(sampleWithin(problem(0.4), 'fuel_lb', 981), true);
    assert.equal(sampleWithin(problem(0.4), 'fuel_lb', 1021), false);
    assert.equal(sampleWithin(problem(0.4), 'fuel_lb', 979), false);
    assert.equal(sampleWithin(problem(0.4), 'time_min', 0.5), false);
  });

  test('tolerance_abs bounds its own key absolutely, and only that key', () => {
    const p = problem(0.4, { time_min: 0.1 });
    assert.equal(sampleWithin(p, 'time_min', 0.5), true);
    assert.equal(sampleWithin(p, 'time_min', 0.3), true);
    assert.equal(sampleWithin(p, 'time_min', 0.51), false);
    assert.equal(sampleWithin(p, 'fuel_lb', 1021), false);
  });

  test('a key the problem does not expect throws', () => {
    assert.throws(() => sampleWithin(problem(0.4), 'distance_nm', 1), /distance_nm/);
  });
});

describe('tolerance_abs in a spec', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'perf-tolerance-abs-'));
  after(() => {
    rmSync(scratch, { recursive: true, force: true });
  });
  const specWith = (name: string, toleranceAbs: string): string => {
    const dir = mkdtempSync(join(scratch, `${name}-`));
    writeFileSync(
      join(dir, 'X1-9.yaml'),
      `id: X1-9\nfigure: X1-9\nsheet: null\nsample_problems:\n  - inputs: {altitude_ft: 2500}\n` +
        `    expected: {fuel_lb: 68, time_min: 0.4}\n    tolerance_abs: ${toleranceAbs}\n`,
    );
    return dir;
  };

  test('is read with the sample problem and kept by applyErrata', () => {
    const [spec] = loadSpecs(specWith('ok', '{time_min: 0.1}'));
    assert.ok(spec !== undefined);
    assert.deepEqual(spec.sample_problems?.[0]?.tolerance_abs, { time_min: 0.1 });
    assert.deepEqual(applyErrata(spec, [])[0]?.tolerance_abs, { time_min: 0.1 });
  });

  test('a key the sample does not expect, or a bound that is not a positive finite number, throws', () => {
    assert.throws(() => loadSpecs(specWith('key', '{distance_nm: 1}')), /X1-9\.yaml.*tolerance_abs\.distance_nm/);
    assert.throws(() => loadSpecs(specWith('zero', '{time_min: 0}')), /X1-9\.yaml.*tolerance_abs\.time_min/);
    assert.throws(() => loadSpecs(specWith('nan', '{time_min: .nan}')), /X1-9\.yaml.*tolerance_abs\.time_min/);
    assert.throws(() => loadSpecs(specWith('list', '[0.1]')), /X1-9\.yaml.*tolerance_abs/);
  });
});

// Update this pinned list when a spec gains sample_problems.
test('the specs with sample problems are pinned', () => {
  assert.deepEqual(
    specs.map((spec) => spec.id),
    [
      'B2-1',
      'B2-2',
      'B2-3',
      'B2-4',
      'B2-6.sh1',
      'B3-1',
      'B3-3',
      'B3-4.sh1',
      'B3-4.sh2',
      'B4-1',
      'B4-3.sh37',
      'B4-4.sh1',
      'B4-4.sh3',
      'B4-5.sh1',
      'B6-1.sh1',
      'B6-1.sh2',
      'B6-2',
      'B6-3',
      'B7-1',
      'B7-2.sh1',
      'B7-2.sh2',
    ],
  );
});

describe('sample problems within 2 % of the manual (or their tolerance_abs)', () => {
  for (const spec of specs) {
    applyErrata(spec, errata).forEach((problem, index) => {
      test(`${spec.id} sample ${String(index)}: ${JSON.stringify(problem.inputs)}`, (t) => {
        const runner = SAMPLE_RUNNERS[spec.id];
        assert.ok(runner !== undefined, `${spec.id} has sample problems but no runner in SAMPLE_RUNNERS`);
        const outputs = runner(problem.inputs);
        for (const [key, expected] of Object.entries(problem.expected)) {
          const read = outputs[key];
          assert.ok(read !== undefined, `${spec.id} runner has no output ${key}`);
          assert.ok(read.ok, `${spec.id} ${key}: ${read.ok ? '' : JSON.stringify(read.error)}`);
          const error = (read.value - expected) / expected;
          const bound = problem.tolerance_abs?.[key];
          const allowed = bound === undefined ? '2 %' : `${String(bound)} absolute`;
          t.diagnostic(`${key}: ${read.value.toFixed(3)} vs ${String(expected)} (${(error * 100).toFixed(2)} %)`);
          assert.ok(
            sampleWithin(problem, key, read.value),
            `${spec.id} ${key}: ${String(read.value)} is ${(error * 100).toFixed(2)} % from ${String(expected)}, allowed ${allowed}`,
          );
        }
      });
    });
  }
});

describe('a tolerance_abs bound proves the sample', () => {
  // Mid-plan review M4: a bound as wide as the expected value lets a read of 0 (or a wrong sign) pass.
  for (const spec of specs) {
    applyErrata(spec, errata).forEach((problem, index) => {
      for (const key of Object.keys(problem.tolerance_abs ?? {})) {
        test(`${spec.id} sample ${String(index)} ${key}: a read of 0 is outside its bound`, () => {
          assert.equal(sampleWithin(problem, key, 0), false);
        });
      }
    });
  }
});
