'use strict';

/* A Center controller for the try-out, over the real wire: it makes the arrivals, offers each to approach as soon as the
   airspace ahead allows it, and takes what is offered to it. */

const { createRequire } = require('module');
const { randomUUID } = require('crypto');
const path = require('path');
const { fakeToken } = require('../../helpers/app');

const syncRequire = createRequire(path.join(__dirname, '..', '..', '..', '..', 'crc-sync', 'package.json'));
const WebSocket = syncRequire('ws');
const { WIRE_PROTOCOL } = require('../../../../crc-sync/src/wire-protocol.js');

const HAT = 'LTAA15L';
const FACILITY = 'ANKARA';
const OFFER = 'HO AP';
const ANSWER_MS = 3000;
const CALL_IN_TRIES = 100;
const OPEN = ['OPEN', 'STANDING_BY'];

async function startCenter(base) {
  const res = await fetch(`${base}/api/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${fakeToken('ANKARA', 86400)}` } });
  if (!res.ok) throw new Error(`Center got no ticket: ${res.status}`);
  const { ticket } = await res.json();
  const ws = new WebSocket(`${base.replace('http', 'ws')}/feed?ticket=${ticket}&protocol=${WIRE_PROTOCOL}&client=try-out`);
  const waiting = new Map(); // clientMutationId -> resolve
  const answered = new Set();
  const records = new Map();

  function ask(type, body) {
    const clientMutationId = randomUUID();
    ws.send(JSON.stringify({ version: 1, type, clientMutationId, hat: HAT, ...body }));
    return new Promise((resolve) => waiting.set(clientMutationId, resolve));
  }

  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const wordsFor = async (subjectId) => ((await ask('flight-suggest', { subjectId })).parts?.[0].words ?? []).map(w => w.text);

  /** A typed line on the flight as it is now; done when the change of `fact` is back. */
  async function enter(callsign, text, fact) {
    const { id, facts } = records.get(callsign);
    const read = Object.fromEntries(Object.entries(facts).map(([name, f]) => [name, f.version]));
    const ack = await ask('flight-entry', { subjectId: id, text, basedOn: { facts: read, relations: {} } });
    if (!ack.ok) { console.error(`Center: ${callsign} ${text}: ${JSON.stringify(ack.refusal)}`); return; }
    while (records.get(callsign).facts[fact].version === read[fact]) await pause(50);
  }

  /** Accepts an offer, then takes the call-in. */
  async function accept(request) {
    await pause(ANSWER_MS);
    await ask('flight-answer', { requestId: request.id, answer: 'grant' });
    for (let i = 0; i < CALL_IN_TRIES; i++) {
      await pause(ANSWER_MS);
      const r = [...records.values()].find(x => x.id === request.subjectId);
      if (r && (await wordsFor(r.id)).includes('CI')) { await enter(r.callsign, 'CI', 'frequency'); return; }
    }
  }

  function takeOffers(requests) {
    for (const r of requests) {
      if (r.to !== HAT || !OPEN.includes(r.state) || answered.has(r.id)) continue;
      answered.add(r.id);
      accept(r);
    }
  }

  ws.on('message', (data) => {
    const m = JSON.parse(data);
    if (m.clientMutationId && waiting.has(m.clientMutationId)) { waiting.get(m.clientMutationId)(m); waiting.delete(m.clientMutationId); }
    if (m.type !== 'flight-snapshot' && m.type !== 'flight-delta') return;
    for (const r of m.records?.updated ?? m.records ?? []) records.set(r.callsign, r);
    takeOffers(m.requests?.updated ?? m.requests ?? []);
  });
  ws.on('error', (e) => console.error(`Center: ${e.message}`));
  await new Promise((resolve) => ws.once('open', resolve));
  ws.send(JSON.stringify({ version: 1, type: 'efsp-set-positions', facilityId: FACILITY, signedOn: [HAT] }));

  return {
    /** Makes the arrival's strip and gives it to approach. */
    async sendIn({ callsign, type, altFt }) {
      const made = await ask('flight-create', { callsign, rules: 'IFR', airborne: true, aircraft: { type } });
      if (!made.ok) throw new Error(`Center could not make ${callsign}: ${JSON.stringify(made.refusal)}`);
      while (!records.has(callsign)) await pause(100);
      await enter(callsign, 'C VIA DAN', 'clearance');
      await enter(callsign, 'C LTAG', 'clearance');
      await enter(callsign, String(altFt / 100), 'vertical');
      while (!(await wordsFor(records.get(callsign).id)).includes(OFFER)) await pause(2000);
      await enter(callsign, 'AP', 'frequency');
    },
    stop: () => ws.close(),
  };
}

module.exports = { startCenter };
