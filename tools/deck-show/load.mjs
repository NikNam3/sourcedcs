// node load.mjs <miz under Missions>: loads it, only while nobody is on.
import { connect } from './dcs.mjs';
const d = connect();
const file = JSON.stringify(process.argv[2].replaceAll("/", "\\"));
console.log(await d.hook(`local n=0 for _,i in ipairs(net.get_player_list()) do if i~=1 then n=n+1 end end if n>0 then return "somebody is on: not loaded" end
local f=lfs.writedir()..'Missions\\\\'..${file} if not lfs.attributes(f) then return "no file "..f end return "loading "..tostring(net.load_mission(f))`));
process.exit(0);
