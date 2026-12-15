'use strict';
/* Discord's side of a roster refresh, for a `boot` with DISCORD_ENV. `guild` is
   {roles: [{id, name}], members: [...]} in Discord's shapes; `calls` are the
   paths asked for; `hold()` keeps the member list back until the returned
   function is called; `fail` makes every call an HTTP 500. */
const DISCORD_ENV = { DISCORD_BOT_TOKEN: 't', DISCORD_GUILD_ID: 'g' };

function fakeDiscord(h, guild) {
  const fake = { guild, calls: [], fail: false, hold };
  let held = Promise.resolve();
  function hold() {
    let release;
    held = new Promise((resolve) => { release = resolve; });
    return release;
  }
  h.req('auth').rawRequest = async ({ path }) => {
    fake.calls.push(path);
    if (fake.fail) return { statusCode: 500, headers: {}, raw: 'down' };
    if (path.includes('/members?')) await held;
    const body = path.endsWith('/roles') ? fake.guild.roles : fake.guild.members;
    return { statusCode: 200, headers: {}, raw: JSON.stringify(body) };
  };
  return fake;
}

const guildMember = (id, nick, roles = [], user = {}) => ({ nick, roles, user: { id, username: 'User' + id, global_name: 'Global' + id, ...user } });

module.exports = { DISCORD_ENV, fakeDiscord, guildMember };
