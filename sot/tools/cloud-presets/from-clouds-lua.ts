// Converts DCS's Config/Effects/clouds.lua into the weather.cloud-presets records (convert.ts), as the JSON that
// import-cloud-presets.ts sends. Run by hand on a developer's machine when DCS changes its presets:
//   node tools/cloud-presets/from-clouds-lua.ts <DCS World>/Config/Effects/clouds.lua > tools/cloud-presets/shipped.json
// A preset it cannot read stops it (exit 2, naming each), so a half file is never written.

import { readFileSync } from 'node:fs';

import { convertPresets } from './convert.ts';
import { readLuaAssignment } from './lua-table.ts';

const path = process.argv[2];
if (path === undefined || process.argv.length > 3) {
  console.error('usage: node tools/cloud-presets/from-clouds-lua.ts <clouds.lua> > tools/cloud-presets/shipped.json');
  process.exitCode = 2;
} else {
  const { records, faults } = convertPresets(readLuaAssignment(readFileSync(path, 'utf8'), 'clouds'));
  if (faults.length > 0) {
    console.error([...faults, 'nothing written'].join('\n'));
    process.exitCode = 2;
  } else {
    console.log(JSON.stringify(records, null, 2));
    console.error(`${String(Object.keys(records).length)} presets`);
  }
}
