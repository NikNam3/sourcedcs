// The receiving Position comes from configuration (docs/adr/0172 §3, docs/wip/DES-ROLES.md §4.2, §8b,
// docs/wip/ROLES-PLAN-S2.md Task 2): a rule names the receiving role, receiverFor answers the one Position with it or the
// facility file's `receivers`, and start-up refuses a file where a role some rule transfers to has several Positions and
// a sender with no entry. Never the first one found.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES } from './helpers/with-paths.mjs';

const require = createRequire(import.meta.url);
const { createFacilityConfig } = require('../src/efsp/facility-config.js');
const { createFacilityDirectory } = require('../src/efsp/facility-directory.js');
const { validateFacilityConfig } = require('../src/efsp/facility-schema.js');
const { ROLES, FILE_ROLES } = require('../src/efsp/authority/roles.js');
const { TRANSFERS } = require('../src/efsp/authority/transfers.js');
const authority = require('../src/efsp/authority/index.js');

const SHIPPED_CARRIER = JSON.parse(fs.readFileSync(new URL('../config/efsp-facility-carrier.json', import.meta.url), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

/** A Facility only in the facility directory with two Positions of role GC. */
function twogc(receivers) {
  const roles = { T2_OPS: 'OPS', T2_CD: 'CD', T2_GC1: 'GC', T2_GC2: 'GC', T2_LC: 'LC' };
  const ids = Object.keys(roles);
  const config = {
    facility: 'TWOGC', displayOrder: 6, positions: ids,
    positionClasses: { T2_OPS: 'BASOPS', T2_CD: 'MILITARY_ATC', T2_GC1: 'MILITARY_ATC', T2_GC2: 'MILITARY_ATC', T2_LC: 'MILITARY_ATC' },
    positionRoles: roles, positionLetters: {}, consolidation: {}, handBack: {},
    positionRadars: Object.fromEntries(ids.map(id => [id, []])), hiddenBlocks: {},
    bays: Object.fromEntries(ids.map(id => [id, [{ bayId: `${id.toLowerCase()}-bay`, rackIds: ['r1'] }]])),
    dataOnly: false, standingReleases: [], aitAuthorized: false,
  };
  if (receivers !== undefined) config.receivers = receivers;
  return config;
}

/** A facility config built from the shipped files plus `files` ({ name: config }) in a fresh facility directory. */
function load(files = {}) {
  const paths = withPaths('efsp-receivers-', FACILITIES);
  fs.mkdirSync(paths.file('facilities'), { recursive: true });
  for (const [name, config] of Object.entries(files)) {
    fs.writeFileSync(path.join(paths.file('facilities'), `efsp-facility-${name}.json`), JSON.stringify(config));
  }
  return createFacilityConfig({ env: paths.env });
}

const shipped = load();

test('shipped: one Position of the role, the carrier lanes by rotation, none at CENTER', () => {
  assert.deepEqual(shipped.receiverFor('INCIRLIK', 'OPS', ROLES.CD), { positionId: 'CD' });
  assert.deepEqual(shipped.receiverFor('CARRIER', 'CV_MARSHAL', ROLES.CV_APP), { alternate: ['CV_APP1', 'CV_APP2'] });
  assert.equal(shipped.receiverFor('CENTER', 'CTR', ROLES.LC), null);
  assert.deepEqual(shipped.feedOrder('CARRIER', ROLES.CV_APP), ['CV_APP1', 'CV_APP2']);
  assert.equal(shipped.feedOrder('INCIRLIK', ROLES.GC), null);
});

test('receiverFor never searches another Facility', () => {
  assert.equal(shipped.receiverFor('CENTER', 'CTR', ROLES.GC), null, 'Incirlik has a GC; CENTER does not');
  assert.equal(shipped.receiverFor('NOPE', 'OPS', ROLES.CD), null);
});

test('TWOGC without receivers stops start-up, naming the file, the sender, the role and receivers', () => {
  assert.throws(() => load({ twogc: twogc() }), (e) => {
    assert.match(e.message, /efsp-facility-twogc\.json/);
    assert.match(e.message, /T2_CD/);
    assert.match(e.message, /role GC/);
    assert.match(e.message, /receivers\.T2_CD\.GC/);
    return true;
  });
});

test('TWOGC with only CD named stops start-up at LC (LANDED -> GC is LC\'s)', () => {
  assert.throws(() => load({ twogc: twogc({ T2_CD: { GC: 'T2_GC2' } }) }), (e) => {
    assert.match(e.message, /T2_LC/);
    assert.match(e.message, /ARRIVAL LANDED/);
    assert.match(e.message, /receivers\.T2_LC\.GC/);
    return true;
  });
});

test('TWOGC with both senders named loads; one id resolves, a list is the controller\'s pick', () => {
  const one = load({ twogc: twogc({ T2_CD: { GC: 'T2_GC2' }, T2_LC: { GC: 'T2_GC1' } }) });
  assert.deepEqual(one.receiverFor('TWOGC', 'T2_CD', ROLES.GC), { positionId: 'T2_GC2' });
  assert.deepEqual(one.receiverFor('TWOGC', 'T2_LC', ROLES.GC), { positionId: 'T2_GC1' });
  assert.deepEqual(one.receiverFor('TWOGC', 'T2_GC1', ROLES.LC), { positionId: 'T2_LC' }, 'one LC: no entry needed');
  assert.equal(one.receiverFor('TWOGC', 'T2_OPS', ROLES.GC), null, 'several GC and no entry: null, never the first');
  const pick = load({ twogc: twogc({ T2_CD: { GC: ['T2_GC1', 'T2_GC2'] }, T2_LC: { GC: ['T2_GC1', 'T2_GC2'] } }) });
  assert.deepEqual(pick.receiverFor('TWOGC', 'T2_CD', ROLES.GC), { choices: ['T2_GC1', 'T2_GC2'] });
});

test('an "alternate" on a transfer that is not ordered stops start-up', () => {
  const alternate = { alternate: ['T2_GC1', 'T2_GC2'] };
  assert.throws(() => load({ twogc: twogc({ T2_CD: { GC: alternate }, T2_LC: { GC: 'T2_GC1' } }) }), /receivers\.T2_CD\.GC is an "alternate" rotation/);
  // ... and one no transfer reads at all
  assert.throws(() => load({ twogc: twogc({ T2_CD: { GC: 'T2_GC1' }, T2_LC: { GC: 'T2_GC1' }, T2_OPS: { GC: alternate } }) }), /receivers\.T2_OPS\.GC is an "alternate" rotation/);
});

test('the schema refuses a malformed receivers key', () => {
  const refused = (receivers, pattern) => {
    const check = validateFacilityConfig(twogc(receivers));
    assert.equal(check.ok, false, JSON.stringify(receivers));
    assert.match(check.detail, pattern);
  };
  refused([], /receivers must be an object/);
  refused({ NOPE: { GC: 'T2_GC1' } }, /unknown sender NOPE/);
  refused({ T2_CD: { NOT_A_ROLE: 'T2_GC1' } }, /"NOT_A_ROLE", not a role/);
  refused({ T2_CD: { GC: 'T2_LC' } }, /names T2_LC, whose role is LC, not GC/);
  refused({ T2_CD: { GC: 'GC' } }, /names GC, which is not a Position of this file/);
  refused({ T2_CD: { GC: [] } }, /non-empty list/);
  refused({ T2_CD: { GC: ['T2_GC1', 'T2_GC1'] } }, /twice/);
  refused({ T2_CD: { GC: { alternate: ['T2_GC1'] } } }, /at least two distinct/);
  refused({ T2_CD: { GC: { alternate: ['T2_GC1', 'T2_GC2'], first: 'T2_GC1' } } }, /unknown key "first"/);
  refused({ T2_CD: { GC: 3 } }, /must be a Position id/);
  assert.deepEqual(validateFacilityConfig(twogc({ T2_CD: { GC: 'T2_GC1' } })), { ok: true });
});

test('the carrier file without receivers stops start-up (two CV_APP, an ordered transfer)', () => {
  const bare = clone(SHIPPED_CARRIER);
  delete bare.receivers;
  assert.throws(() => load({ carrier: bare }), /efsp-facility-carrier\.json: CV_MARSHAL \(role CV_MARSHAL\) hands TO_APPROACH to role CV_APP.*receivers\.CV_MARSHAL\.CV_APP/);
  const listed = clone(SHIPPED_CARRIER);
  listed.receivers = { CV_MARSHAL: { CV_APP: ['CV_APP1', 'CV_APP2'] } };
  assert.throws(() => load({ carrier: listed }), /receivers\.CV_MARSHAL\.CV_APP must be \{ "alternate": \[\.\.\.\] \}/);
});

test('two Marshals feeding the lanes in different orders stop start-up', () => {
  const two = clone(SHIPPED_CARRIER);
  two.positions.push('CV_MARSHAL2');
  two.positionClasses.CV_MARSHAL2 = 'MILITARY_ATC';
  two.positionRoles.CV_MARSHAL2 = 'CV_MARSHAL';
  two.positionRadars.CV_MARSHAL2 = [];
  two.receivers.CV_MARSHAL2 = { CV_APP: { alternate: ['CV_APP2', 'CV_APP1'] } };
  // the lanes now send to two Marshals too (RETURN_TO_STACK), and PriFly (LAUNCH_TO_MARSHAL), and CV_DEP
  for (const p of ['CV_APP1', 'CV_APP2', 'CV_PRIFLY', 'CV_DEP']) two.receivers[p] = { CV_MARSHAL: 'CV_MARSHAL' };
  assert.throws(() => load({ carrier: two }), /receivers\.CV_MARSHAL2\.CV_APP\.alternate \["CV_APP2","CV_APP1"\] differs from receivers\.CV_MARSHAL\.CV_APP\.alternate/);
  two.receivers.CV_MARSHAL2.CV_APP.alternate = ['CV_APP1', 'CV_APP2'];
  const same = load({ carrier: two });
  assert.deepEqual(same.feedOrder('CARRIER', ROLES.CV_APP), ['CV_APP1', 'CV_APP2']);
});

test('setFacilityConfig refuses a change that would stop the next start-up', () => {
  const live = load();
  const bare = live.getFacilityConfig('CARRIER');
  delete bare.receivers;
  const result = live.setFacilityConfig(bare, 'CARRIER');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'VALIDATION_ERROR');
  assert.match(result.detail, /CV_MARSHAL.*CV_APP.*receivers\.CV_MARSHAL\.CV_APP/);
  assert.deepEqual(live.receiverFor('CARRIER', 'CV_MARSHAL', ROLES.CV_APP), { alternate: ['CV_APP1', 'CV_APP2'] }, 'the live copy is unchanged');
});

test('TRANSFERS lists every transfer the rules make', () => {
  const nla = (source, from, to) => ({ source, from, to, via: 'NLA', ordered: false });
  const carrier = (source, from, to, ordered = false) => ({ source, from, to, via: 'CARRIER', ordered });
  assert.deepEqual(TRANSFERS.map(t => ({ ...t, from: [...t.from] })), [
    nla('DEPARTURE PROPOSED', ['OPS'], 'CD'),
    nla('DEPARTURE CLEARED', ['CD'], 'GC'),
    nla('DEPARTURE HELD', ['CD'], 'GC'), // GC's own HELD stays with it: no transfer
    nla('DEPARTURE TAXI', ['GC'], 'LC'),
    nla('DEPARTURE DEPARTED', ['LC'], 'AP'),
    nla('ARRIVAL INBOUND', ['AP', 'CTR'], 'LC'),
    nla('ARRIVAL LANDED', ['LC'], 'GC'),
    nla('CV_LAUNCH ON_DECK', ['CV_PRIFLY'], 'CV_DEP'),
    nla('CV_RECOVERY STACK', ['CV_MARSHAL'], 'CV_PRIFLY'),
    nla('CV_RECOVERY BULLSEYE', ['CV_APP'], 'CV_PRIFLY'),
    nla('CV_RECOVERY CV_PATTERN', ['CV_APP'], 'CV_PRIFLY'),
    nla('FINAL ON_FINAL', ['PAR'], 'GC'),
    nla('FINAL BOLTER_WAVEOFF', ['PAR'], 'AP'),
    carrier('LAUNCH_TO_DEPARTURE', ['CV_PRIFLY'], 'CV_DEP'),
    carrier('LAUNCH_TO_MARSHAL', ['CV_PRIFLY'], 'CV_MARSHAL'),
    carrier('DEPARTURE_TO_MARSHAL', ['CV_DEP'], 'CV_MARSHAL'),
    carrier('TO_APPROACH', ['CV_MARSHAL'], 'CV_APP', true),
    carrier('CASE_I_TO_PRIFLY', ['CV_MARSHAL'], 'CV_PRIFLY'),
    carrier('TRAPPED', ['CV_APP'], 'CV_PRIFLY'),
    carrier('RETURN_TO_STACK', ['CV_APP'], 'CV_MARSHAL'), // the Marshal's own stays with him; ABORT_TO_STACK is his alone
    { source: 'PAR_HANDOFF', from: ['AP'], to: 'PAR', via: 'FINAL', ordered: false },
    { source: 'TOFI answer', from: ['AIC'], to: 'TAC_C2', via: 'TOFI_ANSWER', ordered: false },
  ]);
  assert.ok(Object.isFrozen(TRANSFERS) && TRANSFERS.every(Object.isFrozen));
});

test('every transfersTo names a live state of its strip type and a file role (the registry checks it at load)', () => {
  for (const name of authority.stripTypeNames()) {
    const f = authority.stripTypeFamily(name);
    for (const [s, r] of Object.entries(f.transfersTo || {})) {
      assert.ok(f.states.includes(s) && s !== 'DROPPED', `${name}.${s}`);
      assert.ok(FILE_ROLES.includes(r), `${name}.${s}: ${r}`);
    }
  }
});

test('there is no singular positionWithRole, on the directory or the facility config', () => {
  assert.equal('positionWithRole' in shipped, false);
  assert.equal('positionWithRole' in createFacilityDirectory(new Map()), false);
});
