import { connect } from './dcs.mjs';
console.log(await connect().hook('local s=SDCS_SHOW local n={} for k in pairs(s.movers) do n[#n+1]=k end return "err "..tostring(s.err).." movers "..table.concat(n,",")'));
process.exit(0);
