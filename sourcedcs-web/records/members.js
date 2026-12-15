'use strict';
/* Everyone who is or was in the Discord guild, with what an admin set for them:
   {id, callsign, nick, username, globalName, autoRole, autoSquadron, matched,
   active, lastSeen, squadronOverride?, roleOverride?, casdoorSub?, vacations?}.
   An entry from before a field existed lacks it: read through member-facts.js. */
const store = require('../store');
const { validateVacationRange } = require('../member-facts');
const accounts = require('./accounts');
const discordRoles = require('./discord-roles');
const { openJson } = require('./json-store');
const { ok, done, refused } = require('./answers');

const file = openJson('members.json', {});
const NOT_FOUND = refused(404, 'Member not found');
const NO_VACATION = refused(404, 'Vacation entry not found');

async function list() {
  return ok(Object.values(file.get()));
}

async function get(id) {
  return ok(file.get()[id] ?? null);
}

/* Changes one member: `change(member)` gives the new fields, or a refusal. A
   field given as undefined is removed. */
function edit(id, change) {
  const members = file.get();
  const current = members[id];
  if (!current) return NOT_FOUND;
  const fields = change(current);
  if (fields.ok === false) return fields;
  const member = { ...current, ...fields };
  for (const key of Object.keys(fields)) {
    if (fields[key] === undefined) delete member[key];
  }
  return file.put({ ...members, [id]: member }) || done(member);
}

/* ── From Discord ── */

/* One role may give the squadron and another the role label, or one gives both. */
function fromRoles(roles, mapping) {
  const mapped = roles.map(role => mapping[role.name]).filter(Boolean);
  return {
    autoRole: mapped.map(m => m.role).find(Boolean) || '',
    autoSquadron: mapped.map(m => m.squadron).find(Boolean) || '',
    matched: mapped.length > 0,
  };
}

/* Takes over the guild's members: [{id, nick, username, globalName, roles: [{id,
   name}]}]. What an admin set for a member stays. Someone no longer in the guild
   is marked inactive and never deleted, so their squadron is kept. */
async function sync(guildMembers) {
  const mapping = await discordRoles.get();
  if (mapping.state !== 'OK') return refused(0, mapping.reason);

  const members = {};
  for (const [id, member] of Object.entries(file.get())) members[id] = { ...member, active: false };
  const lastSeen = new Date().toISOString();
  let matched = 0;
  for (const { id, nick, username, globalName, roles } of guildMembers) {
    const shownName = nick || globalName || username || '';
    members[id] = {
      ...members[id],
      id,
      callsign: store.parseCallsign(shownName),
      nick: shownName,
      username: (username || '').toLowerCase(),
      globalName: globalName || '',
      ...fromRoles(roles, mapping.value),
      active: true,
      lastSeen,
    };
    if (members[id].matched) matched += 1;
  }
  return file.put(members) || done({ matched, unmatched: guildMembers.length - matched, known: Object.keys(members).length });
}

/* ── Set by an admin ── */

async function setSquadron(id, squadron) {
  return edit(id, () => ({ squadronOverride: squadron ?? undefined }));
}

async function setRole(id, role) {
  return edit(id, () => {
    if (role !== null && !store.ROLE_LABELS.includes(role)) {
      return refused(400, 'Invalid role label. Must be one of: ' + store.ROLE_LABELS.join(', '));
    }
    return { roleOverride: role ?? undefined };
  });
}

/* Links a member to a site account by hand, for one whose names share nothing
   with their Discord identity. One account belongs to one member. */
async function linkAccount(id, sub) {
  if (sub === null) return edit(id, () => ({ casdoorSub: undefined }));
  const account = await accounts.get(sub);
  if (account.state !== 'OK') return refused(0, account.reason);
  return edit(id, () => {
    if (!account.value) return refused(400, 'Unknown Casdoor account — ask them to log in to the site at least once first');
    const holder = Object.values(file.get()).find(m => m.id !== id && m.casdoorSub === sub);
    if (holder) return refused(409, 'That Casdoor account is already linked to ' + (holder.callsign || holder.id));
    return { casdoorSub: sub };
  });
}

/* ── Vacations: a member's [{id, from, until}] ── */

const vacationsOf = (member) => (Array.isArray(member.vacations) ? member.vacations : []);

/* Answers {vacation, member}. */
async function addVacation(id, { from, until }) {
  const vacation = { id: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), from, until };
  const sent = edit(id, (member) => {
    const check = validateVacationRange(from, until);
    return check.ok ? { vacations: [...vacationsOf(member), vacation] } : refused(400, check.error);
  });
  return sent.ok ? done({ vacation, member: sent.result }) : sent;
}

/* Changes the end that is given; the other one stays. */
async function changeVacation(id, vacationId, { from, until }) {
  return edit(id, (member) => {
    const current = vacationsOf(member).find(v => v.id === vacationId);
    if (!current) return NO_VACATION;
    const vacation = { ...current, from: from ?? current.from, until: until ?? current.until };
    const check = validateVacationRange(vacation.from, vacation.until);
    if (!check.ok) return refused(400, check.error);
    return { vacations: vacationsOf(member).map(v => (v === current ? vacation : v)) };
  });
}

async function removeVacation(id, vacationId) {
  return edit(id, (member) => {
    const vacations = vacationsOf(member).filter(v => v.id !== vacationId);
    return vacations.length === vacationsOf(member).length ? NO_VACATION : { vacations };
  });
}

module.exports = {
  list, get, sync, setSquadron, setRole, linkAccount, addVacation, changeVacation, removeVacation,
};
