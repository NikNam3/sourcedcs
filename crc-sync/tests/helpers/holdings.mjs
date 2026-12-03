// Generated worlds and holdings for the role-rule properties (DES-ROLES §7, H156; ROLES-PLAN-S7 Task P2).
//
// A WORLD is a plain spec (fast-check makes it): the shipped files plus up to 50 fields, each with or without AP, one or
// two GC (`receivers` names both), its departures handed to CTR (no AP, `departureHandoff`) or to its own AP (AP then
// hands to CTR), `consolidation` naming CTR or not; plus 1-3 extra carriers (a hull each, alternate approach lanes) and
// 1-2 extra tactical Facilities. `buildWorld(spec)` writes it, starts one createEfsp and seeds every field's Strips by
// NLA: a departure at CLEARED and one at DEPARTED; an AP field also one HANDED_OFF at AP and its own arrivals, one at
// INBOUND and one at LANDED. A field without AP names CTR in its tower's `arrivalFrom` (the human's ruling of 2026-12-03:
// Center provides approach control there and hands the arrival to the tower), and CTR holds one ARRIVAL at INBOUND for it.
//
// A HOLDING is 1-4 controllers, each Primary at 1-4 Positions of any Facilities, plus Observers (a second sign-on at a
// held Position, efsp-ws.js). Its picks are natural numbers resolved against the world, so fast-check shrinks them.
//
//   const w = buildWorld(spec);       // { efsp, model, ... }
//   signOnHolding(w, holding);        // returns the resolved holding (who is Primary and Observer where)
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { withPaths, FACILITIES, BOARD, MUTATION_LOG, AIRSPACES } from './with-paths.mjs';
import { groundFacility, writeFacility, carrierFacility, tacticalFacility, secondHull, writeCarriers } from './fixture-facilities.mjs';
import { steppedWallClock, NLA_DOUBLE_TAP_MS } from './efsp-scenario.mjs';
import { giveFrequencies } from './frequency-answer.mjs';
import { airspaceFile } from './airspace-file.mjs';

const require = createRequire(import.meta.url);
const { createEfsp } = require('../../src/efsp/index.js');
const { createFacilityConfig } = require('../../src/efsp/facility-config.js');

export const MAX_FIELDS = 50;

// ── the arbitraries ──

/** One field: AP or not, one or two GC, (no AP) a departureHandoff to CTR or none, its top Position's hat offered to CTR or not. */
export const fieldArb = (fc) => fc.record({ ap: fc.boolean(), twoGc: fc.boolean(), handoff: fc.boolean(), consolCtr: fc.boolean() });

/** The world: 1..maxFields fields, 1-3 extra carriers, 1-2 extra tactical Facilities. */
export const worldArb = (fc, { maxFields = MAX_FIELDS } = {}) => fc.record({
  fields: fc.array(fieldArb(fc), { minLength: 1, maxLength: maxFields }),
  carriers: fc.integer({ min: 1, max: 3 }),
  tacticals: fc.integer({ min: 1, max: 2 }),
});

