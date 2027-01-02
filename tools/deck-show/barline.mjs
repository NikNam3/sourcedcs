// node barline.mjs: the man goes 6 m forward of the aft end on the bar's own line, waits, then walks straight aft to the aft end: in line, facing aft, bar behind him.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const f = -42.74, r = 4, k = (await s.men()).findIndex(x => x.name === 'yellow-12');
const where = async () => { const p = (await s.men())[k]; return [p.f.toFixed(2), p.r.toFixed(2)]; };
await s.walk(k, [f + 8, r], 0); await nap(13000); console.log('start', ...(await where()));
await s.walk(k, [f, r], 0); await nap(13000); console.log('end', ...(await where()));
await s.note('Did you see him walk forward and back? Is his BACK to the bar now?', 30);
process.exit(0);
