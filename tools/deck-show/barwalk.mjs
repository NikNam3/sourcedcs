// node barwalk.mjs [start] | tilt <deg> | up <cm> | back <cm> | side <cm> | off
// A man walks a 10 m square (aft of amidships) for ever and pulls the tow bar: its ring behind his back, its wheels trailing like a trailer's. Changes apply while he walks.
import { connect } from './dcs.mjs';
import { openStage, nap } from './stage.mjs';
import { rig } from './features/machines.mjs';
const d = connect(), [what = 'start', value] = process.argv.slice(2);
const off = async () => { await d.hook('local S=SDCS_SHOW if S.bwBare then S.frame=S.bwBare S.bwBare=nil end S.bw=nil return "off"'); await d.mission('local o=StaticObject.getByName("SHOW-bw-load") if o then o:destroy() end local g=Group.getByName("SHOW-bw") if g then g:destroy() end return net.lua2json({})'); };
if (what === 'off') { await off(); process.exit(0); }
if (what !== 'start') {
  const key = { tilt: ['q', 1], up: ['up', 0.01], back: ['back', 0.01], side: ['side', 0.01], lead: ['lead', 0.1] }[what];
  if (!key || !Number.isFinite(Number(value))) throw new Error('tilt|up|back|side|lead <number>');
  console.log(await d.hook(`local t=SDCS_SHOW.bw t.${key[0]}=${Number(value) * key[1]} return string.format("tilt %.0f up %.0f cm back %.0f cm side %.0f cm",t.q,t.up*100,t.back*100,t.side*100)`));
  process.exit(0);
}
await off();
const s = await openStage(d, { at: [0, -2], jet: 'CRCDECK-CVN72-310' });
if (String(await s.hook('S.tl=S.tl or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showtilt.dll]],"luaopen_trial")() S.f2=S.f2 or package.loadlib(lfs.writedir()..[[Scripts\\\\SourceGround\\\\showface2.dll]],"luaopen_trial")() return tostring(S.tl~=nil and S.f2~=nil)')) !== 'true') throw new Error('add-ons missing');
const C = [[-50, 0], [-40, 0], [-40, 10], [-50, 10]];
const k = (await s.men()).findIndex(x => x.name === 'yellow-12');
const there = async ([f, r]) => { for (let i = 0; i < 200; i++) { const p = (await s.men())[k]; if (Math.hypot(p.f - f, p.r - r) < 0.4) break; await nap(300); } await nap(2000); };
await s.note('A man goes to the start corner; then he walks a square with the tow bar behind him.', 20);
await s.walk(k, [-54, 0], 0); await there([-54, 0]);
await s.walk(k, C[0], 0); await there(C[0]);
const bar = await rig(s, 'bw', { type: 'CAM_TOW_Bar01', shape: 'CAM_TOW_Bar01', category: 'ADEquipment' }, [C[0][0] - 3, 8], { base: 'Soldier M4', deg: 0 });
console.log(await s.hook(`
local ship,k,id,H=${s.ids.obj},${k},${bar.id},${bar.lower}
local C={${C.map(c => `{${c}}`).join(',')}}
local V,L=1.7,2.54
S.movers.bw=nil S.movers.obar=nil S.movers.obox=nil
S.bw={q=0,up=0.14,back=-0.05,side=0,lead=0.1}
local w={leg=1,done=0,s=0,phase="order",wf=C[1][1]-0.25-L,wr=C[1][2]}
S.bwState=w
local path={{C[1][1]-6,C[1][2]},{C[1][1],C[1][2]}}
local function man() local i=0 for f,r in string.gmatch(S.d.men(ship),"| %-?%d+ [%w_%-]+ ph%d st%d ([%-%.%d]+) [%-%.%d]+ ([%-%.%d]+)") do if i==k then return tonumber(f),tonumber(r) end i=i+1 end end
local function along(dist) -- from the end of the walked path, backwards
  for i=#path,2,-1 do local a,b=path[i-1],path[i] local len=math.sqrt((b[1]-a[1])^2+(b[2]-a[2])^2)
    if dist<=len then local t=len>0 and dist/len or 0 return b[1]+(a[1]-b[1])*t,b[2]+(a[2]-b[2])*t end dist=dist-len end
  return path[1][1],path[1][2] end
local function step()
  local now=DCS.getModelTime() local dt=w.was and now-w.was or 0
  if w.was and dt>=0 and dt<0.095 then return end
  if dt<0 then dt=0 end dt=math.min(dt,0.3) w.was=now
  local a,b=C[w.leg],C[w.leg%4+1] local df,dr=b[1]-a[1],b[2]-a[2] local len=math.sqrt(df*df+dr*dr) local uf,ur=df/len,dr/len local h=math.atan2(ur,uf)
  local mf,mr=man() if not mf then return end
  if w.phase=="order" then
    S.f2.face(ship,k,-h,1,mf,20.149,mr) -- the saved recipe: told the whole new facing, then the walk order (no flash at start or stop)
    S.d.walk(ship,k,b[1],b[2],h,1,0) path[#path+1]={a[1],a[2]} w.s=0 w.phase="wait"
  elseif w.phase=="wait" then
    if (mf-a[1])*uf+(mr-a[2])*ur>0.02 then w.phase="walk" w.s=(mf-a[1])*uf+(mr-a[2])*ur+V*S.bw.lead end
  elseif w.phase=="walk" then
    local m=(mf-a[1])*uf+(mr-a[2])*ur
    w.s=math.min(len,math.max(w.s,w.s+V*dt+0.2*(m+V*S.bw.lead-w.s-V*dt)))
    if len-w.s<0.05 and len-m<0.4 then w.phase="pause" w.since=now end
  elseif now-w.since>1.5 then w.leg=w.leg%4+1 w.phase="order" end
  path[#path]={a[1]+uf*w.s,a[2]+ur*w.s}
  if #path>8 then table.remove(path,1) end
  local t=S.bw
  local rf,rr=along(t.back)
  local gf,gr=rf-w.wf,rr-w.wr local g=math.sqrt(gf*gf+gr*gr) if g<0.01 then return end
  local bf,br=gf/g,gr/g
  w.wf,w.wr=rf-bf*L,rr-br*L
  local cf,cr=w.wf+bf*0.05,w.wr+br*0.05
  local shift=H*math.sin(math.rad(t.q))
  local f,r=cf+bf*shift-br*t.side,cr+br*shift+bf*t.side
  local vf,vr=0,0 if w.pf and dt>0 then vf,vr=(cf-w.pf)/dt,(cr-w.pr)/dt end w.pf,w.pr=cf,cr
  for _,i in ipairs(net.get_player_list()) do if i~=1 then w.said=S.tl.tell(id,i,f,20.15-H+t.up,r,math.atan2(br,bf)%(2*math.pi),vf,0,vr,now,t.q) w.to=i w.v={vf,vr} end end
end
if not S.bwBare then S.bwBare=S.frame end
S.frame=function() S.bwBare() local ok,e=pcall(step) if not ok then w.err=tostring(e) end end
return "walking"`));
await nap(8000);
console.log(await d.hook('local w=SDCS_SHOW.bwState return w.phase.." leg "..w.leg.." s "..string.format("%.1f",w.s).." "..tostring(w.err)'));
process.exit(0);
