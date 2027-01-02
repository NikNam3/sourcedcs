// node litman.mjs: the walking man whose wands the server's copy shows lit (brown-2-4) gets a white box and walks to behind amidships.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const m = (await s.men()).find(x => x.name === 'brown-2-4'), to = [-40, 4];
await s.hook('S.movers.wover=nil return "ok"');
await s.mission('local o=StaticObject.getByName("SHOW-wover-load") if o then o:destroy() end local g=Group.getByName("SHOW-wover") if g then g:destroy() end return net.lua2json({})');
const box = await rig(s, 'wover', { type: 'Cargo06', shape: 'M92_Cargo06', category: 'Fortifications' }, [m.f, m.r], { base: 'Soldier M4' });
await s.hook(`S.over("wover",{id=${box.id},man=${m.k},ship=${s.ids.obj},lower=${(box.lower - 3).toFixed(2)}}) return "marked"`);
await s.note('Brown shirt under the WHITE BOX (port side, forward of amidships): are his wands LIT? In 15 s he walks aft.', 25); await nap(15000);
await s.walk(m.k, to, 0);
await s.note('He walks aft of amidships: do the wands stay lit while he walks and stands?', 60);
await nap(45000);
process.exit(0);
