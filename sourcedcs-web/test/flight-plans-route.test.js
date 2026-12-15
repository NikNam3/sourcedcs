'use strict';
/* The DD175 plans and their settings. Who may do what: fp-access.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, tokens, until } = require('./helpers/boot');

const CONFIG = { controllerSquadron: 'CTRL', notifyChannelId: '55' };
const FILING = { date: '2026-01-01', callSign: 'VIPER11', aircraftDesig: 'F-16C', legs: [{ departure: 'LTAGX', destination: 'OLBA', extra: 1 }], notamsChecked: 1 };
const start = (files, env) => boot({
  routers: ['flight-plans'], files: { 'flight-plans-config.json': CONFIG, ...files }, env,
});

test('settings: public without the channel, which only an admin sees', async () => {
  const h = await start({ 'discord-roles.json': { _comment: 'x', A: { squadron: '102' }, B: { squadron: '101' }, C: { squadron: '102' }, D: { role: 'Pilot' } } });
  try {
    const open = { controllerSquadron: 'CTRL', availableSquadrons: ['101', '102'], isController: false };
    assert.deepEqual((await h.call('GET', '/flight-plans/config')).body, open);
    assert.deepEqual((await h.call('GET', '/flight-plans/config', tokens.member)).body, open);
    assert.deepEqual((await h.call('GET', '/flight-plans/config', tokens.admin)).body, { ...open, notifyChannelId: '55' });
  } finally { h.stop(); }
});

test('settings: without a file nobody is a controller', async () => {
  const h = await boot({ routers: ['flight-plans'] });
  try {
    assert.deepEqual((await h.call('GET', '/flight-plans/config', tokens.admin)).body,
      { controllerSquadron: '', availableSquadrons: [], isController: false, notifyChannelId: '' });
  } finally { h.stop(); }
});

test('settings: an admin sets them, and the channel keeps only its digits', async () => {
  const h = await start();
  try {
    const r = await h.call('PUT', '/flight-plans/config', tokens.admin, { controllerSquadron: ' 101 ', notifyChannelId: '<#12 34>' });
    assert.deepEqual(r.body, { controllerSquadron: '101', notifyChannelId: '1234' });
    const read = (await h.call('GET', '/flight-plans/config', tokens.admin)).body;
    assert.deepEqual([read.controllerSquadron, read.notifyChannelId], ['101', '1234']);
    assert.equal((await h.call('PUT', '/flight-plans/config', tokens.member, {})).status, 403);
  } finally { h.stop(); }
});

test('a plan is filed with its id, its owner and empty base ops', async () => {
  const h = await start({ 'flight-plans.json': [{ id: 4, submittedBy: { sub: 'u-x', name: 'X' } }] });
  try {
    const r = await h.call('POST', '/flight-plans', tokens.member, FILING);
    assert.equal(r.status, 201);
    assert.deepEqual([r.body.id, r.body.status, r.body.submittedBy, r.body.notamsChecked], [5, 'submitted', { sub: 'u-member', name: 'Member' }, true]);
    assert.deepEqual(r.body.baseOps, { approvalSignature: '', actualDepartureTime: '', crewListAttached: false, approvedAt: null });
    assert.deepEqual(r.body.legs, [{ flightRules: '', trueAirspeed: '', departure: 'LTAG', departureTime: '', altitude: '', route: '', destination: 'OLBA', ete: '' }]);
    assert.ok(!isNaN(Date.parse(r.body.submittedAt)));
    assert.deepEqual((await h.call('GET', '/flight-plans', tokens.member)).body, [r.body]);
  } finally { h.stop(); }
});

test('a plan without callsign or legs, or with 21 legs, is 400', async () => {
  const h = await start();
  try {
    const bad = async (over) => { const r = await h.call('POST', '/flight-plans', tokens.member, { ...FILING, ...over }); return [r.status, r.body.error]; };
    assert.deepEqual(await bad({ callSign: ' ' }), [400, 'date, callSign, and aircraftDesig are required']);
    assert.deepEqual(await bad({ legs: [] }), [400, 'At least one route leg is required']);
    assert.deepEqual(await bad({ legs: new Array(21).fill({}) }), [400, 'Too many legs (max 20)']);
    assert.deepEqual((await h.call('GET', '/flight-plans', tokens.member)).body, []);
  } finally { h.stop(); }
});

test('base ops: a signature approves the plan, none leaves it as it is', async () => {
  const h = await start();
  try {
    await h.call('POST', '/flight-plans', tokens.member, FILING);
    const patch = (id, body) => h.call('PATCH', '/flight-plans/' + id + '/baseops', tokens.admin, body);
    const noted = (await patch(1, { actualDepartureTime: '12345', crewListAttached: 'yes' })).body;
    assert.deepEqual([noted.status, noted.baseOps.actualDepartureTime, noted.baseOps.crewListAttached, noted.baseOps.approvalSignature], ['submitted', '1234', true, '']);
    const signed = (await patch(1, { approvalSignature: 'ABC' })).body;
    assert.deepEqual([signed.status, signed.baseOps.approvalSignature, signed.baseOps.actualDepartureTime], ['approved', 'ABC', '']);
    assert.ok(!isNaN(Date.parse(signed.baseOps.approvedAt)));
    assert.deepEqual((await h.call('GET', '/flight-plans', tokens.admin)).body, [signed]);
    const unknown = await patch(9, {});
    assert.deepEqual([unknown.status, unknown.body.error], [404, 'Flight plan not found']);
  } finally { h.stop(); }
});

test('the owner deletes their plan; an unknown one is 404, another\'s 403', async () => {
  const h = await start();
  try {
    await h.call('POST', '/flight-plans', tokens.member, FILING);
    const other = await h.call('DELETE', '/flight-plans/1', tokens.member2);
    assert.deepEqual([other.status, other.body.error], [403, 'You can only delete your own flight plans']);
    assert.deepEqual((await h.call('DELETE', '/flight-plans/1', tokens.member)).body, { ok: true });
    const gone = await h.call('DELETE', '/flight-plans/1', tokens.member);
    assert.deepEqual([gone.status, gone.body.error], [404, 'Flight plan not found']);
  } finally { h.stop(); }
});

test('a filed plan is posted to the channel; a failing post changes nothing', async () => {
  const h = await start({}, { DISCORD_BOT_TOKEN: 't' });
  try {
    const posts = [];
    h.req('discord-client').discordPost = async (path, body) => { posts.push([path, body.embeds[0].title]); throw new Error('down'); };
    assert.equal((await h.call('POST', '/flight-plans', tokens.member, FILING)).status, 201);
    await until(() => posts.length, 'the Discord post');
    assert.deepEqual(posts, [['/channels/55/messages', '✈️ Flight Plan FP-1 — VIPER11']]);
    assert.equal((await h.call('GET', '/flight-plans', tokens.member)).body.length, 1);
  } finally { h.stop(); }
});
