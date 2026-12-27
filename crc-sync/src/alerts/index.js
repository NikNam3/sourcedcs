'use strict';

// The alerts crc-sync raises, the FAA's systems' own (docs/wip/STATE-MODEL-PLAN-S4-ALERTS.md; DES §6.3). Each kind is a
// pure `find` over the picture and the flights, run once per tick; this file keeps what the kinds share: who an alert
// is shown to (audience.js), a controller's suppress (suppression.js), and the list the hub composes `efsp-alerts` from.
//
// A kind is `{ find(tracks, now) -> [{ alert, flights, shownAt? }] }`: `alert` is what goes on the wire, `{ id, kind,
// tracks, flights, audible, ...the kind's own fields }` (`id` unique across kinds, `tracks` the track ids it is about:
// a session is sent it only while it sees every one), `flights` the flight ids whose track control is shown it,
// `shownAt(p)` the kind's own narrowing, `positions` the Positions a kind names (audience.js). The hub adds `shownAt` and
// `suppressedAt` per session (presentFor). `deps.kinds` adds kinds beside CA/MCI (the runway safety logic, ...); a kind
// with `forget(liveIds)` is told which tracks are still in the picture.

const { findConflicts } = require('./conflict');
const { conflictRoles } = require('./conflict-roles');
const { createAudience } = require('./audience');
const { createSuppression } = require('./suppression');
const { refused } = require('../wire/refusals');

/** CA and MCI (conflict.js, conflict-roles.js) as one kind. */
function conflictKind(deps) {
  const { config, callsignFor, reportsAltitude, mciInhibited, mciShownAt } = deps;
  return {
    find(tracks, now) {
      const roles = conflictRoles(tracks, deps);
      const found = findConflicts(tracks, config, now, {
        roleOf: roles ? (t) => roles.get(t) : undefined,
        inhibitedPair: deps.inhibitedPair, minimaFor: deps.minimaFor,
        reportsAltitude, mciInhibited, callsignFor: callsignFor || (() => null),
      });
      const byId = new Map(tracks.map(t => [String(t.id), t]));
      return found.map((c) => {
        // docs/adr/0147: the flight each tracked side belongs to (a formation member: its lead's), whose holders see it.
        const flights = [c.a, c.b].filter(id => id !== c.intruder)
          .map(id => { const r = roles && roles.get(byId.get(id)); return (r && r.flightId) || null; })
          .filter(Boolean);
        const intruder = c.intruder ? byId.get(c.intruder) : null;
        const shownAt = c.kind === 'MCI' && intruder && mciShownAt ? (p) => mciShownAt(intruder, p.facilityId, p.positionId) : undefined;
        // The wire record (efsp-alerts): every kind carries id, kind, tracks, flights and audible; the rest is CA's own.
        return { alert: { ...c, tracks: [c.a, c.b], flights, audible: true }, flights, shownAt };
      });
    },
  };
}

/**
 * @param {object} deps every kind's reads (see conflictKind and conflict-roles.js) plus
 * @param {{getAll: () => object[]}} deps.trackStore
 * @param {(positionId:string) => boolean} [deps.isAtcPosition]
 * @param {(flightId:string) => {facilityId:string, positionId:string}[]} [deps.trackControlOf]
 * @param {{now: () => number}} [deps.clock] the mission clock, stamping a suppression (docs/adr/0079)
 */
function createAlerts(deps) {
  const kinds = [conflictKind(deps), ...(deps.kinds || [])];
  const audience = createAudience({ isAtcPosition: deps.isAtcPosition, trackControlOf: deps.trackControlOf });
  const suppression = createSuppression({ clock: deps.clock });
  let alerts = [];
  let meta = new Map(); // alert id -> { flights, shownAt }

  /** @returns {boolean} whether anything changed (any alert present counts: its countdown moves) */
  function tick(now = Date.now()) {
    const tracks = deps.trackStore.getAll();
    const live = new Set(tracks.map(t => String(t.id)));
    for (const k of kinds) if (k.forget) k.forget(live);
    const found = kinds.flatMap(k => k.find(tracks, now));
    const changed = found.length > 0 || alerts.length > 0;
    alerts = found.map(f => f.alert);
    meta = new Map(found.map(f => [f.alert.id, { flights: f.flights, positions: f.positions, shownAt: f.shownAt }]));
    suppression.prune(new Set(alerts.map(a => a.id)));
    return changed;
  }

  const shownAt = (alert, p) => !!alert && audience.shownAt(meta.get(alert.id), p);

  /** Whether an alert is for a session holding `positions`: one of them shows it. */
  function deliverableTo(alert, positions) {
    return (positions || []).some(p => shownAt(alert, p));
  }

  /**
   * How an alert is shown to a session holding `positions` (docs/adr/0145): `shownAt`, the session's own Positions it is
   * shown at, and `suppressedAt` where one of them suppressed it.
   */
  function presentFor(alert, positions) {
    const at = (positions || []).filter(p => shownAt(alert, p)).map(p => p.positionId);
    const suppressedAt = suppression.suppressedAt(alert.id, at);
    return { ...alert, shownAt: at, ...(suppressedAt.length ? { suppressedAt } : {}) };
  }

  /**
   * Suppress (or restore) one alert at the acting Position; `alsoAt`: the session's other Positions it is Primary at
   * (docs/adr/0147, one person, one acknowledgement), applied where the alert is shown, skipped where not.
   * @returns {{ok:true, alert:object, positionIds:string[]}|{ok:false, refusal:{refusal:string, detail:string}}}
   */
  function setSuppressed(alertId, position, suppress, by = null, { alsoAt = [] } = {}) {
    if (!audience.isAtc(position.positionId)) {
      return refused('PERMISSION_DENIED', `${position.positionId} is not an ATC Position, so it is shown no alert`);
    }
    const alert = alerts.find(a => a.id === alertId);
    if (!alert) return refused('NOT_FOUND', 'that alert has ended');
    if (!shownAt(alert, position)) {
      return refused('NOT_FOUND', `that alert is not shown at ${position.positionId}: no aircraft of it is worked there`);
    }
    const targets = [position, ...(alsoAt || []).filter(p => p && p.positionId !== position.positionId && shownAt(alert, p))];
    suppression.set(alertId, targets, suppress, by);
    return { ok: true, alert, positionIds: targets.map(p => p.positionId) };
  }

  return { tick, getAll: () => alerts, byId: (id) => alerts.find(a => a.id === id) || null, deliverableTo, presentFor, setSuppressed, suppression };
}

module.exports = { createAlerts };
