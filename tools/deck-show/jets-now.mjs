import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
console.log(await s.mission('local t={} for side=0,2 do for _,g in ipairs(coalition.getGroups(side,0)) do for _,x in ipairs(g:getUnits()) do if (x:getPoint().x-u:getPoint().x)^2+(x:getPoint().z-u:getPoint().z)^2<40000 then t[#t+1]=x:getName().." "..x:getTypeName()..(x:getPlayerName() and " (player)" or "") end end end end return net.lua2json({jets=table.concat(t,", ")})'));
process.exit(0);
