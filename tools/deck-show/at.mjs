import { connect } from './dcs.mjs';
console.log(await connect().hook(`local S=SDCS_SHOW local out={} for n,m in pairs(S.movers) do out[#out+1]=string.format("%s at %.2f %.2f h %.3f swing %s", n, m.at[1], m.at[2], m.at[3], tostring(m.isSwing)) end return table.concat(out,"; ").." | err "..tostring(S.err)`));
process.exit(0);
