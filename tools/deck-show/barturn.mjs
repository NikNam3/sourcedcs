// node barturn.mjs: the saved turning method (P02): walk forward of the spot; told half way round (sync_final_pos), walk straight aft onto it. Ends facing aft, back to the bar.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const f = -42.74, r = 4, k = (await s.men()).findIndex(x => x.name === 'yellow-12');
const at = async () => (await s.men())[k];
const there = async tf => { for (let i = 0; i < 150; i++) { const p = await at(); if (Math.hypot(p.f - tf, p.r - r) < 0.3) break; await nap(200); } await nap(2500); };
await s.hook('S.f2=S.f2 or package.loadlib(lfs.writedir()..[[Scripts\\SourceGround\\showface2.dll]],"luaopen_trial")() return tostring(S.f2 ~= nil)');
await s.note('He walks forward along the bar, turns, walks back to its end. Then: is his BACK to the bar?', 40);
await s.walk(k, [f + 4, r], 0); await there(f + 4);
const p = await at();
console.log(await s.hook(`local said=S.f2.face(${s.ids.obj},${k},${-Math.PI / 2},1,${p.f},20.149,${p.r}) return said.." | "..S.d.walk(${s.ids.obj},${k},${f},${r},${Math.PI},1,0)`));
await there(f);
const q = await at(); console.log('ended', q.f.toFixed(2), q.r.toFixed(2));
process.exit(0);
