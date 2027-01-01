// node free.mjs: takes the mission's parked wing jets off the deck (all but the test jet), so players get a spot. A mission reload brings them back.
import { connect } from './dcs.mjs';
const d = connect();
console.log(await d.mission(`local n=0 for _,g in ipairs(coalition.getGroups(2,0)) do local name=g:getName() if name:find("^CRCDECK%-") and name~="CRCDECK-CVN72-310" then g:destroy() n=n+1 end end return net.lua2json({removed=n})`));
process.exit(0);
