'use strict';
// The other clients on the SRS server, for the intercom picker (H183). Every connection of ours is told the same, so
// they all fill this one list; our own connections are left out.

const { MsgType } = require('./sync-message');

const NAMING = new Set([MsgType.UPDATE, MsgType.RADIO_UPDATE, MsgType.SYNC]);

/** @param {{isOwn:(guid:string) => boolean}} o */
function createClientList(o) {
  const clients = new Map(); // guid -> {name, unitId}

  function note(c) {
    if (!c || !c.ClientGuid || o.isOwn(c.ClientGuid)) return false;
    const prev = clients.get(c.ClientGuid);
    // The server leaves the radios out when only the name or the position changed: the unit id is then the known one.
    const unitId = c.RadioInfo ? c.RadioInfo.unitId || 0 : (prev ? prev.unitId : 0);
    const next = { name: c.Name || '', unitId };
    if (prev && prev.name === next.name && prev.unitId === next.unitId) return false;
    clients.set(c.ClientGuid, next);
    return true;
  }

  return {
    /** A sync message of the server. @returns {boolean} the list changed */
    heard(m) {
      if (m.MsgType === MsgType.CLIENT_DISCONNECT) return clients.delete(m.Client && m.Client.ClientGuid);
      if (!NAMING.has(m.MsgType)) return false;
      let changed = note(m.Client);
      for (const c of m.Clients || []) changed = note(c) || changed;
      return changed;
    },
    /** @returns {boolean} the list changed */
    clear() { const had = clients.size > 0; clients.clear(); return had; },
    /** @returns {Array<{name:string, unitId:number}>} those with a unit id, by name */
    list: () => [...clients.values()].filter(c => c.unitId > 0).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

module.exports = { createClientList };
