// node mark.mjs [metres]: a white tyre where the test jet's nose wheel should be: DCS's 2.99 m ahead of its middle, on its middle line.
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const at = Number(process.argv[2] ?? 2.985);
const s = await openStage(connect(), { at: [-48, -14], jet: 'CRCDECK-CVN72-310' });
const j = await s.jet(), h = (j.h * Math.PI) / 180;
console.log(JSON.stringify(await s.object('mark', [j.f + at * Math.cos(h), j.r + at * Math.sin(h)], { type: 'White_Tyre', shape: 'H-tyre_W', category: 'Fortifications' })), 'at', (j.f + at * Math.cos(h)).toFixed(2), (j.r + at * Math.sin(h)).toFixed(2));
process.exit(0);
