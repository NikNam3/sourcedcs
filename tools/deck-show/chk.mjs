import { connect } from './dcs.mjs';
console.log(await connect().hook('local S=SDCS_SHOW local n=0 for _ in pairs(S.movers) do n=n+1 end return "movers "..n.." err "..tostring(S.err).." hooked "..tostring(S.hooked or S.installed)'));
process.exit(0);
