'use strict';

// The facility file's `receivers` key (docs/adr/0172 §3, docs/wip/DES-ROLES.md §4.2, §8b): which Position a transfer
// lands on where the Facility has several Positions of the receiving role. A rule names the role (authority/transfers.js);
// facility-directory.js receiverFor resolves it: the one Position with the role, else this key, never the first found.
//
//   "receivers": { <sender Position>: { <role>: <Position> | [<Position>, ...] | { "alternate": [<Position>, ...] } } }
//
// One id: that Position. A list: the controller picks one of them, and the server refuses any other. `alternate`: a
// declared rotation (push ordinal modulo its length), only for an ordered transfer (the carrier Marshal feeding the
// approach lanes), and then the same list for every sender of the Facility.
//
// Two checks. checkReceivers is per file (facility-schema.js calls it): the shape, and that every name is a Position of
// the file with the role it is named for. checkTransfers is across the loaded files (facility-config.js, at load() and in
// setFacilityConfig): every transfer some rule makes to a role held by several Positions of a Facility has an entry for
// every Position of that Facility that can send it. Strict (docs/adr/0095): no default, and a missing entry stops start-up.

const { FILE_ROLES, isFileRole } = require('./authority/roles');

const _isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const _own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** The ids one entry names, or a reason it is malformed. */
function _entryIds(where, entry) {
  if (typeof entry === 'string' && entry) return { ids: [entry] };
  if (Array.isArray(entry)) {
    if (!entry.length || entry.some(id => typeof id !== 'string' || !id)) return { problem: `${where} must be a non-empty list of Position ids` };
    if (new Set(entry).size !== entry.length) return { problem: `${where} names a Position twice` };
    return { ids: entry };
  }
  if (_isObject(entry)) {
    const stray = Object.keys(entry).find(k => k !== 'alternate');
    if (stray) return { problem: `${where}: unknown key ${JSON.stringify(stray)} (only "alternate")` };
    const list = entry.alternate;
    if (!Array.isArray(list) || list.length < 2 || list.some(id => typeof id !== 'string' || !id) || new Set(list).size !== list.length) {
      return { problem: `${where}.alternate must list at least two distinct Position ids, in feed order` };
    }
    return { ids: list };
  }
  return { problem: `${where} must be a Position id, a list of them (the controller's pick) or { "alternate": [...] }, not ${JSON.stringify(entry)}` };
}

/**
 * @param {{positions: string[], positionRoles: object, receivers?: object}} candidate  a facility file whose positions and
 *   positionRoles are already checked
 * @returns {string|null} null when fine, else the reason
 */
function checkReceivers(candidate) {
  const receivers = candidate.receivers;
  if (receivers === undefined) return null;
  if (!_isObject(receivers)) return 'receivers must be an object { <sender Position>: { <role>: <receiver> } } (docs/adr/0172 §3)';
  const positions = new Set(candidate.positions);
  for (const [sender, byRole] of Object.entries(receivers)) {
    if (!positions.has(sender)) return `receivers names unknown sender ${sender}, which is not a Position of this file`;
    if (!_isObject(byRole)) return `receivers.${sender} must be an object { <role>: <receiver> }`;
    for (const [role, entry] of Object.entries(byRole)) {
      if (!isFileRole(role)) return `receivers.${sender} names ${JSON.stringify(role)}, not a role (one of ${FILE_ROLES.join(', ')})`;
      const where = `receivers.${sender}.${role}`;
      const { ids, problem } = _entryIds(where, entry);
      if (problem) return problem;
      for (const id of ids) {
        if (!positions.has(id)) return `${where} names ${id}, which is not a Position of this file`;
        if (candidate.positionRoles[id] !== role) return `${where} names ${id}, whose role is ${candidate.positionRoles[id]}, not ${role}`;
      }
    }
  }
  return null;
}

/**
 * Every transfer to a role held by several Positions of a Facility has a `receivers` entry for each of its senders there;
 * `alternate` only on an ordered transfer, which with several receivers must use it, one list for the whole Facility.
 * @param {Map<string, {positions: string[], receivers?: object}>} configs  every loaded Facility, by id
 * @param {{roleOf: Function, positionsWithRole: Function}} directory  facility-directory.js, built from `configs`
 * @param {ReadonlyArray<{source:string, from:string[], to:string, ordered:boolean}>} transfers  authority/transfers.js
 * @param {{fileOf?: (facilityId: string) => string}} [opts]  the file a Facility was read from, for the message
 * @throws {Error} naming the file, the sender, the role and `receivers`
 */
function checkTransfers(configs, directory, transfers, { fileOf = (id) => id } = {}) {
  const fail = (facilityId, detail) => { throw new Error(`[efsp-facility-config] ${fileOf(facilityId)}: ${detail} (docs/adr/0172 §3)`); };
  for (const [facilityId, config] of configs) {
    const receivers = _isObject(config.receivers) ? config.receivers : {};
    const feedLists = new Map(); // role -> [sender, list] of the first ordered entry seen
    for (const t of transfers) {
      const holders = directory.positionsWithRole(facilityId, t.to);
      for (const sender of config.positions) {
        if (!t.from.includes(directory.roleOf(sender))) continue;
        const entry = _own(receivers, sender) && _isObject(receivers[sender]) && _own(receivers[sender], t.to) ? receivers[sender][t.to] : undefined;
        const where = `receivers.${sender}.${t.to}`;
        const isAlternate = _isObject(entry);
        if (isAlternate && !t.ordered) {
          fail(facilityId, `${where} is an "alternate" rotation, but ${sender} (role ${directory.roleOf(sender)}) hands ${t.source} to role ${t.to}, which is not fed in order: name one Position or a list`);
        }
        if (holders.length < 2) continue;
        if (entry === undefined) {
          fail(facilityId, `${sender} (role ${directory.roleOf(sender)}) hands ${t.source} to role ${t.to}, which ${holders.join(', ')} hold: name the receiver in ${where}`);
        }
        if (!t.ordered) continue;
        if (!isAlternate) {
          fail(facilityId, `${sender} (role ${directory.roleOf(sender)}) feeds role ${t.to} in order (${t.source}): ${where} must be { "alternate": [...] }`);
        }
        const seen = feedLists.get(t.to);
        if (!seen) feedLists.set(t.to, [sender, entry.alternate]);
        else if (JSON.stringify(seen[1]) !== JSON.stringify(entry.alternate)) {
          fail(facilityId, `${where}.alternate ${JSON.stringify(entry.alternate)} differs from receivers.${seen[0]}.${t.to}.alternate ${JSON.stringify(seen[1])}: every sender feeds role ${t.to} in one order`);
        }
      }
    }
    // An `alternate` no ordered transfer reads (a sender whose role feeds nobody in order) is a rotation nothing follows.
    for (const [sender, byRole] of Object.entries(receivers)) {
      for (const [role, entry] of Object.entries(_isObject(byRole) ? byRole : {})) {
        if (!_isObject(entry)) continue;
        const fed = transfers.some(t => t.ordered && t.to === role && t.from.includes(directory.roleOf(sender)));
        if (!fed) fail(facilityId, `receivers.${sender}.${role} is an "alternate" rotation, but no rule has ${sender} (role ${directory.roleOf(sender)}) feed role ${role} in order: name one Position or a list`);
      }
    }
  }
}

module.exports = { checkReceivers, checkTransfers };
