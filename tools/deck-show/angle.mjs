// node angle.mjs <degrees> <g>: stands the bar and tug that are there at an angle to the jet's nose, about the nose wheel g metres ahead of its middle.
// Positive degrees: to the jet's right. The jet's own place is kept from the first call, made with both standing straight at the fitted numbers.
import { connect } from './dcs.mjs';
const [deg, g] = process.argv.slice(2).map(Number);
console.log(await connect().hook(`local S=SDCS_SHOW local BAR,TUG,SIDE=5.55,8.8,0.46
if not S.base then local m=S.movers.bar local h=m.at[3]-math.pi S.base={m.at[1]-BAR*math.cos(h)+SIDE*math.sin(h), m.at[2]-BAR*math.sin(h)-SIDE*math.cos(h), h} end
local jf,jr,h=S.base[1],S.base[2],S.base[3] local a=h+math.rad(${deg}) local nf,nr=jf+(${g})*math.cos(h), jr+(${g})*math.sin(h) local out={}
for n,at in pairs({bar=BAR, tractor=TUG}) do local m=S.movers[n] local d=at-(${g})
  local f,r=nf+d*math.cos(a)-SIDE*math.sin(a), nr+d*math.sin(a)+SIDE*math.cos(a)
  m.isTow,m.face,m.speed,m.path,m.s=nil,a+math.pi,1,{{m.at[1],m.at[2]},{f,r}},0 out[#out+1]=n.." to "..string.format("%.2f %.2f",f,r) end
return table.concat(out,", ")`));
process.exit(0);
