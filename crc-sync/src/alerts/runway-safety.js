'use strict';

// The runway safety logic (STATE-MODEL-PLAN-S4-ALERTS Task 12; ASDE-X/ASSC, AC 150/5220-26 and the controller's view in
// JO 7110.65 3-6-2): over one field's occupancy (runway-occupancy.js) it raises
//   CLSD      an arrival to, or a departure on, a runway that is not OPEN (the runway's place fact; world-reads.js)
//   OCC       an arrival to a runway something is on, or a departure on a runway another target is on (an aircraft or
//             vehicle that taxied onto it is this case)
//   ARR CONV  two arrivals to runways that depend on each other (runway-layout.js: crossing or converging)
//   ARR DEP CONV  an arrival and a departure on runways that depend on each other
//   TWY LDG   a landing on a taxiway (only where the field has taxiway data)
// A target in `excluded` takes no part (the tower's per-target inhibit, a formation member: its lead is the one
// tracked). Record: `{ id, kind: 'RUNWAY', field, runway, callsigns, text, targets: [{trackId, lat, lon}], arrival }`;
// `arrival` says an arrival is in it (the tower may turn arrival alerts off for a while). Pure. Texts SOURCE-DEFINED.

const target = (t) => ({ trackId: t.trackId, lat: t.lat, lon: t.lon });
const endName = (end) => end.split('/')[1];

/**
 * @param {object} layout runway-layout.js
 * @param {{ onRunway: Map, arriving: Map, taxiwayLandings: object[] }} occ runway-occupancy.js
 * @param {{ statusOf: (end) => string|null, callsignOf: (trackId) => string, excluded: Set<string> }} ctx
 */
function runwaySafety(layout, occ, ctx) {
  const keep = (list) => (list ?? []).filter(t => !ctx.excluded.has(t.trackId));
  const closed = (end) => { const s = ctx.statusOf(end); return s !== null && s !== undefined && s !== 'OPEN'; };
  const out = [];
  const raise = (runway, code, text, parties, arrival) => {
    const ids = parties.map(p => p.trackId);
    out.push({ id: `RWY:${layout.fieldId}:${runway}:${code}:${ids.join('|')}`, kind: 'RUNWAY', field: layout.fieldId, runway,
      callsigns: ids.map(ctx.callsignOf), text, targets: parties.map(target), arrival });
  };

  for (const r of layout.runways) {
    const on = keep(occ.onRunway.get(r.id));
    const arr = keep(occ.arriving.get(r.id));
    for (const a of arr) {
      if (closed(a.end)) raise(r.id, 'CLSD', `${endName(a.end)} CLSD`, [a], true);
      else if (on.length) raise(r.id, 'OCC', `${endName(a.end)} OCC`, [a, ...on], true);
    }
    for (const d of on.filter(t => t.role === 'DEPARTING')) {
      if (closed(d.end ?? r.ends[0].end)) raise(r.id, 'CLSD', 'DEP CLSD', [d], false);
      else {
        const others = on.filter(t => t !== d);
        if (others.length) raise(r.id, 'OCC', 'DEP OCC', [d, ...others], false);
      }
    }
    for (const otherId of layout.dependent.get(r.id) ?? []) {
      if (otherId < r.id) continue; // each pair once
      const otherArr = keep(occ.arriving.get(otherId));
      const otherDep = keep(occ.onRunway.get(otherId)).filter(t => t.role === 'DEPARTING');
      const pair = `${r.id} ${otherId}`;
      for (const a of arr) for (const b of otherArr) raise(pair, 'ARRCONV', 'ARR CONV', [a, b], true);
      for (const a of arr) for (const d of otherDep) raise(pair, 'ARRDEP', 'ARR DEP CONV', [a, d], true);
      for (const d of on.filter(t => t.role === 'DEPARTING')) for (const b of otherArr) raise(pair, 'ARRDEP', 'ARR DEP CONV', [b, d], true);
    }
  }
  for (const l of keep(occ.taxiwayLandings)) raise(`TWY ${l.taxiway}`, 'TWYLDG', 'TWY LDG', [l], true);
  return out;
}

module.exports = { runwaySafety };
