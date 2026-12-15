'use strict';
const log = require('./logger');

/* Discord REST client (guild members/roles, posting/editing/deleting
   messages) + roster-merge logic — pulled out of server.js. Sibling to
   discord-gateway.js, which covers the *other* half of Discord integration
   (the voice-activity Gateway websocket). */

const auth = require('./auth');
const store = require('./store');

const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || '';
const DISCORD_GUILD_ID = process.env.DISCORD_GUILD_ID || '';
const APPLY_CHANNEL_ID = process.env.APPLY_CHANNEL_ID || '';
const GRADING_CHANNEL_ID = process.env.GRADING_CHANNEL_ID || '';

const USER_AGENT = 'SourceDCS-Web/1.0 (https://github.com/NikNam3/sourcedcs)';

/* ─── Discord REST helpers ──────────────────────────────── */
function discordRequest(apiPath) {
  log.debug('[discord] GET /api/v10' + apiPath);
  const options = {
    hostname: 'discord.com',
    path: '/api/v10' + apiPath,
    method: 'GET',
    headers: {
      'Authorization': 'Bot ' + DISCORD_BOT_TOKEN,
      'User-Agent': USER_AGENT,
    },
  };
  return auth.rawRequest(options).then(({ statusCode, headers, raw }) => {
    log.debug('[discord] GET /api/v10' + apiPath + ' → HTTP ' + statusCode);
    if (statusCode === 429) {
      const retry = headers['retry-after'];
      log.warn('[discord] Rate limited — retry-after: ' + retry + 's');
    }
    if (statusCode >= 200 && statusCode < 300) {
      try { return JSON.parse(raw); }
      catch (e) {
        log.error('[discord] Failed to parse JSON from GET /api/v10' + apiPath + ':', e.message, '| raw:', raw.slice(0, 200));
        throw new Error('Discord: invalid JSON response');
      }
    }
    const msg = 'Discord API ' + statusCode + ': ' + raw.slice(0, 200);
    log.error('[discord] Error on GET /api/v10' + apiPath + ':', msg);
    throw new Error(msg);
  }, (err) => {
    log.error('[discord] Network error on GET /api/v10' + apiPath + ':', err.message);
    throw err;
  });
}

/* POST to a Discord API endpoint (e.g. send a message to a channel) */
function discordPost(apiPath, body) {
  const payload = JSON.stringify(body);
  log.debug('[discord] POST /api/v10' + apiPath);
  const options = {
    hostname: 'discord.com',
    path: '/api/v10' + apiPath,
    method: 'POST',
    headers: {
      'Authorization': 'Bot ' + DISCORD_BOT_TOKEN,
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
    },
  };
  return auth.rawRequest(options, payload).then(({ statusCode, raw }) => {
    log.debug('[discord] POST /api/v10' + apiPath + ' → HTTP ' + statusCode);
    if (statusCode >= 200 && statusCode < 300) {
      try { return JSON.parse(raw); }
      catch (e) {
        log.error('[discord] Failed to parse JSON from POST /api/v10' + apiPath + ':', e.message, '| raw:', raw.slice(0, 200));
        return {};
      }
    }
    const msg = 'Discord API ' + statusCode + ': ' + raw.slice(0, 400);
    log.error('[discord] Error on POST /api/v10' + apiPath + ':', msg);
    throw new Error(msg);
  }, (err) => {
    log.error('[discord] Network error on POST /api/v10' + apiPath + ':', err.message);
    throw err;
  });
}

/* PATCH a Discord message (edit in place) */
function discordPatch(apiPath, body) {
  const payload = JSON.stringify(body);
  log.debug('[discord] PATCH /api/v10' + apiPath);
  const options = {
    hostname: 'discord.com',
    path: '/api/v10' + apiPath,
    method: 'PATCH',
    headers: {
      'Authorization': 'Bot ' + DISCORD_BOT_TOKEN,
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
    },
  };
  return auth.rawRequest(options, payload).then(({ statusCode, raw }) => {
    log.debug('[discord] PATCH /api/v10' + apiPath + ' → HTTP ' + statusCode);
    if (statusCode >= 200 && statusCode < 300) {
      try { return JSON.parse(raw); } catch (e) { return {}; }
    }
    throw new Error('Discord API ' + statusCode + ': ' + raw.slice(0, 400));
  });
}

/* DELETE a Discord message */
function discordDelete(apiPath) {
  log.debug('[discord] DELETE /api/v10' + apiPath);
  const options = {
    hostname: 'discord.com',
    path: '/api/v10' + apiPath,
    method: 'DELETE',
    headers: {
      'Authorization': 'Bot ' + DISCORD_BOT_TOKEN,
      'User-Agent': USER_AGENT,
    },
  };
  return auth.rawRequest(options).then(({ statusCode, raw }) => {
    log.debug('[discord] DELETE /api/v10' + apiPath + ' → HTTP ' + statusCode);
    if (statusCode === 204 || (statusCode >= 200 && statusCode < 300)) return;
    throw new Error('Discord API DELETE ' + statusCode);
  });
}

