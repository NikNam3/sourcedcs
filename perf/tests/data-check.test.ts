import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import type { FigureFile, Quantity } from '../src/core/data/types.ts';
import { checkDataset, panelQuantities } from '../scripts/data-check.ts';
import { DATASET_DIR, loadFigure } from './helpers/data.ts';

const perfDir = fileURLToPath(new URL('..', import.meta.url));
const fixture = (name: string): string => join(perfDir, 'tests', 'fixtures', name);

describe('checkDataset on the fixture datasets', () => {
  test('a clean dataset has no problems', () => {
    assert.deepEqual(checkDataset(fixture('data-ok')), []);
  });

  test('a figure with an unknown key gives one problem naming the file and the key', () => {
    const problems = checkDataset(fixture('data-bad-unknown-key'));
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /X1-1\.json/);
    assert.match(problems[0] ?? '', /scale_note/);
  });

  test('a figure whose hash differs from the manifest gives one problem naming the file', () => {
    const problems = checkDataset(fixture('data-bad-hash'));
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /X1-1\.json/);
    assert.match(problems[0] ?? '', /sha256/);
  });

  test('a data file missing from the manifest gives one problem naming the file', () => {
    const problems = checkDataset(fixture('data-bad-unlisted'));
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /X1-1\.json/);
    assert.match(problems[0] ?? '', /not in the manifest/);
  });

  test('a dataset with an unscaled axis and a limit line is clean', () => {
    assert.deepEqual(checkDataset(fixture('data-ok-limit')), []);
  });

  test('a manifest entry with no file gives one problem naming the entry', () => {
    const problems = checkDataset(fixture('data-bad-missing'));
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /X1-2\.json/);
    assert.match(problems[0] ?? '', /no such file/);
  });
});

/**
 * Copies data-ok to a temporary dataset, lets `edit` change the figure, rewrites its manifest hash, then lets
 * `editManifest` change the manifest.
 */
const scratch = mkdtempSync(join(tmpdir(), 'perf-data-check-'));
after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

function editedCopy(
  source: { fixture: string; file: string },
  name: string,
  edit: (figure: Record<string, unknown>) => void,
  editManifest: (manifest: Record<string, unknown>) => void = () => undefined,
): string {
  const dir = join(scratch, name);
  cpSync(fixture(source.fixture), dir, { recursive: true });
  const figurePath = join(dir, source.file);
  const figure = JSON.parse(readFileSync(figurePath, 'utf8')) as Record<string, unknown>;
  edit(figure);
  const bytes = JSON.stringify(figure) + '\n';
  writeFileSync(figurePath, bytes);
  const manifestPath = join(dir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dataset: string; files: Record<string, string> };
  manifest.dataset = name;
  manifest.files[source.file] = createHash('sha256').update(bytes).digest('hex');
  editManifest(manifest);
  writeFileSync(manifestPath, JSON.stringify(manifest) + '\n');
  return dir;
}

function editedDataset(
  name: string,
  edit: (figure: Record<string, unknown>) => void,
  editManifest?: (manifest: Record<string, unknown>) => void,
): string {
  return editedCopy({ fixture: 'data-ok', file: 'X1-1.json' }, name, edit, editManifest);
}

function firstPanel(figure: Record<string, unknown>): Record<string, unknown> {
  const panels = figure['panels'] as Record<string, unknown>[];
  const panel = panels[0];
  assert.ok(panel !== undefined);
  return panel;
}

