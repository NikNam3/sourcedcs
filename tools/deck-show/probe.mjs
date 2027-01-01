// node probe.mjs: the tow of T02 again, printing every 2 s where the server has the jet and the tractor, and what the last report said.
import { connect } from './dcs.mjs';
import { openStage, nap, q } from './stage.mjs';
const s = await openStage(connect(), { at: [-48, 6], jet: 'CRCDECK-CVN72-310' });
const j = await s.jet(), h = (j.h * Math.PI) / 180;
const t = await s.vehicle('tractor', 'P20_drivable', [j.f + 8.6 * Math.cos(h), j.r + 8.6 * Math.sin(h)], j.h + 180);
await nap(1200);
await s.rider('tractor-load', t, { type: 'AS32-31A', category: 'ADEquipment' });
const look = () => s.hook(`local jet="" for _,o in ipairs(net.json2lua(SOURCE_GROUND.call('{"do":"deckLook"}')).objects or {}) do if o.id==${j.id} then jet=string.format("%.1f %.1f h %.1f",o.f or 0,o.r or 0,o.h or 0) end end
return "jet "..jet.." | tractor "..tostring(S.d.carat(${t.id})).." | told: "..tostring(S.told).." | err "..tostring(S.err)`);
console.log('jet at start', j.f.toFixed(1), j.r.toFixed(1), 'h', j.h.toFixed(1));
console.log('spawned:', await look());
await s.hook('if not S.isProbed then S.isProbed=true local t=S.d.tell S.d.tell=function(...) local a=t(...) local x={...} S.told=string.format("f %.1f y %.2f r %.1f -> %s",x[3],x[4],x[5],tostring(a)) return a end end return "ok"');
await nap(8000);
await s.hook(`S.tow("tractor",{id=${t.id},jet=${j.id},lower=2.43,gear=5.4,bar=3.2}) return "towing"`);
const to = m => [j.f + m * Math.cos(h), j.r + m * Math.sin(h), j.h];
await s.roll(j, [[to(0), to(15)], [to(15), to(0)]]);
for (let i = 0; i < 12; i++) { await nap(2000); console.log(await look()); }
await s.clear();
process.exit(0);
