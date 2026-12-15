'use strict';
/* Pure functions on a member of the Discord roster (records/members.js): their
   squadron, role and status, and the site account that is theirs. */

/* A member's effective squadron: an admin-set override always wins over the
   auto-assignment derived from their Discord roles. */
function resolvedSquadron(m) {
  return (m && (m.squadronOverride || m.autoSquadron)) || '';
}

/* A member's effective role label: an admin-set override always wins over the
   auto-assignment derived from their Discord roles. `m.role` is read as a
   fallback for entries persisted before the autoRole/roleOverride split. */
function resolvedRole(m) {
  return (m && (m.roleOverride || m.autoRole || m.role)) || '';
}

/* True if `nowMs` falls inside any of the member's vacation ranges
   (inclusive). Vacation days are excluded from the activity score itself —
   this is purely a status-display check, unrelated to scoring. */
function isCurrentlyOnVacation(vacations, nowMs) {
  if (!Array.isArray(vacations)) return false;
  return vacations.some((v) => {
    const from = Date.parse(v.from);
    const until = Date.parse(v.until);
    return !isNaN(from) && !isNaN(until) && nowMs >= from && nowMs <= until;
  });
}

/* Single merged status field: LEFT_DISCORD (guild membership) and
   ON_VACATION (admin-marked) both override the activity-score-derived
   label (ACTIVE/INACTIVE/STALE, see activity-score.js). A member with no
   score record yet (e.g. right after a fresh deploy, before the first
   daily-job tick) falls back to ACTIVE rather than showing a blank status. */
function computeMemberStatus(m, scoreRec) {
  if (m.active === false) return 'LEFT_DISCORD';
  if (isCurrentlyOnVacation(m.vacations, Date.now())) return 'ON_VACATION';
  if (scoreRec && scoreRec.current) return scoreRec.current.label.toUpperCase();
  return 'ACTIVE';
}

function validateVacationRange(from, until) {
  const f = Date.parse(from);
  const u = Date.parse(until);
  if (isNaN(f) || isNaN(u)) return { ok: false, error: 'Invalid date' };
  if (u <= f) return { ok: false, error: '"Until" must be after "from"' };
  return { ok: true };
}

/* Finds a roster entry for a pilot. An admin-set `casdoorSub` link (see
   PUT /members/:id/casdoor-link) always wins — it exists precisely for
   accounts the name/callsign heuristic below can never match (e.g. a
   Casdoor account not registered under the member's Discord identity).
   Otherwise falls back to matching by any of:
   - their parsed callsign (from server nickname)
   - their Discord @username
   - their Discord global display name
   The pilot arg has { callsign, name } both coming from the Casdoor JWT name,
   which is usually the Discord username or global_name — NOT the server nickname.
   `members` is the list of them all. */
function findRosterEntry(pilot, members) {
  if (pilot.sub) {
    const linked = members.find(m => m.casdoorSub === pilot.sub);
    if (linked) return linked;
  }

  const candidates = [
    (pilot.callsign || '').toLowerCase(),
    (pilot.name || '').toLowerCase(),
  ].filter(Boolean);

  for (const entry of members) {
    if (entry.active === false) continue;
    const rosterCallsign = (entry.callsign || '').toLowerCase();
    const rosterUsername = (entry.username || '').toLowerCase();  /* already stored lowercase */
    const rosterGlobalName = (entry.globalName || '').toLowerCase();
    for (const c of candidates) {
      if (c && (c === rosterCallsign || c === rosterUsername || c === rosterGlobalName)) {
        return entry;
      }
    }
  }
  return null;
}

/* Reverse lookup: given a Discord member, find the matching registered
   website pilot (if any). An admin-set `casdoorSub` link is authoritative
   (`manual: true`) — the pilot may not have used any pilot-specific feature
   yet, in which case it's flagged `pending` until they show up in the
   registry. Otherwise falls back to the same name/callsign heuristics used
   by findRosterEntry, which the wing admin page uses to flag mismatches.
   `accounts` is the map of them all (records/accounts.js). */
function findLinkedPilot(member, accounts) {
  if (member.casdoorSub) {
    const pilot = accounts[member.casdoorSub];
    return pilot
      ? { sub: member.casdoorSub, name: pilot.name, callsign: pilot.callsign, manual: true }
      : { sub: member.casdoorSub, name: null, callsign: null, manual: true, pending: true };
  }

  const candidates = [
    (member.callsign || '').toLowerCase(),
    (member.username || '').toLowerCase(),
    (member.globalName || '').toLowerCase(),
  ].filter(Boolean);

  for (const [sub, pilot] of Object.entries(accounts)) {
    const pilotCandidates = [
      (pilot.callsign || '').toLowerCase(),
      (pilot.name || '').toLowerCase(),
    ].filter(Boolean);
    if (pilotCandidates.some(c => candidates.includes(c))) {
      return { sub, name: pilot.name, callsign: pilot.callsign };
    }
  }
  return null;
}

module.exports = {
  resolvedSquadron, resolvedRole, isCurrentlyOnVacation, computeMemberStatus, validateVacationRange,
  findRosterEntry, findLinkedPilot,
};
