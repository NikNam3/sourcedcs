// removes the test mission's parked AI jets (CRCDECK-*) from the deck
import { connect } from './dcs.mjs';
const d = connect();
console.log(await d.mission(`local n=0 for side=0,2 do for _,g in ipairs(coalition.getGroups(side)) do for _,w in ipairs(g:getUnits()) do if w:getName():find("^CRCDECK%-CVN72%-") then w:destroy() n=n+1 end end end end return net.lua2json({removed=n})`));
process.exit(0);
