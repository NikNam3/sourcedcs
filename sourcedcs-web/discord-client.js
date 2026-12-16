'use strict';
const log = require('./logger');

/* Discord REST client (guild members/roles, posting/editing/deleting
   messages) and the roster refresh — pulled out of server.js. Sibling to
   discord-gateway.js, which covers the *other* half of Discord integration
   (the voice-activity Gateway websocket). */

const auth = require('./auth');
const store = require('./store');
const members = require('./records/members');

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

let refreshedAt = 0;

/* Makes the next ensureMembersFresh() ask Discord again. */
function expireMembers() {
  refreshedAt = 0;
}

/* Refreshes the members when the last refresh is too old. */
async function ensureMembersFresh() {
  if (refreshedAt && Date.now() - refreshedAt <= store.ROSTER_CACHE_TTL) return;
  try {
    await refreshMembers();
  } catch (err) {
    log.error('[members] Refresh failed:', err.message);
  }
}

/* Reads the guild's members and hands them to records/members.js. Throws when
   Discord does not answer or the members cannot be saved. */
async function refreshMembers() {
  if (!DISCORD_BOT_TOKEN || !DISCORD_GUILD_ID) {
    log.warn('[members] DISCORD_BOT_TOKEN or DISCORD_GUILD_ID not set — cannot refresh from Discord');
    refreshedAt = Date.now();
    return;
  }
  log.debug('[members] Starting member refresh from Discord (guild=' + DISCORD_GUILD_ID + ')');

  const guildRoles = await discordRequest('/guilds/' + DISCORD_GUILD_ID + '/roles');
  const nameOf = new Map(guildRoles.map(r => [r.id, r.name]));
  const guildMembers = (await fetchAllGuildMembers(DISCORD_GUILD_ID))
    .filter(m => m.user && !m.user.bot)
    .map(m => ({
      id: m.user.id,
      nick: m.nick,
      username: m.user.username,
      globalName: m.user.global_name,
      roles: (m.roles || []).map(id => ({ id, name: nameOf.get(id) })),
    }));

  const sent = await members.sync(guildMembers);
  if (!sent.ok) throw new Error(sent.error);
  refreshedAt = Date.now();
  const { matched, unmatched, known } = sent.result;
  log.debug('[members] Refresh complete — matched: ' + matched + ', unmatched: ' + unmatched + ', total known: ' + known);
}

module.exports = {
  DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, APPLY_CHANNEL_ID, GRADING_CHANNEL_ID,
  discordRequest, discordPost, discordPatch, discordDelete,
  fetchAllGuildMembers, ensureMembersFresh, refreshMembers, expireMembers,
};