async function fetchAllGuildMembers(guildId) {
  const members = [];
  let after = '0';
  let page = 0;
  log.debug('[roster] Fetching guild members for guild', guildId);
  for (;;) {
    page++;
    const batch = await discordRequest(
      '/guilds/' + guildId + '/members?limit=1000&after=' + after
    );
    log.debug('[roster] Page ' + page + ': received ' + batch.length + ' members (after=' + after + ')');
    members.push(...batch);
    if (batch.length < 1000) break;
    after = batch[batch.length - 1].user.id;
  }
  log.debug('[roster] Total members fetched:', members.length);
  return members;
}

/* Re-fetches the members store from Discord if the cache has expired. */
async function ensureMembersFresh() {
  const now = Date.now();
  if (!store.state.membersCacheAt || (now - store.state.membersCacheAt) > store.ROSTER_CACHE_TTL) {
    try {
      await refreshMembers();
      store.state.membersCacheAt = now;
    } catch (err) {
      log.error('[members] Refresh failed:', err.message);
    }
  }
}

/* Fetches the live Discord guild roster and merges it into the persisted
   `members` store: existing squadron overrides and active pilots' history
   survive, new members are added, and members no longer in the guild are
   flagged inactive (never deleted) so their squadron assignment and any
   linked skill records are preserved. */
async function refreshMembers() {
  if (!DISCORD_BOT_TOKEN || !DISCORD_GUILD_ID) {
    log.warn('[members] DISCORD_BOT_TOKEN or DISCORD_GUILD_ID not set — cannot refresh from Discord');
    return;
  }

  const members = store.state.members;
  const discordRoles = store.state.discordRoles;

  log.debug('[members] Starting member refresh from Discord (guild=' + DISCORD_GUILD_ID + ')');

  /* Resolve role IDs → names */
  const guildRoles = await discordRequest('/guilds/' + DISCORD_GUILD_ID + '/roles');
  const roleIdToName = {};
  for (const r of guildRoles) roleIdToName[r.id] = r.name;
  log.debug('[members] Guild has ' + guildRoles.length + ' roles; configured mapping covers ' + Object.keys(discordRoles).length + ' role name(s)');

  const discordMembers = await fetchAllGuildMembers(DISCORD_GUILD_ID);

  const seenIds = new Set();
  let matchedCount = 0;
  let skippedCount = 0;

  for (const member of discordMembers) {
    if (!member.user || member.user.bot) continue;

    /* Scan all of the member's Discord roles.
       One role may supply the squadron, another may supply the role label —
       or a single role may supply both (backward compatible). */
    let squadron = '';
    let roleLabel = '';
    let anyMatch = false;
    for (const roleId of (member.roles || [])) {
      const roleName = roleIdToName[roleId];
      const mapping = roleName ? discordRoles[roleName] : null;
      if (!mapping) continue;
      anyMatch = true;
      if (!squadron && mapping.squadron) squadron = mapping.squadron;
      if (!roleLabel && mapping.role) roleLabel = mapping.role;
      if (squadron && roleLabel) break; /* both resolved — no need to continue */
    }
    if (anyMatch) matchedCount++; else skippedCount++;

    const id = member.user.id;
    const nick = member.nick || member.user.global_name || member.user.username || '';
    const callsign = store.parseCallsign(nick);

    seenIds.add(id);
    const existing = members[id] || {};
    members[id] = {
      ...existing,                                                /* preserves squadronOverride, if any set */
      id,
      callsign,
      nick,
      username: (member.user.username || '').toLowerCase(),        /* discord @username — always lowercase */
      globalName: (member.user.global_name || ''),                 /* discord display name */
      autoRole: roleLabel,
      autoSquadron: squadron,
      matched: anyMatch,
      active: true,
      lastSeen: new Date().toISOString(),
    };
  }

  /* Anyone previously known but absent from this fetch has left the guild —
     flag inactive rather than deleting, so squadron history is preserved. */
  for (const id of Object.keys(members)) {
    if (!seenIds.has(id)) members[id].active = false;
  }

  store.saveJSON(store.MEMBERS_FILE, members);
  log.debug('[members] Refresh complete — matched: ' + matchedCount + ', unmatched: ' + skippedCount + ', total known: ' + Object.keys(members).length);
}

module.exports = {
  DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, APPLY_CHANNEL_ID, GRADING_CHANNEL_ID,
  discordRequest, discordPost, discordPatch, discordDelete,
  fetchAllGuildMembers, ensureMembersFresh, refreshMembers,
};
