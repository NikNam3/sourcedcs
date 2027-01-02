// node wandone.mjs [NAME]: one idle taxi shirt gets a white box; after 15 s the "wands on" crew event (6) is sent for him. Only with nobody but the owner on.
import { execFileSync } from 'node:child_process';
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const name = process.argv[2] ?? 'yellow-12';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const players = String(await s.hook('local r={} for _,i in ipairs(net.get_player_list() or {}) do r[#r+1]=net.get_player_info(i,"name") end return table.concat(r,"\\n")')).split('\n').filter(n => !/^(Server|TEST_PLAYER)$/.test(n.trim()));
if (players.length) { console.log('others are on:', players.length); process.exit(1); }
const m = (await s.men()).find(x => x.name === name);
await s.mission('local o=StaticObject.getByName("SHOW-wbox-load") if o then o:destroy() end local g=Group.getByName("SHOW-wbox") if g then g:destroy() end return net.lua2json({})');
const box = await rig(s, 'wbox', { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }, [m.f, m.r], { base: 'Soldier M4' });
await s.hook(`S.over("wbox",{id=${box.id},man=${m.k},ship=${s.ids.obj},lower=${(box.lower - 3).toFixed(2)}}) return "marked"`);
console.log(name, 'at', m.f.toFixed(0), m.r.toFixed(0));
await s.note('Yellow shirt under the WHITE BOX: wands dark now? In 20 s we send "wands on".', 20); await nap(20000);
console.log(execFileSync('node', ['wandsend.mjs', 'send', name, '6', '--yes-send'], { encoding: 'utf8' }));
await s.note('SENT. Are his wands LIT now?', 40);
process.exit(0);
