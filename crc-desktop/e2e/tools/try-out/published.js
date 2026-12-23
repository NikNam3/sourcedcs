'use strict';

/* What `npm run try-out -- --data <directory>` puts into the try-out's SOT in place of the invented charts: the files tools/aip_charts/read.py
   made (charts.json, navaids.json, areas.json), through the SOT's own import tools. */

const { execFileSync } = require('child_process');
const path = require('path');
const { SOT_ADMIN_KEY, sotPort } = require('../../helpers/harness-env');

const SOT = path.join(__dirname, '..', '..', '..', '..', 'sot');
const TOOLS = [['import-charts.ts', 'charts.json'], ['import-points.ts', 'navaids.json'], ['import-outlines.ts', '--file', 'areas.json']];

exports.importPublished = (directory, syncPort) => {
  const env = { ...process.env, SOT_URL: `http://127.0.0.1:${sotPort(syncPort)}`, SOT_KEY_ADMIN: SOT_ADMIN_KEY, SOT_ACTOR_NAME: 'TRY-OUT' };
  for (const [tool, ...args] of TOOLS) {
    const file = path.resolve(directory, args.pop());
    execFileSync(process.execPath, [`tools/${tool}`, ...args, file, '--go'], { cwd: SOT, env, stdio: ['ignore', 'ignore', 'inherit'] });
  }
};
