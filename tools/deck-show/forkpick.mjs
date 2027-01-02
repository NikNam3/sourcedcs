// node forkpick.mjs [off]: a forklift fetches an ammo box, carries it 8 m, sets it down, backs off, and back again, for ever. fork.json (gap = box ahead of the forklift's middle, lift = height, m) is read each round.
import { readFileSync } from 'node:fs';
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const d = connect();
const off = async () => {
  await d.mission(`for _,n in ipairs({"fk","fb"}) do local o=StaticObject.getByName("SHOW-"..n.."-load") if o then o:destroy() end local g=Group.getByName("SHOW-"..n) if g then g:destroy() end end return net.lua2json({})`);
  await d.hook('if SDCS_SHOW and SDCS_SHOW.movers then SDCS_SHOW.movers.fk=nil SDCS_SHOW.movers.fb=nil end return "off"');
};
await off(); if (process.argv[2] === 'off') process.exit(0);
const s = await openStage(d, { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
const R = -6, A = 2, B = 12, tune = () => JSON.parse(readFileSync('fork.json', 'utf8'));
let { gap } = tune();
const lift = await rig(s, 'fk', { type: 'CV_59_H60', category: 'ADEquipment' }, s.spot(A - gap - 5, R));
const box = await rig(s, 'fb', { type: 'ammo_cargo', shape: null, category: 'Cargos' }, s.spot(A, R));
const DOWN = box.lower;
const move = async (name, v, from, to, back = false) => { await s.drive(name, v, [s.spot(from, R), s.spot(to, R)], { speed: 1, back, lower: name === 'fb' ? height : v.lower }); };
let height = DOWN;
const raise = async up => { for (let i = 1; i <= 10; i++) { height = DOWN - tune().lift * (up ? i : 10 - i) / 10; await d.hook(`SDCS_SHOW.movers.fb.lower=${height} return "ok"`); await nap(100); } };
const wait = m => nap(m * 1000 + 1000);
await s.note('FORKLIFT and one ammo box, amidships port of the island: it fetches the box, carries it, sets it down.', 30);
let here = A - gap - 5, boxAt = A, to = B;
for (;;) {
  gap = tune().gap;
  const dir = to > boxAt ? 1 : -1;
  // drive up behind the box (the forks point the way it drives)
  await move('fk', lift, here, boxAt - dir * gap); await wait(Math.abs(boxAt - dir * gap - here));
  await raise(true); await nap(600);
  await move('fk', lift, boxAt - dir * gap, to - dir * gap); await move('fb', box, boxAt, to); await wait(Math.abs(to - boxAt));
  await raise(false); await nap(600);
  here = to - dir * (gap + 3);
  await move('fk', lift, to - dir * gap, here, true); await wait(3);
  boxAt = to;
  // go round to the other side of the box and take it back
  to = boxAt === B ? A : B;
  const dir2 = to > boxAt ? 1 : -1, start = boxAt - dir2 * (gap + 3);
  await move('fk', lift, here, here); await s.drive('fk', lift, [s.spot(here, R), s.spot(here, R - 4), s.spot(start, R - 4), s.spot(start, R)], { speed: 1.5 });
  await nap((8 + Math.abs(start - here)) / 1.5 * 1000 + 1500); here = start;
}
