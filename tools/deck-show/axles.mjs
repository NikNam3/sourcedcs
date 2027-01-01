// node axles.mjs <front> <back> <side>: four white tyres at a guess of the standing vehicle's wheels (metres ahead of its middle, behind it, to each side)
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const [front, back, side] = process.argv.slice(2).map(Number);
const s = await openStage(connect(), { at: [-17, 6], jet: 'CRCDECK-CVN72-310' });
const [f, r, h] = (await s.hook(`local m=S.movers["${process.env.VEH ?? "veh"}"] return m.at[1].." "..m.at[2].." "..m.at[3]`)).split(' ').map(Number);
console.log('vehicle f', f.toFixed(2), 'r', r.toFixed(2), 'heading', ((h * 180) / Math.PI).toFixed(0));
for (const [name, a, b] of [['w1', front, -side], ['w2', front, side], ['w3', -back, -side], ['w4', -back, side]]) {
  await s.object(name, [f + a * Math.cos(h) - b * Math.sin(h), r + a * Math.sin(h) + b * Math.cos(h)], { type: 'White_Tyre', shape: 'H-tyre_W', category: 'Fortifications' });
}
process.exit(0);
