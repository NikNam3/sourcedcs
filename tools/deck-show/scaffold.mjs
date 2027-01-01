// node scaffold.mjs: does a load count another static under it? Runs native/attach/scaffold-test.lua, reads it 16 s later, cleans up.
import { readFileSync } from 'node:fs';
import { connect } from './dcs.mjs';
const d = connect(), nap = ms => new Promise(r => setTimeout(r, ms));
const clean = () => d.mission('local g=Group.getByName("SCAF") if g then g:destroy() end for _,n in ipairs({"SCAF-1","SCAF-2"}) do local o=StaticObject.getByName(n) if o then o:destroy() end end return net.lua2json({})');
await clean(); await nap(2000);
await d.mission(readFileSync('native/attach/scaffold-test.lua', 'utf8') + '\nreturn net.lua2json({started=true})');
await nap(17000);
console.log(await d.mission('return net.lua2json(SCAF or {none=true})'));
await clean();
process.exit(0);
