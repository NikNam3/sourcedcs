// The server's authority tables are keyed by role and name roles (docs/wip/DES-ROLES.md §4.2); the client's mirrors and
// the freeze goldens were written keyed by Position id. `makeExpandRoles(facilityConfig)` gives `expandRoles(table)`: a
// copy of a role table in the id-keyed shape, through that config's roles. Slice 4 (the client goes to roles) deletes it.
//
//   { role: x }        -> { positionId: x } for every Position holding the role (a key that is no held role stays)
//   { key: role[] }    -> each role in the list replaced by the Positions holding it (one level), in Facility then file order
//   role[]             -> the same, for a plain list
// Anything else (a Set, a string, a nested object) is copied as it is.

/** @param {{getFacilityIds:Function, positionsWithRole:Function, hasRole:Function}} facilityConfig */
export function makeExpandRoles(facilityConfig) {
  const positionsOfRole = (role) => facilityConfig.getFacilityIds().flatMap(f => facilityConfig.positionsWithRole(f, role));
  const isHeldRole = (k) => typeof k === 'string' && facilityConfig.getFacilityIds().some(f => facilityConfig.hasRole(f, k));
  const expandList = (v) => (Array.isArray(v) ? v.flatMap(x => (isHeldRole(x) ? positionsOfRole(x) : [x])) : v);
  return function expandRoles(table) {
    if (Array.isArray(table)) return expandList(table);
    const out = {};
    for (const [k, v] of Object.entries(table)) {
      const value = expandList(v);
      if (isHeldRole(k)) for (const p of positionsOfRole(k)) out[p] = value;
      else out[k] = value;
    }
    return out;
  };
}
