'use strict';

/* Who may see and change everyone's flight plans: shared by
   routes/flight-plans.js (DD 175) and routes/fpl1801.js (DD 1801). */

const log = require('./logger');
const members = require('./records/members');
const dd175Config = require('./records/dd175-config');
const discordRoles = require('./records/discord-roles');
const { resolvedSquadron } = require('./member-facts');

/* The squadrons the role mapping names, sorted: a read's answer. */
async function availableSquadrons() {
  const mapping = await discordRoles.get();
  if (mapping.state !== 'OK') return mapping;
  const named = Object.values(mapping.value).map(m => m.squadron).filter(Boolean);
  return { ...mapping, value: [...new Set(named)].sort() };
}

/* Best-effort: matches a login to a member by name, and gives their squadron. */
async function squadronOf(userName) {
  if (!userName) return null;
  const answer = await members.list();
  if (answer.state !== 'OK') {
    log.warn('[flight plans] no members, so nobody is a controller: ' + answer.reason);
    return null;
  }
  const lower = String(userName).toLowerCase().trim();
  const member = answer.value.find(m =>
    m.active !== false &&
    ((m.callsign || '').toLowerCase() === lower || (m.username || '').toLowerCase() === lower)
  );
  return member ? (resolvedSquadron(member) || null) : null;
}

/* These two answer with a promise: a caller that forgets the `await` lets everyone in. */
async function isController(req) {
  const { value: config } = await dd175Config.get();
  const cs = config && config.controllerSquadron;
  if (!cs) return false;
  return (await squadronOf(req.user.name || '')) === cs;
}

async function maySeeAll(req) {
  return isAdmin(req) || isController(req);
}

function isAdmin(req) {
  const roles = Array.isArray(req.user?.roles) ? req.user.roles : [];
  return roles.some(r => (typeof r === 'string' ? r : (r?.name || '')) === 'admin');
}

module.exports = { availableSquadrons, isController, isAdmin, maySeeAll };
