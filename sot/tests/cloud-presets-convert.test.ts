// DCS's clouds.lua as weather.cloud-presets records (tools/cloud-presets/): the Lua reader and the conversion rules.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { convertPresets, coverOf } from '../tools/cloud-presets/convert.ts';
import { readLuaAssignment } from '../tools/cloud-presets/lua-table.ts';

const layer = (altitudeMin: number, altitudeMax: number, coverage: number): string =>
  `{ altitudeMin = ${String(altitudeMin)}, altitudeMax = ${String(altitudeMax)}, tile = 1.0, coverage = ${String(coverage)}, },`;

const FILE = `cloudsTechnique = 0 -- 0 - volumetric

clouds =
{
	presets =
	{
		default = { visibleInGUI = false, readableName = '', precipitationPower = -1.00, layers = { ${layer(938, 2500, 0.5)} } },
		Preset9 =
		{
			visibleInGUI = true,
			readableName = '09 ##'.._('Two Layer Broken/Scattered \\nMETAR: BKN 7.5/10'),
			precipitationPower = -1.00,
			presetAltMin = 420.00, presetAltMax = 2940.00,
			layers = {
				${layer(2520, 3780, 0.527)}
				${layer(6300, 7560, 0.462)}
				${layer(10500, 12180, 0.0)}
			}
		},
		RainyPreset1 = { visibleInGUI = true, readableName = '28 ##'.._('Overcast with Rain \\nMETAR: VIS 3-5KM RA'), precipitationPower = 0.30, presetAltMin = 420.00, presetAltMax = 2940.00, layers = { ${layer(2940, 5880, 0.612)} } },
	}
}

function deepcopy(orig) return orig end
--[[
clouds.presets.clouds02 = deepcopy(clouds.presets.clouds01)
--]]
`;

test('the reader evaluates the localised, joined strings and never reads past the value', () => {
  const clouds = readLuaAssignment(FILE, 'clouds') as { presets: Record<string, { readableName: string }> };
  assert.equal(clouds.presets['Preset9']?.readableName, '09 ##Two Layer Broken/Scattered \nMETAR: BKN 7.5/10');
  assert.equal(readLuaAssignment(FILE, 'cloudsTechnique'), 0);
});

test('the reader refuses what it cannot evaluate, with the line', () => {
  assert.throws(() => readLuaAssignment('clouds = { a = 1 + 2 }', 'clouds'), /line 1: expected "," or "}"/);
  assert.throws(() => readLuaAssignment('clouds = { a = b }', 'clouds'), /line 1: expected a table, number/);
  assert.throws(() => readLuaAssignment('other = 1', 'clouds'), /no line starts with clouds =/);
});

test('a preset is its layers with cloud, offset from the first layer, with the cover from the coverage', () => {
  const { records, faults } = convertPresets(readLuaAssignment(FILE, 'clouds'));
  assert.deepEqual(faults, []);
  assert.deepEqual(Object.keys(records), ['Preset9', 'RainyPreset1'], 'only the ones a mission maker can pick');
  assert.deepEqual(records['Preset9'], {
    layers: [
      { cover: 'BKN', baseOffsetM: 0, thicknessM: 1260 },
      { cover: 'SCT', baseOffsetM: 3780, thicknessM: 1260 },
    ],
    precipitation: 'NONE',
    baseMinM: 420,
    baseMaxM: 2940,
  });
  assert.equal(records['RainyPreset1']?.precipitation, 'RAIN');
  assert.equal(records['RainyPreset1'].visibilityM, 4000);
});

test('the cover cut-offs: FEW below 0.40, SCT below 0.47, BKN below 0.65, else OVC', () => {
  assert.deepEqual([0.01, 0.399, 0.4, 0.469, 0.47, 0.649, 0.65, 1.1].map(coverOf), [
    'FEW',
    'FEW',
    'SCT',
    'SCT',
    'BKN',
    'BKN',
    'OVC',
    'OVC',
  ]);
});

test('a layer with cloud below the first, or a preset with no cloud, is a fault naming it', () => {
  const file = (layers: string): string =>
    `clouds = { presets = { P = { visibleInGUI = true, precipitationPower = -1, layers = { ${layers} } } } }`;
  const below = convertPresets(readLuaAssignment(file(layer(2000, 3000, 0.5) + layer(1000, 1500, 0.5)), 'clouds'));
  assert.match(below.faults[0] ?? '', /P\.layers\[2\] is below the first layer/);
  const empty = convertPresets(readLuaAssignment(file(layer(2000, 3000, 0)), 'clouds'));
  assert.deepEqual(empty.faults, ['P has no layer with any cloud']);
});

test('rain without a visibility in its title has 5,000 m; a preset without its base range is a fault', () => {
  const file = (range: string): string =>
    `clouds = { presets = { P = { visibleInGUI = true, readableName = 'Light', precipitationPower = 0.5, ${range} layers = { ${layer(2000, 3000, 0.5)} } } } }`;
  const read = convertPresets(readLuaAssignment(file('presetAltMin = 840, presetAltMax = 2520,'), 'clouds'));
  assert.equal(read.records['P']?.visibilityM, 5000);
  assert.deepEqual(convertPresets(readLuaAssignment(file(''), 'clouds')).faults, ['P.presetAltMin must be a number']);
});
