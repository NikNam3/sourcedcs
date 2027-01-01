// What every step uses: the ship, and putting things on her and taking them away. Everything made is named SHOW-*.
import { readFileSync } from 'node:fs';

export const q = JSON.stringify;
export const nap = ms => new Promise(ok => setTimeout(ok, ms));
const here = file => new URL(file, import.meta.url);

export async function openStage(dcs, { ship, at, jet }) {
  // u: the carrier, p: her position; P(f,r): that place on the map; F(point): a map point as f, r
  const HER = `local u ${ship ? `u=Unit.getByName(${q(ship)})` : 'for _,g in ipairs(coalition.getGroups(2)) do for _,x in ipairs(g:getUnits()) do if x:getTypeName()=="CVN_72" then u=u or x end end end'}
if not u then return net.lua2json({why="no carrier"}) end local p=u:getPosition() local yaw=math.atan2(p.x.z,p.x.x)
local function P(f,r) return p.p.x+p.x.x*f+p.z.x*r, p.p.z+p.x.z*f+p.z.z*r end
local function F(a) local dx,dz=a.x-p.p.x,a.z-p.p.z return dx*p.x.x+dz*p.x.z, dx*p.z.x+dz*p.z.z, a.y-p.p.y end
`;
  const mission = body => dcs.mission(HER + body);
  const ids = await mission('return net.lua2json({obj=u.id_, unit=u:getID(), name=u:getName(), roll=math.abs(math.deg(math.asin(p.z.y)))})');
  if (ids.why) throw new Error(ids.why);
  // a thing placed while she heels keeps that tilt for good; her own parts do not care
  const level = async () => {
    for (let i = 0; i < 24; i++) {
      const { roll } = await mission('return net.lua2json({roll=math.abs(math.deg(math.asin(p.z.y)))})');
      if (!(roll > 0.3)) return;
      console.log(`she heels ${roll.toFixed(1)} degrees, waiting before placing anything`);
      await nap(10000);
    }
    throw new Error('she does not level out');
  };
  const loaded = await dcs.hook(readFileSync(here('stage.lua'), 'utf8'));
  const hook = body => dcs.hook(`local S=SDCS_SHOW ${body}`);
  const [F0, R0] = at;

  // DCS's mission trigger functions (a_*) live in a state of their own, reached from the hook; the answer is what it said
  const trigger = code => dcs.hook(`return tostring(net.dostring_in('mission', ${q(code)}))`);
  const lights = mode => trigger(`a_set_carrier_illumination_mode(${ids.unit}, ${mode}) return 'done'`);
  const moved = new Set();
  const s = {
    trigger, lights,
    dcs, mission, hook, ids, loaded, jetName: jet,
    /** A place of the stage, metres from its middle. */
    spot: (df = 0, dr = 0) => [F0 + df, R0 + dr],

    object: async (name, [f, r], { type, shape = type, category, livery = '', deg = 0 }) => (await level(), mission(`local n="SHOW-"..${q(name)} local old=StaticObject.getByName(n) if old then old:destroy() end
local x,z=P(${f},${r}) local a=math.rad(${deg})
local ok,e=pcall(coalition.addStaticObject,u:getCountry(),{name=n,type=${q(type)},${shape ? `shape_name=${q(shape)},` : ''}category=${q(category)},livery_id=${q(livery)},x=x,y=z,heading=yaw+a,linkUnit=u:getID(),linkOffset=true,offsets={x=${f},y=${r},angle=a}})
local o=StaticObject.getByName(n) return net.lua2json({made=o~=nil,err=not ok and tostring(e) or nil})`)),

    /** A ground unit that will be driven. Returns its ids. */
    vehicle: async (name, type, [f, r], deg = 0, lower = type.startsWith('MJ-1') ? 0 : 2.48) => {
      await level();
      const made = await mission(`local n="SHOW-"..${q(name)} local old=Group.getByName(n) if old then old:destroy() end local x,z=P(${f},${r})
coalition.addGroup(u:getCountry(),Group.Category.GROUND,{name=n,task="Ground Nothing",x=x,y=z,units={{name=n.."-1",type=${q(type)},x=x,y=z,heading=yaw+math.rad(${deg}),skill="Average"}}})
local w=Unit.getByName(n.."-1") pcall(function() w:getGroup():getController():setOnOff(false) end) return net.lua2json({id=w and w.id_, unit=w and tonumber(w:getID()), type=w and w:getTypeName()})`);
      if (!made.id || made.type !== type) throw new Error(`DCS made ${made.type ?? 'nothing'} instead of ${type}`);
      await hook(`S.drive(${q(name)},{id=${made.id},path={{${f},${r}},{${f},${r}}},speed=0,lower=${lower},face=${(deg * Math.PI) / 180}}) return "held"`);
      return made;
    },
    /** A display object that rides on a driven vehicle. */
    // The load's height above its truck is fixed where the truck stands when the load is put on it; the truck is then sunk by exactly that.
    rider: async (name, vehicle, { type, shape = type, category, livery = '' }) => { const made = await mission(`local n="SHOW-"..${q(name)} local old=StaticObject.getByName(n) if old then old:destroy() end
local ok,e=pcall(coalition.addStaticObject,u:getCountry(),{name=n,type=${q(type)},${shape ? `shape_name=${q(shape)},` : ''}category=${q(category)},livery_id=${q(livery)},x=p.p.x,y=p.p.z,heading=0,linkUnit=${vehicle.unit},linkOffset=true,offsets={x=0,y=0,angle=0}})
local o=StaticObject.getByName(n) local ride for _,g in ipairs(coalition.getGroups(u:getCoalition(),Group.Category.GROUND)) do local w=g:getUnit(1) if o and w and tonumber(w:getID())==${vehicle.unit} then ride=o:getPoint().y-w:getPoint().y end end
return net.lua2json({made=o~=nil,ride=ride,err=not ok and tostring(e) or nil})`);
      if (made.ride > 0 && made.ride < 12) vehicle.lower = Number(made.ride.toFixed(2));
      return made; },

    drive: (name, vehicle, path, { speed = 2, lower = vehicle.lower ?? 2.48, back = false, axles, rearSteer = false } = {}) => hook(`S.drive(${q(name)},{id=${vehicle.id},path={${path.map(([f, r]) => `{${f},${r}}`)}},speed=${speed},lower=${lower},back=${back}${axles ? `,axles={${axles}},rearSteer=${rearSteer}` : ''}}) return "driving"`),

    /** The 24 (or 50) walkers DCS keeps: index, jacket, place. */
    men: async () => String(await hook(`return S.d.men(${ids.obj})`)).split('| ').slice(1).map((line, k) => {
      const [, name, , , f, up, r] = line.trim().split(' ');
      return { k, name, f: Number(f), r: Number(r), up: Number(up) };
    }),
    /** `up`: metres high; without it the flight deck. */
    walk: (k, [f, r], deg = 0, up = 0) => hook(`return S.d.walk(${ids.obj},${k},${f},${r},${(deg * Math.PI) / 180},1,${up})`),
    /** The sign a standing man ends in: 0 ahead, 1 left, 2 right, 3 brakes, 4 wings, 5 launch bar, 6 and 7 kneeling, 8 thumbs up kneeling. */
    sign: (k, no) => hook(`return S.d.sign(${ids.obj},${k},${no},1)`),

    /** The hook's own deck mover (tools/dcs-ground/deck.lua): a cold jet along [f, r, heading] places. */
    jet: async () => {
      const j = await mission(`local g=Group.getByName(${q(jet)}) local w=g and g:getUnit(1) or Unit.getByName(${q(jet)}) if not w then return net.lua2json({why="no jet"}) end local f,r=F(w:getPoint()) local a=w:getPosition()
return net.lua2json({id=w.id_, f=f, r=r, h=math.deg(math.atan2(a.x.x*p.z.x+a.x.z*p.z.z, a.x.x*p.x.x+a.x.z*p.x.z))})`);
      if (j.why) throw new Error(`no jet ${jet}: name one with --jet`);
      return j;
    },
    roll: async (jetAt, legs, { key = `show-${Date.now()}`, up } = {}) => {
      if (process.env.SHOW_JET_START === '1') await mission(`local g=Group.getByName(${q(jet)}) if g then g:getController():setCommand({id="Start",params={}}) end return net.lua2json({ok=true})`);
      const { mission: no } = await hook(`return SOURCE_GROUND.call('{"do":"hello"}')`);
      moved.add(jetAt.id);
      const order = { id: jetAt.id, shipId: ids.obj, key, legs, fastMs: 2, ...(up ? { up } : {}) };
      return hook(`return SOURCE_GROUND.call(${q(q({ do: 'deck', mission: no, orders: [order] }))})`);
    },
    note: (text, seconds = 12) => mission(`trigger.action.outText(${q(text)},${seconds},true) return net.lua2json({ok=true})`),

    players: async () => String(await hook('local o={} for _,i in ipairs(net.get_player_list()) do if i~=1 then o[#o+1]=net.get_player_info(i,"name") end end return table.concat(o,"|")')).split('|').filter(Boolean),

    clear: async (homes = []) => {
      await hook('S.movers={} if S.d and S.d.pace then S.d.pace(0,0,0) end return "stopped"');
      if (moved.size) await hook(`return SOURCE_GROUND.call(${q(q({ do: 'forget', ids: [...moved] }))})`);
      moved.clear();
      await mission(`for s=0,2 do for _,o in ipairs(coalition.getStaticObjects(s)) do if o:getName():find("^SHOW%-") then o:destroy() end end for _,g in ipairs(coalition.getGroups(s)) do if g:getName():find("^SHOW%-") then g:destroy() end end end
return net.lua2json({ok=true})`);
      await lights(Number(process.env.SHOW_LIGHTS ?? 1)); // the human wants launch lights between tests
      const now = homes.length ? await s.men() : [];
      for (const m of homes) { const is = now[m.k]; if (is && Math.hypot(is.f - m.f, is.r - m.r) > 1.5) await s.walk(m.k, [m.f, m.r], 90); }
    },
  };
  return s;
}
