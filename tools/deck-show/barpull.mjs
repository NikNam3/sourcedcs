// node barpull.mjs: the layout the human confirmed, moving: the man pulls the tow bar 20 m aft. His back to it, the bar's 2.49 m end toward him, bar middle 2.74 m behind him.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const r = 4, D = 2.74, V = 1.68, k = (await s.men()).findIndex(x => x.name === 'yellow-12');
const clear = () => s.mission(`for _,n in ipairs({"SHOW-end-bar","SHOW-end-ring","SHOW-end-fork","SHOW-obar-load"}) do local o=StaticObject.getByName(n) if o then o:destroy() end end local g=Group.getByName("SHOW-obar") if g then g:destroy() end return net.lua2json({})`);
const a = (await s.men())[k].f, b = a - 20; // aft
try {
  const bar = await rig(s, 'obar', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [a + D, r + 6], { base: 'Soldier M4', deg: 180 });
  await s.mission(`for _,n in ipairs({"SHOW-end-bar","SHOW-end-ring","SHOW-end-fork"}) do local o=StaticObject.getByName(n) if o then o:destroy() end end return net.lua2json({})`);
  await s.drive('obar', bar, [[a + D, r], [a + D, r]], { speed: 0, back: true });
  await s.note('The man PULLS the tow bar 20 m toward the stern, in 6 s.', 20); await nap(6000);
  await s.walk(k, [b, r], 180);
  for (let i = 0; i < 60; i++) { if (a - (await s.men())[k].f > 0.15) break; await nap(100); }
  await s.drive('obar', bar, [[a + D, r], [b + D, r]], { speed: V, back: true });
  await nap(25000);
  await s.note('Stopped. Back to the bar, and in the right place?', 30); await nap(20000);
} finally { await s.hook('S.movers.obar=nil return "ok"'); await clear(); }
process.exit(0);
