// node load-me.mjs <miz>: loads it only when nobody but the human (who said yes) is on.
import { connect } from './dcs.mjs';
const d = connect();
const file = JSON.stringify(process.argv[2]);
console.log(await d.hook(`local other={} for _,i in ipairs(net.get_player_list()) do local n=net.get_player_info(i,'name') if i~=1 and not n:find("TEST_PLAYER",1,true) then other[#other+1]=n end end
if #other>0 then return "others on, not loaded: "..table.concat(other,", ") end
local f=lfs.writedir()..'Missions\\\\'..${file} if not lfs.attributes(f) then return "no file "..f end return "loading "..tostring(net.load_mission(f))`));
process.exit(0);
