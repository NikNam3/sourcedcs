// second attempt: the recipe of 2026-12-30 (launch.js): cold Hornet from spot 12 to catapult 2, engines on, taxi when the tower is ready, crew 2 (at home) gets the jet on its way and permission when it stands
import { connect } from '/home/nklx/dev/personal/local-stack/deck-show/dcs.mjs';
const d=connect(),nap=ms=>new Promise(r=>setTimeout(r,ms)),ship=16777473,CAT=2,OK=/^(Server|TEST_PLAYER)$/;
const say=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);
const HER=`local u for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end local p=u:getPosition() `;
const note=(t,s)=>d.mission(`trigger.action.outText(${JSON.stringify(t)},${s}) return net.lua2json({})`);
const crew=b=>d.hook('return SDCS_SHOW.d.'+b);
const parse=x=>{while(typeof x==='string')x=JSON.parse(x);return x};
const look=()=>d.mission(HER+`local w=Unit.getByName("SHOW-ai-1") if not w then return net.lua2json({gone=true}) end local a=w:getPoint() local dx,dz=a.x-p.p.x,a.z-p.p.z local v,q=w:getVelocity(),u:getVelocity() return net.lua2json({id=w.id_,f=dx*p.x.x+dz*p.x.z,r=dx*p.z.x+dz*p.z.z,alt=a.y,v=math.sqrt((v.x-q.x)^2+(v.z-q.z)^2),wing=w:getDrawArgumentValue(8)})`);
const gone=()=>d.mission('local g=Group.getByName("SHOW-ai") if g then g:destroy() end for i=1,9 do local o=StaticObject.getByName("SHOW-ai-held-"..i) if o then o:destroy() end end return net.lua2json({})');
const strangers=async()=>String(await d.hook(`local r={} for _,i in ipairs(net.get_player_list() or {}) do r[#r+1]=net.get_player_info(i,'name') end return table.concat(r,'\\n')`)).split('\n').filter(n=>!OK.test(n.trim()));
const men=async()=>String(await d.hook(`return SDCS_SHOW.d.men(${ship})`)).split('| ').slice(1).map(l=>{const a=l.trim().split(' ');return{n:a[1],f:+a[4],r:+a[6]}}).filter(m=>/shooter|director|white|green_/.test(m.n)).slice(6,12);
const HOLD=[[-23,34,-90],[6,34,-90],[-96,-34,90],[-108,-34,90],[-90,34,-90],[-102.5,34,-90],[35,34,-90]]; // spots 7 to 11: DCS takes the first empty one, so spot 12
let stop=false;process.on('SIGTERM',()=>{stop=true});process.on('SIGINT',()=>{stop=true});
const check=async()=>{if(stop)throw new Error('told to stop');const s=await strangers();if(s.length)throw new Error('another player: '+s.length)};
try{
 await check();
 say('crew',(await men()).map(m=>`${m.n} ${m.f.toFixed(0)},${m.r.toFixed(0)}`).join(' | '));
 await d.mission(HER+`local h=math.atan2(p.x.z,p.x.x) for i,x in ipairs({${HOLD.map(h=>`{${h}}`)}}) do pcall(coalition.addStaticObject,u:getCountry(),{name="SHOW-ai-held-"..i,type="FA-18C_hornet",category="Planes",x=p.p.x+p.x.x*x[1]+p.z.x*x[2],y=p.p.z+p.x.z*x[1]+p.z.z*x[2],heading=h+math.rad(x[3]),linkUnit=u:getID(),linkOffset=true,offsets={x=x[1],y=x[2],angle=math.rad(x[3])}}) end
timer.scheduleFunction(function() for i=1,9 do local o=StaticObject.getByName("SHOW-ai-held-"..i) if o then o:destroy() end end end,nil,timer.getTime()+5)
local id=u:getID() local function wp(f,alt,v,kind,action,ship) return {x=p.p.x+p.x.x*f,y=p.p.z+p.x.z*f,alt=alt,alt_type="BARO",type=kind or "Turning Point",action=action or "Turning Point",speed=v,speed_locked=true,ETA=0,ETA_locked=kind~=nil,linkUnit=ship,helipadId=ship,task={id="ComboTask",params={tasks={}}}} end
coalition.addGroup(u:getCountry(),Group.Category.AIRPLANE,{name="SHOW-ai",task="Nothing",uncontrolled=true,start_time=0,x=p.p.x,y=p.p.z,route={points={wp(0,18,70,"TakeOffParking","From Parking Area",id),wp(30000,1500,150)}},units={{name="SHOW-ai-1",type="FA-18C_hornet",skill="High",x=p.p.x,y=p.p.z,alt=18,alt_type="BARO",speed=0,heading=h,onboard_num="311",payload={pylons={},fuel=2500,flare=0,chaff=0,gun=0}}}}) return net.lua2json({})`);
 await nap(7000);
 let j=await look(); say('made',JSON.stringify(j)); if(j.gone) throw new Error('no jet');
 if(Math.hypot(j.f-23,j.r-34)>4) throw new Error('not on spot 12');
 await d.mission('Group.getByName("SHOW-ai"):getController():setCommand({id="Start",params={}}) return net.lua2json({})');
 await note('AI HORNET 311, starboard side, ahead of the parked F-14: engines starting. It goes to CATAPULT 2 (bow, left).',40);
 const mission=parse(await d.hook(`return SOURCE_GROUND.call('{"do":"hello"}')`)).mission;
 const t0=Date.now();let has=0,perm=0,left=0,lastT=0,last='';
 while(Date.now()-t0<480000){
  await check(); j=await look(); if(j.gone){say('jet gone');break}
  const q=parse(await d.hook(`return SOURCE_GROUND.call(${JSON.stringify(JSON.stringify({do:'deckTaxi',mission,shipId:ship,id:j.id}))})`));
  const m=(await men()).map(x=>`${x.n} ${x.f.toFixed(0)},${x.r.toFixed(0)}`).join(' | '),line=`st${q.status} told ${q.isTold} wing ${j.wing.toFixed(1)} | ${m}`;
  if(line!==last||j.v>0.5||Date.now()-lastT>20000){say(`f${j.f.toFixed(0)} r${j.r.toFixed(0)} alt${j.alt.toFixed(0)} v${j.v.toFixed(1)}`,line);last=line;lastT=Date.now()}
  if(!has&&j.f<15&&j.r<12){has=1;say(await crew(`assign(${ship},${CAT},${j.id},1)`))}
  if(has&&!perm&&j.f>50&&j.v<0.3){perm=1;say(await crew(`crew(${ship},${CAT},1)`));await note('CATAPULT 2: the crew may work now. Wands lit? Watch until the jet has gone.',60)}
  if(!left&&(j.alt>45||j.f>120)){left=Date.now();say('LAUNCHED')}
  if(left&&Date.now()-left>20000)break;
  await nap(1500);
 }
 say(left?'launched':'no launch');
}catch(e){say('stopped:',e.message)}finally{
 for(let c=1;c<=4;c++){say(c,await crew(`assign(${ship},${c},0,1)`),'|',await crew(`crew(${ship},${c},1)`))}
 await gone(); await note('AI jet removed',8); say('cleaned');
}
process.exit(0);
