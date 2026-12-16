// There is one airspace system (docs/wip/DES-AIRSPACE.md §1, §5.3; H297): the parts it replaced stay gone, only src/airspace/ reads the SOT's
// two airspace items, and nothing stores whether an area is hot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..', '..');
const SERVER = path.join(ROOT, 'crc-sync', 'src');
const FOLDER = path.join(SERVER, 'airspace') + path.sep;
const CLIENT = path.join(ROOT, 'crc-desktop', 'app', 'public', 'js');

const filesIn = (dir) => fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter(e => e.isFile() && e.name.endsWith('.js'))
  .map(e => path.join(e.parentPath, e.name));
const rel = (f) => path.relative(ROOT, f);

const GONE_FILES = ['efsp/facility-ranges.js', 'efsp/airspace-store.js', 'efsp/airspace-schema.js', 'efsp/airspace-calendar.js', 'efsp/airspace-log-tail.js', 'efsp/airspace/containment.js',
  'efsp/airspace/jurisdiction.js', 'efsp/authority/airspace.js', 'efsp/wire/families/airspace.js', 'airspace-service.js', '../config/efsp-airspaces.json',
  'flight/relations/airspace-participation.js', 'flight/facts/place/sua-status.js'];
const GONE_CLIENT_FILES = ['airspace-draw.js', 'coords.js', 'drawing-highlight.js', 'panels/efsp/sync-cursor.js', ...['calendar', 'capabilities', 'card', 'detail-views', 'draft', 'editor',
  'geometry-editor', 'geometry-model', 'panel', 'rules', 'state', 'validate', 'views', 'view-state'].map(n => `panels/efsp/airspace-${n}.js`),
  'panels/efsp/jurisdiction-geometry.js', 'panels/efsp/jurisdiction-section.js'];
const GONE_NAMES = /'RANGES'|ROLES\.RANGE|EfspAirspace|efspAirspaces|airspaceStore|AirspaceStore|airspaceParticipation|suaStatus|IN_AREA|efsp-airspace|AirspaceCalendar|AIRSPACE_SERVICE_TOKEN|SOURCEDCS_WEB_PUBLIC_URL|efsp-airspaces\.json/;
const SOT_ITEMS = /bookings\.airspace|airspaces\.all|domain: '(?:bookings|airspaces)'|(?:get|send|subscribe)\('(?:bookings|airspaces)/;
const HOT_STATE = /states\s*[:=][^\n]*'(HOT|COLD)'|state\s*[:=]\s*'(HOT|COLD)'/;

/** What `text` in `file` breaks. */
function broken(file, text) {
  const out = [];
  if (GONE_NAMES.test(text)) out.push(`a name that is gone: ${GONE_NAMES.exec(text)[0]}`);
  if (file.startsWith(SERVER) && !file.startsWith(FOLDER) && SOT_ITEMS.test(text)) out.push(`reads the SOT's airspace: ${SOT_ITEMS.exec(text)[0]}`);
  if (HOT_STATE.test(text)) out.push('stores hot or cold');
  return out;
}

test('the old parts are gone and nobody has a second answer', () => {
  for (const f of GONE_FILES) assert.ok(!fs.existsSync(path.join(SERVER, f)), `${f} is back`);
  for (const f of GONE_CLIENT_FILES) assert.ok(!fs.existsSync(path.join(CLIENT, f)), `${f} is back`);
  const bad = [...filesIn(SERVER), ...filesIn(CLIENT)].flatMap(f => broken(f, fs.readFileSync(f, 'utf8')).map(b => `${rel(f)}: ${b}`));
  assert.deepEqual(bad, []);
});

test('the check sees each of them', () => {
  const at = path.join(SERVER, 'efsp', 'x.js');
  for (const line of ["facilityId: 'RANGES'", 'const airspaceStore = 1;', "fact('suaStatus')", "followCollection({ domain: 'bookings', item: 'airspace' })", "const states = ['HOT', 'COLD'];", "area.state = 'HOT'"]) {
    assert.equal(broken(at, line).length, 1, line);
  }
  assert.deepEqual(broken(path.join(FOLDER, 'bookings.js'), "domain: 'bookings'"), []);
});
