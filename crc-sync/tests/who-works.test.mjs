// Who works a Position (src/flight-runtime/who-works.js): a human before the automatic controller, wherever a human can
// answer today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createWhoWorks, AUTOMATIC_ROLES } = require('../src/flight-runtime/who-works.js');
const { ROLES } = require('../src/facility/roles.js');

const ROLE_OF = { CENTER_A: ROLES.CTR, CENTER_B: ROLES.CTR, APP: ROLES.AP, TWR: ROLES.LC };

/** `staffed` what staffing.js answers (signed on, covered, a lost connection in its grace), `cover` approach-cover.js's. */
const kit = ({ staffed = [], cover = {}, graceOver = true } = {}) => createWhoWorks({ staffed: (p) => staffed.includes(p),
  coverOf: (p) => cover[p] ?? [], roleOf: (p) => ROLE_OF[p] ?? null, startGraceOver: () => graceOver });

test('who works: signed on, covered, a lost connection in its grace, or an empty approach under a human Center: HUMAN', () => {
  assert.equal(kit({ staffed: ['CENTER_A'] })('CENTER_A'), 'HUMAN');
  assert.equal(kit({ staffed: ['TWR'] })('TWR'), 'HUMAN');
  assert.equal(kit({ staffed: ['CENTER_A'], cover: { APP: ['CENTER_A'] } })('APP'), 'HUMAN');
  assert.equal(kit({ staffed: ['CENTER_A'], graceOver: false })('CENTER_A'), 'HUMAN', 'also right after a restart');
});

test('who works: nobody there and an automatic role: AUTOMATIC, but not before the grace after a restart; other roles: NOBODY', () => {
  const who = kit({ staffed: ['CENTER_A'], cover: { APP: ['CENTER_B'] } });
  assert.deepStrictEqual(AUTOMATIC_ROLES, [ROLES.CTR]);
  assert.equal(who('CENTER_B'), 'AUTOMATIC');
  assert.equal(who('TWR'), 'NOBODY');
  assert.equal(who('APP'), 'NOBODY', 'an empty approach under an empty Center');
  assert.equal(who('NOWHERE'), 'NOBODY');
  assert.equal(kit({ graceOver: false })('CENTER_B'), 'NOBODY');
});
