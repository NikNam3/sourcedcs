'use strict';
/* The route-test harness: the real routers over a real express app on an
   ephemeral port, on a private DATA_DIR (scripts/isolate-test-env.mjs).
   Each boot starts from `files` ({'events.json': [...]}) with the website's own
   modules loaded anew, so no state, rate limit or env value survives from the
   boot before. A test therefore requires app modules through `req` only.
   `sot` is this boot's SOT client (test/helpers/fake-sot.js). */
const fs = require('fs');
const path = require('path');
const express = require('express');

const ROOT = path.join(__dirname, '..', '..');

const jwt = (payload) => 'h.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.s';
const tokens = {
  member: jwt({ sub: 'u-member', name: 'Member', roles: ['member'] }),
  member2: jwt({ sub: 'u-member2', name: 'Member Two', roles: ['member'] }),
  admin: jwt({ sub: 'u-admin', name: 'Admin Name', roles: ['admin'] }),
  lead: jwt({ sub: 'u-lead', name: 'Lead', roles: [{ name: 'squadronlead' }] }),
};

const req = (name) => require(path.join(ROOT, name));

function forgetAppModules() {
  for (const file of Object.keys(require.cache)) {
    const rel = path.relative(ROOT, file);
    if (rel.startsWith('..') || rel.startsWith('node_modules') || rel.startsWith('test' + path.sep)) continue;
    delete require.cache[file];
  }
}

/* Empties DATA_DIR of JSON and writes the given files. */
function writeData(files) {
  const dir = process.env.DATA_DIR;
  if (!dir) throw new Error('DATA_DIR is not set: run the tests with `npm test`');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) {
    if (name.includes('.json')) fs.rmSync(path.join(dir, name));
  }
  for (const [name, value] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
}

function setEnv(env) {
  const before = Object.keys(env).map(key => [key, process.env[key]]);
  Object.assign(process.env, env);
  return () => {
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

async function boot({ files = {}, routers, env = {}, sot = null }) {
  writeData(files);
  const restoreEnv = setEnv(env);
  forgetAppModules();
  req('sot').setSotForTest(sot);

  const app = express();
  app.use(express.json());
  for (const name of routers) app.use('/api', req('routes/' + name));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api';

  async function call(method, urlPath, token, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(base + urlPath, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, headers: res.headers };
  }

  function stop() {
    server.closeAllConnections();
    server.close();
    restoreEnv();
  }

  return { call, req, stop };
}

/* Waits until `check` gives a truthy value, for work a route does after it has answered. */
async function until(check, what = 'the condition') {
  for (let i = 0; i < 200; i++) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('timed out waiting for ' + what);
}

module.exports = { boot, tokens, jwt, writeData, until };
