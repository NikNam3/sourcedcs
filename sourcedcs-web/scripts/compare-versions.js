'use strict';
/* Compares two versions of the website on copies of one data directory: every GET
   route, as an admin, as up to 12 known accounts and without a login. Prints only
   the paths that differ, never a body. Nothing leaves this machine (no Discord, no
   SOT), and the copies are deleted at the end. Ports 7101 and 7102.

     node scripts/compare-versions.js <old web dir> <new web dir> <data dir>

   <old web dir>: a fresh copy without data/ (git archive <commit> sourcedcs-web
   sot-client | tar -x -C <dir>, then link node_modules). */
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const [oldDir, newDir, data] = process.argv.slice(2);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-versions-'));
const children = [];
const jwt = p => 'h.' + Buffer.from(JSON.stringify(p)).toString('base64url') + '.s';
const read = f => { try { return JSON.parse(fs.readFileSync(path.join(data, f), 'utf8')); } catch { return null; } };
const accounts = Object.keys(read('pilot-registry.json') || {});
const members = Object.keys(read('members.json') || {});
const who = { admin: jwt({ sub: accounts.includes('u-admin') ? 'u-admin' : accounts[0], name: 'Admin Name', roles: ['admin'] }), nobody: null };
/* every known account as a plain member, 12 at most */
accounts.slice(0, 12).forEach((sub, i) => { who['member' + i] = jwt({ sub, name: (read('pilot-registry.json')[sub] || {}).name, roles: [] }); });
const paths = ['/health', '/releases/latest', '/applications', '/booking-resources', '/bookings', '/discord-roles', '/events', '/flight-plans', '/flight-plans/config', '/fpl1801', '/gallery', '/hero-image', '/grading-requests', '/members', '/my-squadron', '/role-labels', '/role-sort-order', '/roster', '/skill-grades', '/skill-pilots', '/skill-pilots-squadrons', '/skill-tree', '/squadrons', '/airspaces/theaters',
  ...['daily', 'weekly', 'hourly', 'x'].flatMap(m => [30, 90, 365].map(r => '/voice-activity/overview?mode=' + m + '&range=' + r)),
  ...(read('squadrons.json') || []).map(s => '/squadrons/' + s.id), '/squadrons/nope'];
const perMember = [...members, 'nope'].flatMap(id => ['/activity-score/' + id, '/voice-activity/member/' + id]);
const perAccount = [...accounts, 'nope'].map(a => '/skill-grades/' + a);
const clean = v => JSON.stringify(v, (k, x) => (k === 'updatedAt' || (k === 'time' || k === 'uptime' || k === 'ts') ? undefined : x));

async function serve(name, dir, port) {
  const target = path.join(work, name); fs.cpSync(data, target, { recursive: true });
  const env = { PATH: process.env.PATH, HOME: os.homedir(), DATA_DIR: target, PORT: String(port) };
  const out = fs.openSync(path.join(work, name + '.log'), 'w');
  if (!fs.readFileSync(path.join(dir, 'store.js'), 'utf8').includes('process.env.DATA_DIR')) {
    const link = path.join(dir, 'data'); /* a version without DATA_DIR */
    const there = fs.lstatSync(link, { throwIfNoEntry: false });
    if (there && !there.isSymbolicLink()) throw new Error(link + ' exists: use a copy of the old version without data/');
    if (there) fs.unlinkSync(link);
    fs.symlinkSync(target, link);
  }
  const child = spawn('node', ['server.js'], { cwd: dir, env, stdio: ['ignore', out, out] });
  children.push(child);
  for (let i = 0; i < 100; i++) { try { await fetch('http://127.0.0.1:' + port + '/api/health'); return child; } catch { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error(name + ' did not start');
}
(async () => {
  const a = await serve('old', oldDir, 7101), b = await serve('new', newDir, 7102);
  await new Promise(r => setTimeout(r, 500));
  let compared = 0; const differ = [];
  const get = async (port, p, token) => { const r = await fetch('http://127.0.0.1:' + port + '/api' + p, { headers: token ? { Authorization: 'Bearer ' + token } : {} }); const t = await r.text(); let v; try { v = JSON.parse(t); } catch { v = t; } return r.status + ' ' + clean(v); };
  const shape = p => p.replace(/(activity-score|member|skill-grades|squadrons)\/.+/, '$1/:id');
  for (const [name, token] of Object.entries(who)) {
    for (const p of name === 'admin' ? [...paths, ...perMember, ...perAccount] : paths) {
      compared += 1;
      const [x, y] = [await get(7101, p, token), await get(7102, p, token)];
      if (/^429/.test(x) || /^429/.test(y)) throw new Error('rate limited at ' + compared);
      if (x !== y) differ.push(shape(p) + ' (' + name + ', ' + x.slice(0, 3) + ' / ' + y.slice(0, 3) + ')');
      if (compared % 240 === 0) await new Promise(r => setTimeout(r, 61000));
    }
  }
  console.log('compared ' + compared + ', different ' + differ.length); for (const d of new Set(differ)) console.log('  ' + d);
  const codes = []; for (const c of [a, b]) { c.kill('SIGTERM'); codes.push(await new Promise(r => c.on('exit', r))); }
  console.log('exit codes', codes.join(' '));
  for (const n of ['old', 'new']) console.log(n + ' log errors: ' + fs.readFileSync(path.join(work, n + '.log'), 'utf8').split('\n').filter(l => /error|failed|exception/i.test(l)).length);
})().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => {
  for (const c of children) c.kill();
  fs.rmSync(work, { recursive: true, force: true });
});