describe('checkDataset beyond the schema', () => {
  test('an edited copy of data-ok with nothing changed is still clean', () => {
    assert.deepEqual(
      checkDataset(
        editedDataset('unchanged', () => {
          /* no change */
        }),
      ),
      [],
    );
  });

  test('an unknown key inside a panel gives one problem naming the key', () => {
    const problems = checkDataset(
      editedDataset('panel-key', (figure) => {
        firstPanel(figure)['smoothing'] = 3;
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /smoothing/);
  });

  test('a figure id that differs from its file name is a problem', () => {
    const problems = checkDataset(
      editedDataset('id', (figure) => {
        figure['id'] = 'X1-9';
      }),
    );
    assert.equal(problems.length, 2, problems.join('\n'));
    assert.ok(problems.some((p) => /id "X1-9"/.test(p)));
    assert.ok(problems.some((p) => /image/.test(p)));
  });

  test('points out of input order are a problem naming the panel', () => {
    const problems = checkDataset(
      editedDataset('order', (figure) => {
        firstPanel(figure)['points'] = [
          [0, 1],
          [10, 2.2],
          [5, 1.5],
        ];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /panel "main"/);
    assert.match(problems[0] ?? '', /ascending/);
  });

  test('a panel with no transform for its output is a problem', () => {
    const problems = checkDataset(
      editedDataset('axes', (figure) => {
        firstPanel(figure)['axes'] = { pressure_altitude: { page: 'x', a: 10, b: 5 } };
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /"distance"/);
  });

  const scalePanel = (range?: [number, number]): Record<string, unknown> => ({
    id: 'ab',
    type: 'scale_pair',
    from: { name: 'tof_mil', unit: '' },
    to: { name: 'tof_ab', unit: '' },
    a: 0.5563,
    b: 0.088,
    ...(range === undefined ? {} : { range }),
    axes: { tof_mil: { page: 'x', a: 56.7, b: 46.2 }, tof_ab: { page: 'x', a: 101.97, b: 102.267 } },
  });

  test('a scale pair with an ascending range is clean', () => {
    const problems = checkDataset(
      editedDataset('scale-ok', (figure) => {
        figure['panels'] = [scalePanel([0.5, 3.79])];
      }),
    );
    assert.deepEqual(problems, []);
  });

  test('a scale pair with no range is a problem (R2)', () => {
    const problems = checkDataset(
      editedDataset('scale-no-range', (figure) => {
        figure['panels'] = [scalePanel()];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /range/);
  });

  test('a scale pair whose range is not ascending is a problem naming the panel', () => {
    const problems = checkDataset(
      editedDataset('scale-reversed', (figure) => {
        figure['panels'] = [scalePanel([3.79, 0.5])];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /panel "ab" range \[3\.79, 0\.5\] is not ascending/);
  });

  test('a table row wider than its columns is a problem', () => {
    const problems = checkDataset(
      editedDataset('table', (figure) => {
        figure['panels'] = [
          {
            id: 'stores',
            type: 'table',
            columns: [
              { name: 'store', unit: '' },
              { name: 'drag_index', unit: '' },
            ],
            rows: [
              ['AIM-9', 0],
              ['GBU-12', 7, null],
            ],
          },
        ];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /row 1/);
  });
});

describe('checkDataset: one unit per quantity name (TOLD 1.7 ruling 3)', () => {
  test('a name with two units in two figures is one problem listing each unit with its files', () => {
    const dir = editedCopy({ fixture: 'data-ok', file: 'X1-1.json' }, 'two-units', () => undefined);
    const second = JSON.parse(readFileSync(join(dir, 'X1-1.json'), 'utf8')) as Record<string, unknown>;
    second['id'] = 'X1-2';
    second['figure'] = 'X1-2';
    second['image'] = { ...(second['image'] as Record<string, unknown>), file: 'pages/X1-2.png' };
    const panel = firstPanel(second);
    panel['input'] = { name: 'pressure_altitude', unit: 'ft' };
    const bytes = JSON.stringify(second) + '\n';
    writeFileSync(join(dir, 'X1-2.json'), bytes);
    cpSync(join(dir, 'pages', 'X1-1.png'), join(dir, 'pages', 'X1-2.png'));
    const manifestPath = join(dir, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { files: Record<string, string> };
    manifest.files['X1-2.json'] = createHash('sha256').update(bytes).digest('hex');
    manifest.files['pages/X1-2.png'] = createHash('sha256')
      .update(readFileSync(join(dir, 'pages', 'X1-2.png')))
      .digest('hex');
    writeFileSync(manifestPath, JSON.stringify(manifest) + '\n');
    const problems = checkDataset(dir);
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(
      problems[0] ?? '',
      /two-units: quantity "pressure_altitude" has more than one unit: "1000 ft" \(X1-1\) \/ "ft" \(X1-2\)/,
    );
  });

  test('a name with two units in one figure is a problem', () => {
    const problems = checkDataset(
      editedDataset('two-units-one-figure', (figure) => {
        figure['panels'] = [
          firstPanel(figure),
          {
            id: 'stores',
            type: 'table',
            columns: [{ name: 'distance', unit: 'ft' }],
            rows: [[1]],
          },
        ];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /quantity "distance" has more than one unit: "1000 ft" \(X1-1\) \/ "ft" \(X1-1\)/);
  });
});

describe('checkDataset: unscaled axes and limit lines', () => {
  const limitDataset = (name: string, edit: (limit: Record<string, unknown>) => void): string =>
    editedCopy({ fixture: 'data-ok-limit', file: 'X1-4.json' }, name, (figure) => {
      const limit = (figure['panels'] as Record<string, unknown>[]).find((p) => p['type'] === 'limit_line');
      assert.ok(limit !== undefined);
      edit(limit);
    });

  test('an edited copy of data-ok-limit with nothing changed is still clean', () => {
    assert.deepEqual(
      checkDataset(
        limitDataset('limit-unchanged', () => {
          /* no change */
        }),
      ),
      [],
    );
  });

  test('unscaled: false is a schema problem (an unscaled axis says so, a scaled one omits the key)', () => {
    const problems = checkDataset(
      limitDataset('unscaled-false', (limit) => {
        (limit['axes'] as Record<string, Record<string, unknown>>)['carry'] = {
          page: 'x',
          a: 1,
          b: 0,
          unscaled: false,
        };
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /X1-4\.json: \/panels\/1\/axes\/carry\/unscaled must be equal to constant/);
  });

  test('a limit line with a beyond other than above or below is a schema problem', () => {
    const problems = checkDataset(
      limitDataset('beyond-left', (limit) => {
        limit['beyond'] = 'left';
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /\/panels\/1\/beyond/);
  });

  test('limit line points out of input order are a problem naming the panel', () => {
    const problems = checkDataset(
      limitDataset('limit-order', (limit) => {
        limit['points'] = [
          [160, 4.2],
          [120, 3.5],
        ];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /panel "brake_energy" points are not in ascending input order/);
  });

  test('a limit line with no points is a problem', () => {
    const problems = checkDataset(
      limitDataset('limit-empty', (limit) => {
        limit['points'] = [];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /panel "brake_energy" has no points/);
  });
});

describe('checkDataset: grids', () => {
  const gridDataset = (name: string, edit: (grid: Record<string, unknown>) => void): string =>
    editedCopy({ fixture: 'data-ok-grid', file: 'X1-5.json' }, name, (figure) => {
      const grid = (figure['panels'] as Record<string, unknown>[]).find((p) => p['id'] === 'fuel_flow');
      assert.ok(grid !== undefined);
      edit(grid);
    });
  const keysOf = (grid: Record<string, unknown>): { name: string; values: number[] }[] =>
    grid['keys'] as { name: string; values: number[] }[];

  test('a dataset with a 2-key grid and a 0-key grid is clean', () => {
    assert.deepEqual(checkDataset(fixture('data-ok-grid')), []);
  });

  test('an edited copy of data-ok-grid with nothing changed is still clean', () => {
    assert.deepEqual(
      checkDataset(
        gridDataset('grid-unchanged', () => {
          /* no change */
        }),
      ),
      [],
    );
  });

  test('one cell too many is a problem naming the file and the panel', () => {
    const problems = checkDataset(
      gridDataset('grid-long', (grid) => {
        (grid['cells'] as unknown[]).push(1900);
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /X1-5\.json: panel "fuel_flow" has 13 cells for 3 x 4 keys/);
  });

  test('a 0-key grid with two cells is a problem', () => {
    const problems = checkDataset(
      editedCopy({ fixture: 'data-ok-grid', file: 'X1-5.json' }, 'grid-single-long', (figure) => {
        const grid = (figure['panels'] as Record<string, unknown>[]).find((p) => p['id'] === 'descent_fuel');
        assert.ok(grid !== undefined);
        grid['cells'] = [650, 700];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /X1-5\.json: panel "descent_fuel" has 2 cells for 1/);
  });

  test('a descending key is a problem naming the file, the panel and the key', () => {
    const problems = checkDataset(
      gridDataset('grid-descending', (grid) => {
        const key = keysOf(grid)[1];
        assert.ok(key !== undefined);
        key.values = [20, 24, 22, 26];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /X1-5\.json: panel "fuel_flow" key "gross_weight" is not strictly ascending/);
  });

  test('a repeated key value is not strictly ascending', () => {
    const problems = checkDataset(
      gridDataset('grid-repeated', (grid) => {
        const key = keysOf(grid)[0];
        assert.ok(key !== undefined);
        key.values = [180, 210, 210];
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /key "true_airspeed" is not strictly ascending/);
  });

  test('a key named twice is a problem', () => {
    const problems = checkDataset(
      gridDataset('grid-duplicate-key', (grid) => {
        const key = keysOf(grid)[1];
        assert.ok(key !== undefined);
        key.name = 'true_airspeed';
      }),
    );
    assert.ok(
      problems.some((p) => /panel "fuel_flow" has key "true_airspeed" more than once/.test(p)),
      problems.join('\n'),
    );
  });

  test('a key with no values is a schema problem', () => {
    const problems = checkDataset(
      gridDataset('grid-empty-key', (grid) => {
        const key = keysOf(grid)[0];
        assert.ok(key !== undefined);
        key.values = [];
      }),
    );
    assert.ok(problems.length > 0);
    assert.ok(
      problems.every((p) => /X1-5\.json/.test(p)),
      problems.join('\n'),
    );
  });

  test('a string cell is a schema problem', () => {
    const problems = checkDataset(
      gridDataset('grid-string-cell', (grid) => {
        (grid['cells'] as unknown[])[0] = 'n/a';
      }),
    );
    assert.ok(problems.length > 0);
    assert.match(problems[0] ?? '', /X1-5\.json: \/panels\/0\/cells\/0/);
  });
});

describe('checkDataset: the PDF pin and empty or malformed panels', () => {
  const noChange = (): void => undefined;
  const only = (name: string, edit: (figure: Record<string, unknown>) => void, pattern: RegExp): void => {
    const problems = checkDataset(editedDataset(name, edit));
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', pattern);
  };

  test('a manifest whose pdfSha256 is not the pinned manual is a problem naming the manifest', () => {
    const problems = checkDataset(
      editedDataset('pdf-pin', noChange, (manifest) => {
        manifest['pdfSha256'] = '0'.repeat(64);
      }),
    );
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0] ?? '', /manifest\.json: pdfSha256 "0{64}" is not the pinned manual/);
  });

  test('a single curve with no points is a problem', () => {
    only(
      'no-points',
      (figure) => {
        firstPanel(figure)['points'] = [];
      },
      /panel "main" has no points/,
    );
  });

  const familyPanel = (curves: unknown[]): Record<string, unknown> => ({
    id: 'gw',
    type: 'curve_family',
    input: { name: 'takeoff_factor', unit: '' },
    output: { name: 'distance', unit: '1000 ft' },
    param: { name: 'gross_weight', unit: '1000 lb' },
    curves,
    axes: { takeoff_factor: { page: 'y', a: -1, b: 400 }, distance: { page: 'x', a: 40, b: 95 } },
  });

  test('a curve family with no curves is a problem', () => {
    only(
      'no-curves',
      (figure) => {
        figure['panels'] = [familyPanel([])];
      },
      /panel "gw" has no curves/,
    );
  });

  test('a curve with no points is a problem naming the curve', () => {
    only(
      'curve-no-points',
      (figure) => {
        figure['panels'] = [
          familyPanel([
            {
              param: 20,
              points: [
                [1, 2],
                [2, 3],
              ],
            },
            { param: 22, points: [] },
          ]),
        ];
      },
      /panel "gw" curve 22 has no points/,
    );
  });

  const guidelinePanel = (families: Record<string, unknown>): Record<string, unknown> => ({
    id: 'slope',
    type: 'guideline_panel',
    input: { name: 'slope', unit: '%' },
    output: { name: 'distance', unit: '1000 ft' },
    baseline: 0,
    families,
    axes: { slope: { page: 'x', a: 20, b: 300 }, distance: { page: 'x', a: 40, b: 95 } },
  });
  const line = (output: number): number[][] => [
    [0, output],
    [2, output + 0.2],
  ];

  test('a guideline panel with ascending magnitudes is clean', () => {
    const problems = checkDataset(
      editedDataset('guideline-ok', (figure) => {
        figure['panels'] = [guidelinePanel({ uphill: [line(1), line(2)], downhill: [line(1)] })];
      }),
    );
    assert.deepEqual(problems, []);
  });

  test('a guideline param below 0 is a problem (params are magnitudes, R8)', () => {
    only(
      'guideline-negative',
      (figure) => {
        figure['panels'] = [
          guidelinePanel({
            uphill: [line(1)],
            downhill: [
              [
                [-2, 1.2],
                [0, 1],
              ],
            ],
          }),
        ];
      },
      /panel "slope" family "downhill" line 0 has a negative param/,
    );
  });

  test('a guideline param below 0 within the edge tolerance is calibration noise, not a sign (R1)', () => {
    const problems = checkDataset(
      editedDataset('guideline-noise', (figure) => {
        figure['panels'] = [
          guidelinePanel({
            uphill: [line(1)],
            downhill: [
              [
                [-0.0002, 1.2],
                [2, 1],
              ],
            ],
          }),
        ];
      }),
    );
    assert.deepEqual(problems, []);
  });

  test('a guideline panel with no families is a problem', () => {
    only(
      'guideline-no-families',
      (figure) => {
        figure['panels'] = [guidelinePanel({})];
      },
      /panel "slope" has no families/,
    );
  });

  test('a guideline family with no lines is a problem naming the family', () => {
    only(
      'guideline-no-lines',
      (figure) => {
        figure['panels'] = [guidelinePanel({ uphill: [line(1)], downhill: [] })];
      },
      /panel "slope" family "downhill" has no lines/,
    );
  });

  test('a guideline line with no points is a problem naming the line', () => {
    only(
      'guideline-empty-line',
      (figure) => {
        figure['panels'] = [guidelinePanel({ uphill: [line(1), []] })];
      },
      /panel "slope" family "uphill" line 1 has no points/,
    );
  });

  const tablePanel = (names: string[], rows: unknown[][]): Record<string, unknown> => ({
    id: 'stores',
    type: 'table',
    columns: names.map((name) => ({ name, unit: '' })),
    rows,
  });

  test('a table with no rows is a problem', () => {
    only(
      'table-no-rows',
      (figure) => {
        figure['panels'] = [tablePanel(['store', 'drag_index'], [])];
      },
      /panel "stores" has no rows/,
    );
  });

  test('a table with a column name twice is a problem naming the column', () => {
    only(
      'table-duplicate-column',
      (figure) => {
        figure['panels'] = [tablePanel(['store', 'drag_index', 'store'], [['AIM-9', 0, 'x']])];
      },
      /panel "stores" has column "store" more than once/,
    );
  });
});

describe('quantity names across the extracted figures (TOLD 1.7 ruling 3)', () => {
  const figures: FigureFile[] = readdirSync(DATASET_DIR)
    .filter((f) => f.endsWith('.json') && f !== 'manifest.json')
    .sort()
    .map((f) => loadFigure(f.slice(0, -'.json'.length)));

  test('quantity names have one unit across every figure', () => {
    const units = new Map<string, Map<string, Set<string>>>();
    for (const figure of figures) {
      for (const panel of figure.panels) {
        const quantities = panelQuantities(panel);
        for (const axis of Object.keys('axes' in panel ? panel.axes : {})) {
          assert.ok(
            quantities.some((q) => q.name === axis),
            `${figure.id} panel "${panel.id}" axis "${axis}" names no quantity of the panel`,
          );
        }
        for (const { name, unit } of quantities) {
          const byUnit = units.get(name) ?? new Map<string, Set<string>>();
          units.set(name, byUnit);
          const files = byUnit.get(unit) ?? new Set<string>();
          byUnit.set(unit, files);
          files.add(figure.id);
        }
      }
    }
    const conflicts = [...units]
      .filter(([, byUnit]) => byUnit.size > 1)
      .map(
        ([name, byUnit]) =>
          `${name}: ${[...byUnit].map(([unit, files]) => `${JSON.stringify(unit)} (${[...files].join(', ')})`).join(' / ')}`,
      );
    assert.deepEqual(conflicts, [], conflicts.join('\n'));
  });

  test('the renamed quantities', () => {
    const named = (id: string, name: string): Quantity[] =>
      loadFigure(id)
        .panels.flatMap(panelQuantities)
        .filter((q) => q.name === name);
    assert.deepEqual(named('B7-2.sh1', 'altitude'), []);
    assert.ok(named('B7-2.sh1', 'pressure_altitude').every((q) => q.unit === 'ft'));
    assert.ok(named('B7-2.sh1', 'pressure_altitude').length > 0);
    for (const id of ['B2-5.sh1', 'B2-5.sh2', 'B2-5.sh3', 'B2-6.sh1', 'B2-6.sh2', 'B2-6.sh3']) {
      const speeds = named(id, 'refusal_speed');
      assert.ok(speeds.length > 0, id);
      assert.ok(
        speeds.every((q) => q.unit === 'KIAS'),
        `${id} refusal_speed is ${JSON.stringify(speeds)}`,
      );
    }
    const temperature = named('B2-1', 'temperature');
    assert.ok(temperature.length > 0);
    assert.ok(
      temperature.every((q) => q.unit === '°C'),
      JSON.stringify(temperature),
    );
  });
});

test('types:check finds the committed types.ts up to date', () => {
  const run = spawnSync(process.execPath, ['scripts/gen-types.ts', '--check'], { cwd: perfDir, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});
