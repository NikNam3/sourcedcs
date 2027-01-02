// node rekneel.mjs: the man beside the nose of the F-14 is told to kneel again, both ways, 25 s each.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const m = (await s.men()).filter(x => x.name === 'yellow-04').sort((a, b) => Math.hypot(a.f + 9, a.r - 30.4) - Math.hypot(b.f + 9, b.r - 30.4))[0];
console.log('yellow-04 at', m.f, m.r);
await s.hook('S.f3=S.f3 or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showsign.dll]],"luaopen_trial")() return "ok"');
await s.note("He steps back 2 m, walks up again, then kneels", 20); await s.walk(m.k, [-9, 28], 180); await nap(8000); await s.walk(m.k, [-9, 30.4], 180); await nap(9000);
for (const [way, g] of [[1, 6]]) { await s.note(`The man beside the NOSE: kneel, way ${way}. Is he down?`, 25); console.log(await s.hook(`return S.f3.sign(${s.ids.obj},${m.k},${g},1,0,25,1)`)); await nap(30000); }
process.exit(0);
