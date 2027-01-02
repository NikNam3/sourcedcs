// node armdemo.mjs [off]: a cold AI Hornet; a rear-steered forklift brings it two ammo boxes, forks first; as each is set down under the wing a Mk 82 appears on that pylon.
import { readFileSync } from 'node:fs';
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const d = connect(), FRONT = 0.97, BACK = 0.53, SPEED = 1.2;
const HER = 'local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() ';
const parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
const dropJet = () => d.mission('local g=Group.getByName("SHOW-arm") if g then g:destroy() end return net.lua2json({})');
const dropRig = async n => { await d.hook(`if SDCS_SHOW and SDCS_SHOW.movers then SDCS_SHOW.movers["${n}"]=nil end return "ok"`); await d.mission(`local o=StaticObject.getByName("SHOW-${n}-load") if o then o:destroy() end local g=Group.getByName("SHOW-${n}") if g then g:destroy() end return net.lua2json({})`); };
const off = async () => { for (const n of ['fk', 'b1', 'b2', 'fb']) await dropRig(n); await dropJet(); };
await off(); if (process.argv[2] === 'off') process.exit(0);
const MK82 = '{CLSID="{BCE4E030-38E9-423E-98ED-24BE3DA87C32}"}';
const jet = async pylons => {
  await dropJet(); await nap(600);
  await d.mission(HER + `local h=math.atan2(p.x.z,p.x.x) local id=u:getID()
local function wp(f,alt,v,kind,action,ship) return {x=p.p.x+p.x.x*f,y=p.p.z+p.x.z*f,alt=alt,alt_type="BARO",type=kind or "Turning Point",action=action or "Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=kind~=nil,linkUnit=ship,helipadId=ship,task={id="ComboTask",params={tasks={}}}} end
coalition.addGroup(u:getCountry(),Group.Category.AIRPLANE,{name="SHOW-arm",task="Nothing",uncontrolled=true,start_time=0,x=p.p.x,y=p.p.z,route={points={wp(0,18,70,"TakeOffParking","From Parking Area",id),wp(30000,1500,150)}},units={{name="SHOW-arm-1",type="FA-18C_hornet",skill="High",x=p.p.x,y=p.p.z,alt=18,alt_type="BARO",speed=0,heading=h,onboard_num="312",payload={pylons={${pylons}},fuel=2500,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
};
const s = await openStage(d, { at: [0, -2] });
await jet(''); await nap(6000);
const j = parse(await d.mission(HER + 'local w=Unit.getByName("SHOW-arm-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local q=w:getPosition() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({f=dx*p.x.x+dz*p.x.z,r=dx*p.z.x+dz*p.z.z,h=math.atan2(q.x.x*p.z.x+q.x.z*p.z.z,q.x.x*p.x.x+q.x.z*p.x.z)})'));
if (j.gone) throw new Error('no jet');
const ch = Math.cos(j.h), sh = Math.sin(j.h), side = ch * j.r > 0 ? -1 : 1; // the wing that points inboard
const at = (x, y) => [j.f + x * ch - side * y * sh, j.r + x * sh + side * y * ch]; // x ahead of the jet's middle, y out from it
console.log('jet', j.f.toFixed(1), j.r.toFixed(1), 'heading', (j.h * 180 / Math.PI).toFixed(0), 'wing', side > 0 ? 'right' : 'left');
const GAP = JSON.parse(readFileSync('fork.json', 'utf8')).gap, IN = [j.h + side * -Math.PI / 2];
const X = -0.5, Y = [2.5, 3.6], LANE = [X, -5], STOCK = 11, PYLON = side > 0 ? [7, 8] : [3, 2];
const boxes = [];
for (const [i, n] of ['b1', 'b2'].entries()) boxes.push(await rig(s, n, { type: 'ammo_cargo', shape: null, category: 'Cargos' }, at(LANE[i], STOCK)));
const fork = await rig(s, 'fk', { type: 'CV_59_H60', category: 'ADEquipment' }, at(X, 15));
const u = [Math.cos(IN[0]), Math.sin(IN[0])]; // toward the jet
const hold = (name, v, pts, extra) => d.hook(`SDCS_SHOW.drive("${name}",{id=${v.id},path={${pts.map(([f, r]) => `{${f.toFixed(3)},${r.toFixed(3)}}`)}},${extra}}) return "ok"`);
for (const [i, n] of ['b1', 'b2'].entries()) await hold(n, boxes[i], [at(LANE[i], STOCK), at(LANE[i], STOCK)], `speed=0,lower=${boxes[i].lower},face=0`);
const front = (x, y) => { const [f, r] = at(x, y); return [f + FRONT * u[0], r + FRONT * u[1]]; };
const stand = front(X, 15);
await hold('fk', fork, [stand, [stand[0] + 0.01 * u[0], stand[1] + 0.01 * u[1]]], `speed=0,lower=${fork.lower},axles={${FRONT},${BACK}},rearSteer=true`);
/** the front axle's path from (x0,y0) to (x1,y1) of the forklift's middle: straight, or a smooth change of lane over the first `over` of the way */
const path = (x0, y0, x1, y1, over = 1) => Array.from({ length: 41 }, (_, k) => { const t = k / 40, e = Math.min(1, t / over), m = (1 - Math.cos(Math.PI * e)) / 2; return front(x0 + (x1 - x0) * m, y0 + (y1 - y0) * t); });
const len = p => p.slice(1).reduce((a, q, k) => a + Math.hypot(q[0] - p[k][0], q[1] - p[k][1]), 0);
const drive = async (p, back = false, carry) => {
  const time = len(p) / SPEED;
  if (carry) { // the box sits GAP ahead of the middle, along the way the forklift points, and never turns
    const pts = p.map((q, k) => { const a = p[Math.max(0, k - 1)], b = p[Math.min(p.length - 1, k + 1)], h = Math.atan2(b[1] - a[1], b[0] - a[0]); return [q[0] + (GAP - FRONT) * Math.cos(h), q[1] + (GAP - FRONT) * Math.sin(h)]; });
    await hold(carry.name, carry.box, pts, `speed=${len(pts) / time},lower=${carry.height},face=0`);
  }
  await hold('fk', fork, p, `speed=${SPEED},lower=${fork.lower},back=${back},axles={${FRONT},${BACK}},rearSteer=true`);
  await nap(time * 1000 + 900);
};
const lift = async (c, up) => { for (let i = 1; i <= 8; i++) { c.height = c.box.lower - 0.25 * (up ? i : 8 - i) / 8; await d.hook(`SDCS_SHOW.movers["${c.name}"].lower=${c.height} return "ok"`); await nap(100); } await nap(500); };
await s.note('ARMING DEMO: cold Hornet 312, a forklift and two ammo boxes inboard of it. Starts in 20 seconds.', 18); await nap(20000);
const loaded = [];
for (const [i, n] of ['b1', 'b2'].entries()) {
  const c = { name: n, box: boxes[i], height: boxes[i].lower };
  const from = i === 0 ? [X, 15] : [LANE[1], 15];
  if (i === 1) await drive(path(X, 9, LANE[1], 15), true);
  await drive(path(from[0], from[1], LANE[i], STOCK + GAP));
  await lift(c, true);
  await drive(path(LANE[i], STOCK + GAP, X, Y[i] + GAP, i === 0 ? 1 : 0.75), false, c);
  await lift(c, false);
  await drive(path(X, Y[i] + GAP, X, 9), true);
  await nap(800); await dropRig(n);
  loaded.push(`[${PYLON[i]}]=${MK82}`); await jet(loaded.join(','));
  console.log('loaded pylon', PYLON[i]);
  await nap(3000);
}
await s.note('ARMING DONE: two Mk 82 on the inboard wing?', 20);
process.exit(0);
