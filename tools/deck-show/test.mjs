// Offline: every step runs against a make-believe DCS; each Lua text it would send is parsed by luac. Nothing leaves this machine.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import assert from 'node:assert';

globalThis.setTimeout = (fn => (f, ms, ...a) => fn(f, 0, ...a))(setTimeout); // the steps wait for players; here they do not
const { FEATURES, catalogue } = await import('./show.mjs');
const { openStage } = await import('./stage.mjs');

const sent = [];
const answer = lua => {
  sent.push(lua);
  if (lua.includes('roll=math.abs') && !lua.includes('obj=')) return { roll: 0 };
  if (lua.includes('roll=math.abs')) return { obj: 1, unit: 2, name: 'x', roll: 0 };
  if (lua.includes('S.d.men')) return Array.from({ length: 24 }, (_, k) => `| ${k} white${k} ph0 st0 ${k} 20.1 ${k} `).join('');
  if (lua.includes('"hello"')) return { mission: 5 };
  if (lua.includes('dostring_in')) return 'done';
  if (lua.includes('o[#o+1]=')) return [9];
  const type = lua.match(/units=\{\{name=n\.\."-1",type="([^"]+)"/)?.[1];
  return { id: 7, unit: 8, type, f: 1, r: 2, h: 0, x: 1, y: 2, z: 3, lat: 1, lon: 2, made: true, ride: 7.4 };
};
const dcs = { mission: async l => answer(l), hook: async l => answer(l), radio: async () => ({}) };
const s = await openStage(dcs, { at: [-48, 6], jet: 'J' });
for (const f of FEATURES) if (f.run) await f.run(s, { unit: 'U', ai: 'A', cat: 1 });
await s.clear([{ k: 1, f: 0, r: 0 }]);

const dir = new URL('./.luacheck/', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const files = [...new Set(sent), readFileSync(new URL('stage.lua', import.meta.url), 'utf8')].map((lua, i) => { writeFileSync(`${dir}${i}.lua`, lua); return `${dir}${i}.lua`; });
execFileSync('nix', ['shell', 'nixpkgs#lua5_1', '-c', 'sh', '-c', 'for f in "$@"; do luac -p "$f" || exit 1; done', 'sh', ...files], { stdio: 'inherit' });
rmSync(dir, { recursive: true });

assert.equal(new Set(FEATURES.map(f => f.id)).size, FEATURES.length, 'ids are unique');
for (const f of FEATURES) assert.ok(f.title && f.sees && f.how && f.from && ['SEEN', 'SERVER', 'UNTRIED', 'NONE'].includes(f.status), f.id);
for (const f of FEATURES) assert.ok(f.run || f.status === 'NONE' || f.id === 'A07', `${f.id} has no test`);
assert.ok(catalogue().includes('## Audio'));
console.log(`ok: ${FEATURES.length} features, ${FEATURES.filter(f => f.run).length} with a test, ${files.length} Lua texts parse`);
process.exit(0);
