// node wandparked.mjs park | send [--yes-send] | off : a cold Hornet that never starts, and brown-14's recorded messages (taxi.jsonl) sent again with its number in them.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
const [what = 'park', flag] = process.argv.slice(2), d = connect();
const parse = x => { while (typeof x === 'string') x = JSON.parse(x); return x; };
const HER = 'local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() ';
const off = () => d.mission('local g=Group.getByName("SHOW-wj") if g then g:destroy() end return net.lua2json({})');
const jet = async () => parse(await d.mission(HER + 'local w=Unit.getByName("SHOW-wj-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z return net.lua2json({id=w.id_,f=math.floor(dx*p.x.x+dz*p.x.z),r=math.floor(dx*p.z.x+dz*p.z.z)})'));
if (what === 'off') { await off(); process.exit(0); }
if (what === 'park') {
  await off(); await nap(1500);
  await d.mission(HER + `local h=math.atan2(p.x.z,p.x.x) local id=u:getID()
local function wp(f,alt,v,kind,action,ship) return {x=p.p.x+p.x.x*f,y=p.p.z+p.x.z*f,alt=alt,alt_type="BARO",type=kind or "Turning Point",action=action or "Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=kind~=nil,linkUnit=ship,helipadId=ship,task={id="ComboTask",params={tasks={}}}} end
coalition.addGroup(u:getCountry(),Group.Category.AIRPLANE,{name="SHOW-wj",task="Nothing",uncontrolled=true,start_time=0,x=p.p.x,y=p.p.z,route={points={wp(0,18,70,"TakeOffParking","From Parking Area",id),wp(30000,1500,150)}},units={{name="SHOW-wj-1",type="FA-18C_hornet",skill="High",x=p.p.x,y=p.p.z,alt=18,alt_type="BARO",speed=0,heading=h,onboard_num="311",payload={pylons={},fuel=2500,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
  await nap(8000);
}
const j = await jet(); if (j.gone) throw new Error('no jet');
const s = await openStage(d, { at: [0, -2] });
const men = await s.men(), m = men.find(x => x.name === 'brown-14');
console.log('jet', j, 'hex', j.id.toString(16).padStart(8, '0'), '| brown-14 at', m && `f ${m.f} r ${m.r}`);
const now = j.id.toString(16).padStart(8, '0'), copy = '/tmp/claude-1000/s/973233261641/scratchpad/taxi-parked.jsonl';
const text = readFileSync('taxi.jsonl', 'utf8');
writeFileSync(copy, text.replace(/"hex":"([0-9a-f]+)"/g, (_, h) => `"hex":"${h.replaceAll('01025801', now)}"`));
const notes = (process.env.NOTES ?? '0 1 3 5 34 782 800 808').split(' ');
if (what === 'send') console.log(execFileSync('node', ['wandrec.mjs', 'again', copy, ...notes, ...(flag === '--yes-send' ? ['--yes-send'] : [])], { encoding: 'utf8', timeout: 90000 }));
process.exit(0);
