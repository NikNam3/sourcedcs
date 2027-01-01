// node shift.mjs <right> [away] [bar|tractor]: moves the standing bar and tug where they are, to the jet's right and away from it (metres). Nothing is made anew.
import { connect } from './dcs.mjs';
const [right, away = 0] = process.argv.slice(2, 4).map(Number), only = process.argv[4];
console.log(await connect().hook(`local S=SDCS_SHOW local out={}
for _,n in ipairs({${(only ? [only] : ['bar', 'tractor']).map(n => `"${n}"`)}}) do local m=S.movers[n] if m and m.at then
  local h=m.h or m.at[3] local f,r=m.at[1]+(${right})*math.sin(h)-(${away})*math.cos(h), m.at[2]-(${right})*math.cos(h)-(${away})*math.sin(h) -- they face the jet
  m.face,m.isTow,m.path,m.s=h,nil,{{f,r},{f,r}},0 out[#out+1]=n.." to "..string.format("%.2f %.2f",f,r) end end
return #out>0 and table.concat(out,", ") or "nothing standing"`));
process.exit(0);
