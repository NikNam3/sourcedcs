// What must be true at any moment of a run. Each check answers the problems it found, as text.
import { newStore } from './client.mjs';

const SETTLE_MS = 15000;      // a client that lost a delta has it back by then
const ITEMS_KEPT = 50;        // per strip, as crc-desktop's flight store and the snapshot keep
const BIND_MS = 5000;         // a strip whose code is squawked is bound by then

/** The same JSON whatever the order of the keys. */
const canon = (x) => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/**
 * The items a new snapshot has and the client lacks, whole or in a change of that strip, as `f1: h82`. An item is cut to what the
 * session sees when it is sent, and that changes later, so the client may have more, and may lack a line about another strip
 * the item touched too (sent again only while the item is among that strip's newest). Its full list loses the oldest.
 */
function missingItems(has, should) {
  const out = [];
  const about = (id) => (change) => JSON.stringify(change).includes(`"${id}"`);
  for (const [id, items] of Object.entries(should)) {
    const own = new Map((has[id] ?? []).map(it => [it.id, new Set(it.changes.map(canon))]));
    const lacks = items.filter(it => !own.has(it.id) || !it.changes.filter(about(id)).every(c => own.get(it.id).has(canon(c)))).map(it => it.id);
    const [oldest] = own.keys();
    const fellOut = (item) => own.size >= ITEMS_KEPT && Number(item.slice(1)) < Number(oldest.slice(1));
    const missing = lacks.filter(item => !fellOut(item));
    if (missing.length) out.push(`${id}: ${missing.join(' ')}`);
  }
  return out;
}

/** What a client shows, table by table. */
function shown(store, facilityIds) {
  const hats = store.flightHats();
  const records = store.flightRecords();
  const ids = [...records, ...store.flightPlaces()].map(x => x.id).sort();
  const each = (read) => Object.fromEntries(ids.map(id => [id, read(id)]));
  return {
    hats, records, places: Object.fromEntries(store.flightPlaces().map(p => [p.id, p])), requests: each(store.openRequestsFor), relations: each(store.relationsOf),
    sections: each(id => hats.map(h => store.sectionAt(id, h))), options: each(id => hats.map(h => store.optionsAt(id, h))),
    marks: each(id => facilityIds.map(f => store.viewMarksAt(f, id))), history: each(id => store.itemsOf(id)),
  };
}

export async function createChecks({ world, crew, sorties }) {
  const fresh = await newStore();
  const checked = { clients: 0, bindings: 0 };

  /** Every client shows what a new snapshot would show it. */
  function clientsAgree() {
    const { flight } = world.app;
    flight.wire.tick(); // what a second changes is sent on the tick
    const facilityIds = flight.directory.facilityIds();
    const problems = [];
    for (const c of crew.clients) {
      if (!c.connected() || c.loseNext || Date.now() - c.unsure < SETTLE_MS) continue;
      fresh.applyFlightSnapshot(JSON.parse(JSON.stringify(flight.wire.snapshotFor({ controllerId: c.name }))));
      const [has, should] = [shown(c.store, facilityIds), shown(fresh, facilityIds)];
      const wrong = Object.keys(should).filter(k => k !== 'history' && canon(has[k]) !== canon(should[k]));
      const missing = missingItems(has.history, should.history);
      checked.clients += 1;
      if (missing.length) problems.push(`${c.name} lacks history ${missing.join(', ')}`);
      if (wrong.length) problems.push(`${c.name} shows old ${wrong.join(', ')}`);
    }
    return problems;
  }

  /** Every strip is bound to its own aircraft and no other; one whose track has no radar return (coasting) is bound to none. */
  function stripsBound() {
    const { flights } = world.app.flight.store.world();
    const problems = [];
    const own = new Map(sorties.all().map(a => [a.flightId, a]));
    for (const f of Object.values(flights)) {
      if (f.life.state !== 'ACTIVE') continue;
      const { track } = f.bindings;
      const a = own.get(f.id);
      const right = a ? String(a.unit) : `sim:${f.id}`;
      if (track !== undefined && String(track) !== right) problems.push(`${f.callsign} (${f.id}) is bound to ${track}, its aircraft is ${right}`);
      const squawks = a && a.code === a.nextCode && Date.now() - a.codeAt > BIND_MS;
      const coasts = Boolean(world.app.flight.tracker?.coastOf(f.id));
      if (squawks && track === undefined && !coasts) problems.push(`${f.callsign} (${f.id}) squawks ${a.code} and is not bound`);
      checked.bindings += 1;
    }
    return problems;
  }

  return { checked, now: () => [...clientsAgree().map(p => ['clients', p]), ...stripsBound().map(p => ['bindings', p])] };
}

/** The flight world as text, for the comparison before and after a restart. */
export function worldText(app) {
  const { flights, places, relations, requests } = app.flight.store.world();
  return { flights: canon(flights), places: canon(places), relations: canon(relations), requests: canon(requests) };
}