/** The holding: per controller 1-4 picked Positions; 0-3 Observers (a controller's pick of a held Position). */
export const holdingArb = (fc) => fc.record({
  controllers: fc.array(fc.array(fc.nat(), { minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 4 }),
  observers: fc.array(fc.record({ controller: fc.nat(), position: fc.nat() }), { maxLength: 3 }),
});

export const OP_KINDS = ['nla', 'nlaPick', 'propose', 'accept', 'transfer', 'foreign', 'hat', 'setPositions', 'carrier', 'runway', 'notHolding'];
/** One op: its kind and three picks, resolved at run time against the Boards (properties file); a HANDOFF and an NLA press weigh more. */
export const opArb = (fc) => fc.record({ kind: fc.constantFrom(...OP_KINDS, 'propose', 'propose', 'nla', 'nla'), a: fc.nat(), b: fc.nat(), c: fc.nat(), flag: fc.boolean() });

// ── the world's files ──

// a `*-coordination` Bay is the Position's Coordination Bay (bay-kinds.js: `view: 'coordination'`), where a replica is minted
const bay = (prefix, id, impliesState) => ({ bayId: `${prefix.toLowerCase()}-${id}`, rackIds: ['main'], ...(impliesState ? { impliesState } : {}),
  ...(/-coordination$/.test(id) ? { view: 'coordination' } : {}) });
const SHIPPED_INCIRLIK = JSON.parse(fs.readFileSync(new URL('../../config/efsp-facility-incirlik.json', import.meta.url), 'utf8'));

/** Field `k` (1-based) of the spec: Facility FLD<k>, Positions F<k>_OPS, _CD, _GC or _GC1/_GC2, _LC, [_AP]; displayOrder 10 + k. */
export function fieldFacility(k, { ap, twoGc, handoff, consolCtr }) {
  const prefix = `F${k}`;
  const id = (r) => `${prefix}_${r}`;
  const base = groundFacility(prefix, `FLD${k}`, 10 + k);
  const gcs = twoGc ? [id('GC1'), id('GC2')] : [id('GC')];
  const positions = [id('OPS'), id('CD'), ...gcs, id('LC'), ...(ap ? [id('AP')] : [])];
  const roleOf = (p) => (gcs.includes(p) ? 'GC' : p.slice(prefix.length + 1));
  const top = ap ? id('AP') : id('LC');
  const bays = {
    [id('OPS')]: [bay(prefix, 'ops-proposed', 'PROPOSED'), bay(prefix, 'ops-coordination')],
    [id('CD')]: [bay(prefix, 'cd-pending', 'PENDING_CLEARANCE'), bay(prefix, 'cd-cleared', 'CLEARED'), bay(prefix, 'cd-coordination')],
    [id('LC')]: [bay(prefix, 'lc-queue', 'RUNWAY_QUEUE'), bay(prefix, 'lc-airborne', 'DEPARTED'), bay(prefix, 'lc-arrivals', 'HANDED_TO_TOWER'),
      bay(prefix, 'lc-pattern', 'TRAFFIC_PATTERN'), bay(prefix, 'lc-final', 'FINAL'), bay(prefix, 'lc-landed', 'LANDED'), bay(prefix, 'lc-coordination')],
  };
  for (const gc of gcs) {
    const g = gc.slice(prefix.length + 1).toLowerCase();
    bays[gc] = [bay(prefix, `${g}-pushback`, 'READY'), bay(prefix, `${g}-taxi-out`, 'TAXI'), bay(prefix, `${g}-taxi-in`, 'TAXI_IN'), bay(prefix, `${g}-coordination`)];
  }
  if (ap) bays[id('AP')] = [bay(prefix, 'ap-inbound', 'INBOUND'), bay(prefix, 'ap-departures', 'HANDED_OFF'), bay(prefix, 'ap-coordination')];
  // a Bay implying no state at each Position, so a Strip may be handed inside the Facility in any state (TransferStrip)
  for (const p of positions) bays[p].push(bay(prefix, `${p.slice(prefix.length + 1).toLowerCase()}-notes`));
  const consolidation = {
    [id('CD')]: [...gcs, id('LC')],
    ...Object.fromEntries(gcs.map(gc => [gc, [id('LC'), ...gcs.filter(g => g !== gc)]])),
    [id('LC')]: ap ? [id('AP')] : [],
  };
  if (consolCtr) consolidation[top] = [...(consolidation[top] || []), 'CTR'];
  if (!consolidation[id('LC')].length) delete consolidation[id('LC')];
  const rwy = JSON.parse(JSON.stringify(SHIPPED_INCIRLIK.runwayStatus));
  rwy.airportIcao = `X${String(k).padStart(3, '0')}`;
  rwy.runwayChangeAcknowledgers = [id('OPS'), ...(ap ? [id('AP')] : [])];
  rwy.inspectionAuthorityPositionId = id('OPS');
  bays[id('LC')][0].rackIds = Object.values(rwy.runways[0].rackIds);
  return {
    ...base,
    positions,
    positionClasses: Object.fromEntries(positions.map(p => [p, roleOf(p) === 'OPS' ? 'BASOPS' : 'MILITARY_ATC'])),
    positionRoles: Object.fromEntries(positions.map(p => [p, roleOf(p)])),
    positionLetters: Object.fromEntries(positions.map(p => [p, { OPS: 'O', CD: 'D', GC: 'G', LC: 'T', AP: 'A' }[roleOf(p)]])),
    positionRadars: Object.fromEntries(positions.map(p => [p, []])),
    bays,
    consolidation,
    ...(twoGc ? { receivers: { [id('CD')]: { GC: gcs }, [id('LC')]: { GC: gcs } } } : {}),
    ...(ap ? { departureHandoff: { [id('AP')]: 'CTR' } } : handoff ? { departureHandoff: { [id('LC')]: 'CTR' } } : {}),
    // An AP takes CTR's arrivals; at a field without AP the tower does (LC receives a HANDOFF, civil-atc.js)
    arrivalFrom: { [id(ap ? 'AP' : 'LC')]: ['CTR'] },
    runwayStatus: rwy,
  };
}

/** What the properties read off a world, beside the efsp: every Facility's Positions, roles and receivers. */
function modelOf(configs) {
  const facilities = new Map();
  const facilityOf = new Map();
  const roleOf = new Map();
  for (const c of configs) {
    facilities.set(c.facility, { id: c.facility, positions: [...c.positions], roles: { ...c.positionRoles }, receivers: c.receivers || {} });
    for (const p of c.positions) { facilityOf.set(p, c.facility); roleOf.set(p, c.positionRoles[p]); }
  }
  return { facilities, facilityOf, roleOf, positions: [...facilityOf.keys()] };
}

// ── start-up and seeding ──

const SHIPPED_IDS = ['incirlik', 'center', 'tactical', 'carrier'];
const shipped = (name) => JSON.parse(fs.readFileSync(new URL(`../../config/efsp-facility-${name}.json`, import.meta.url), 'utf8'));

let cmidSeq = 0;
/** One wire message's `clientMutationId`, unique in the process. */
export const cmid = () => `p-${++cmidSeq}-${crypto.randomUUID().slice(0, 8)}`;

/**
 * Writes the world's files, starts one createEfsp, seeds the Strips and signs every seeder off.
 * @returns {{efsp, model, spec, fields: object[], hulls: string[], wallClock, paths}}
 */
export function buildWorld(spec) {
  const paths = withPaths('efsp-holdings-', { ...FACILITIES, ...BOARD, ...MUTATION_LOG, ...AIRSPACES, CRCSYNC_EFSP_CARRIERS_PATH: 'carriers/efsp-carriers.json' });
  fs.writeFileSync(paths.file('airspaces.json'), airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
  const fields = spec.fields.map((f, i) => fieldFacility(i + 1, f));
  const carriers = Array.from({ length: spec.carriers }, (_, i) => carrierFacility(`C${i + 2}`, `CARRIER${i + 2}`, 100 + i, `CVN-${80 + i}`));
  const tacticals = Array.from({ length: spec.tacticals }, (_, i) => tacticalFacility(`T${i + 2}`, `TACTICAL${i + 2}`, 200 + i));
  for (const f of [...fields, ...carriers, ...tacticals]) writeFacility(paths.file('facilities'), f);
  writeCarriers(paths.file('carriers'), carriers.map((c, i) => secondHull(`CVN-${80 + i}`, `SHIP${i + 2}`, c.facility)));
  const wallClock = steppedWallClock();
  const efsp = createEfsp({ env: paths.env, facilityConfig: createFacilityConfig({ env: paths.env }), wallClock });
  giveFrequencies(efsp);
  const model = modelOf([...SHIPPED_IDS.map(shipped), ...fields, ...carriers, ...tacticals]);
  const w = { efsp, model, spec, fields, hulls: ['CVN-72', ...carriers.map((_, i) => `CVN-${80 + i}`)], wallClock, paths };
  seed(w);
  return w;
}

/** A session for controller `id` (its `who` is the id). */
export const sessionOf = (id) => ({ controllerId: id, who: id });

/** `efsp-set-positions` for `facilityId`: the session's FULL held set there. */
export function setPositions(w, session, facilityId, signedOn) {
  return w.efsp.handleMessage(session, { version: 1, type: 'efsp-set-positions', facilityId, signedOn });
}

/** An efsp-mutation as `actingPositionId`, Facility from the model unless `facilityId` is given; returns the whole result. */
export function mutate(w, session, actingPositionId, strip, op, { facilityId = w.model.facilityOf.get(actingPositionId) } = {}) {
  return w.efsp.handleMessage(session, {
    version: 1, type: 'efsp-mutation', clientMutationId: cmid(), facilityId, actingPositionId,
    stripId: strip ? strip.stripId : undefined, baseRev: strip ? strip.rev : undefined, op,
  });
}

/** Steps the wall clock past the NLA double-tap guard. */
export const lapse = (w) => w.wallClock.step(NLA_DOUBLE_TAP_MS + 10);

const SEEDER = 'seeder';
const FLIGHT = { aircraftType: 'F16', wakeCategory: 'M', departureAirport: 'LTAG', destinationAirport: 'LTAG', route: 'DCT', requestedAltitude: '250' };

function must(res, what) {
  if (!res || res.ok !== true) throw new Error(`seed: ${what}: ${JSON.stringify(res)}`);
  return res.strip;
}

/**
 * A seed op straight on the acting Position's Board (its applyMutation, as handleMessage calls it): the properties run
 * over handleMessage; the seed skips only the wire's per-message work (persist, hat-offer compare), which over fifty
 * fields would cost seconds.
 */
function seedMutate(w, actingPositionId, strip, op) {
  const board = w.efsp.boardStoreFor(w.model.facilityOf.get(actingPositionId));
  return board.applyMutation({ clientMutationId: cmid(), stripId: strip ? strip.stripId : undefined, baseRev: strip ? strip.rev : undefined, op }, actingPositionId, SEEDER);
}

/** NLA presses by the owner until `state`; a pick (transferChoices) takes the one `pick` names, never the first. */
function pressTo(w, s, state, pick) {
  for (let i = 0; i < 12 && s.state !== state; i++) {
    lapse(w);
    const board = w.efsp.boardStoreFor(w.model.facilityOf.get(s.ownerPositionId));
    const status = board.nlaStatusFor(s);
    const choices = status && status.transferChoices;
    const op = { kind: 'InvokeNla', ...(choices ? { toPositionId: choices[pick % choices.length] } : {}) };
    s = must(seedMutate(w, s.ownerPositionId, s, op), `InvokeNla ${s.state} → ${state} at ${s.ownerPositionId} (${JSON.stringify(status)})`);
  }
  if (s.state !== state) throw new Error(`seed: stuck at ${s.state}, wanted ${state}`);
  return s;
}

function seed(w) {
  const ses = sessionOf(SEEDER);
  const ids = (cfg) => cfg.positions;
  setPositions(w, ses, 'CENTER', ['CTR']);
  for (const f of w.fields) setPositions(w, ses, f.facility, ids(f));
  w.fields.forEach((f, i) => {
    const p = `F${i + 1}`;
    const lower = p.toLowerCase();
    const ap = f.positions.includes(`${p}_AP`);
    const create = (bayId, stripType, acting, callsign) => must(seedMutate(w, acting, null, {
      kind: 'CreateStrip', bayId, rackId: 'main', stripType, flightData: { ...FLIGHT, callsign },
    }), `CreateStrip ${stripType} at ${acting}`);
    pressTo(w, create(`${lower}-ops-proposed`, 'DEPARTURE', `${p}_OPS`, `${p}CLR`), 'CLEARED', i);
    pressTo(w, create(`${lower}-ops-proposed`, 'DEPARTURE', `${p}_OPS`, `${p}DEP`), 'DEPARTED', i + 1);
    if (ap) {
      pressTo(w, create(`${lower}-ops-proposed`, 'DEPARTURE', `${p}_OPS`, `${p}HOF`), 'HANDED_OFF', i);
      create(`${lower}-ap-inbound`, 'ARRIVAL', `${p}_AP`, `${p}INB`);
      pressTo(w, create(`${lower}-ap-inbound`, 'ARRIVAL', `${p}_AP`, `${p}LND`), 'LANDED', i);
    } else {
      create('ctr-enroute', 'ARRIVAL', 'CTR', `${p}CTA`); // Center's arrival for the tower (the propose op hands it on)
    }
  });
  for (const f of w.fields) setPositions(w, ses, f.facility, []);
  setPositions(w, ses, 'CENTER', []);
}

// ── the holding ──

/**
 * Signs the holding on: controller `h<i>` is Primary at each of its picks (the next free Position from the pick, in
 * world order; an even first pick from the AP and CTR Positions), one `efsp-set-positions` per Facility; then each Observer signs on at a held Position beside its own.
 * @returns {{controllers: {id:string, primary:string[], observing:string[]}[]}}
 */
export function signOnHolding(w, holding) {
  const all = w.model.positions;
  // a controller's first pick, one time in two, is among the Positions that hand off (AP, CTR): they hold the HANDOFF cases
  const coordinating = all.filter(p => ['AP', 'CTR'].includes(w.model.roleOf.get(p)));
  const taken = new Set();
  const controllers = holding.controllers.map((picks, i) => {
    const primary = [];
    for (const [k, pick] of picks.entries()) {
      const from = k === 0 && pick % 2 === 0 ? coordinating : all;
      for (let j = 0; j < from.length; j++) {
        const p = from[(pick + j) % from.length];
        if (!taken.has(p)) { taken.add(p); primary.push(p); break; }
      }
    }
    return { id: `h${i}`, primary, observing: [] };
  });
  for (const c of controllers) signOnAll(w, c);
  const held = [...taken];
  for (const o of holding.observers) {
    const c = controllers[o.controller % controllers.length];
    const p = held[o.position % held.length];
    if (c.primary.includes(p) || c.observing.includes(p)) continue;
    c.observing.push(p);
    signOnAll(w, c);
  }
  return { controllers };
}

/** Sends a controller's whole set, Primary and observed, one message per Facility it touches. */
export function signOnAll(w, c) {
  const byFacility = new Map();
  for (const p of [...c.primary, ...c.observing]) {
    const f = w.model.facilityOf.get(p);
    if (!byFacility.has(f)) byFacility.set(f, []);
    byFacility.get(f).push(p);
  }
  for (const [f, list] of byFacility) setPositions(w, sessionOf(c.id), f, list);
}
