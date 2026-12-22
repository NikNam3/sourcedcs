'use strict';
/* The DD1801 form's past-departure check (public/js/form1801-past.js, DES-V26 section 3.2): a plan whose DOF and
   departure time are already past at submit is warned about before it is filed, since crc-sync never posts it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { fpl1801PastDeparture } = require('../public/js/form1801-past.js');

const NOW = Date.UTC(2026, 11, 3, 19, 0);

test('DOF today and a time already gone is past, named as the plan files it', () => {
  assert.equal(fpl1801PastDeparture('DOF/261203', '1830', NOW), 'DOF/261203 1830Z');
  assert.equal(fpl1801PastDeparture('RMK/X DOF/261202 ORGN/Y', '2300', NOW), 'DOF/261202 2300Z');
});

test('DOF today and a later time, or a later DOF, is not past', () => {
  assert.equal(fpl1801PastDeparture('DOF/261203', '1900', NOW), null);
  assert.equal(fpl1801PastDeparture('DOF/261203', '1930', NOW), null);
  assert.equal(fpl1801PastDeparture('DOF/261204', '0600', NOW), null);
});

test('no DOF, or no time of day, is never past (crc-sync takes the next occurrence)', () => {
  assert.equal(fpl1801PastDeparture('0', '1830', NOW), null);
  assert.equal(fpl1801PastDeparture('', '1830', NOW), null);
  assert.equal(fpl1801PastDeparture('DOF/261203', '25xx', NOW), null);
  assert.equal(fpl1801PastDeparture('DOF/261203', '', NOW), null);
});
