// node soldier.mjs: a tow bar carried by one hidden soldier instead of a truck: it rolls 12 m forward and back.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const a = [15, 4], b = [27, 4];
const v = await rig(s, 'sbar', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, a, { base: 'Soldier M4' });
await s.note('Tow bar on a hidden soldier, toward the bow of the static jet: it rolls 12 m forward and back', 20);
await nap(5000);
await s.drive('sbar', v, [a, b, a, b, a], { speed: 1.5 });
await nap(36000);
console.log(await s.hook('return "err "..tostring(S.err)'));
process.exit(0);
