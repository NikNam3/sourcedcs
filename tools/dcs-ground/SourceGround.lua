-- A DCS hook (Saved Games\...\Scripts\Hooks): lets crc-sync move AI aircraft on the ground (docs/adr/0221). It is called through DCS-gRPC's
-- HookService.Eval, one text of JSON in, one out:
--   { do = "hello" }                                 -> { ok, version, mission }, `ok` false with `why` where native/ does not find its way about DCS
--                                                       `mission` counts them: an order for another one than runs now is not taken, its ids are others'
--   { do = "drive", mission, orders = { { id, way, stopM, tower }, ... } }   movement.lua's, `id` DCS's object id (Unit.id_), places as { lat, lon }
--   { do = "look" }                                  -> { ok, time, mission, aircraft = { { id, key, alongM, offM, kt, isSet, why, status }, ... } }
--                                                       `key` the way's it speaks of, nil without one
--   { do = "forget", ids = { id, ... } }             they are DCS's own again
-- What it was told lasts for the mission. A mistake in here is logged once and leaves the aircraft to DCS: the server is never stopped by it.
local VERSION = 4
local DIR = lfs.writedir() .. [[Scripts\SourceGround\]]
local MS_PER_KT = 0.514444

-- DCS gives every hook file globals of its own; what other files or Eval are to see goes into _G.
_G.SOURCE_GROUND_WAY = dofile(DIR .. "way.lua")
_G.SOURCE_GROUND_PACE = dofile(DIR .. "pace.lua")
local movement = dofile(DIR .. "movement.lua")
local terrain = require("terrain")
local native, closed
local moving = {} -- id -> movement
local mission = os.time() -- another number for each mission, after a restart of DCS too

local function open()
  if native or closed then return end
  local load, problem = package.loadlib(DIR .. "source_ground.dll", "luaopen_source_ground")
  local dll = load and load()
  local code = dll and dll.open()
  if code == 0 then native = dll else
    closed = problem or ("open " .. tostring(code))
    log.write("SOURCE_GROUND", log.ERROR, "DCS is not as expected, nobody is moved: " .. closed)
  end
end

local function bodyOf(id)
  return {
    pose = function() return native.pose(id) end,
    aim = function() local x, z = native.aim(id) return x and { x, z } end,
    route = function() return native.route(id) end,
    setRoute = function(flat) return native.setRoute(id, flat) end,
    setPace = function(x, z) return native.setPace(id, x, z) end,
    wanted = native.wanted and function() return native.wanted(id) end,
    setWanted = native.wanted and function(speed) return native.setWanted(id, speed) end,
    status = function() return native.status(id) end,
    setStatus = function(status) return native.setStatus(id, status) end,
    groundAt = function(x, z) return terrain.GetHeight(x, z) end,
  }
end

local function drive(order)
  local known = moving[order.id]
  if not known then
    known = { m = movement.new(), body = bodyOf(order.id) }
    moving[order.id] = known
  end
  if order.way and order.way.points then
    for i, p in ipairs(order.way.points) do order.way.points[i] = { terrain.convertLatLonToMeters(p[1], p[2]) } end
  end
  movement.order(known.m, { way = order.way, stopM = order.stopM, tower = order.tower })
end

local ANSWERS = {
  hello = function() return { ok = native ~= nil, version = VERSION, mission = mission, why = closed } end,
  drive = function(q)
    if q.mission ~= mission then return { ok = false, why = "another mission" } end
    for _, order in ipairs(q.orders) do drive(order) end
    return { ok = true }
  end,
  forget = function(q) for _, id in ipairs(q.ids) do if moving[id] then movement.letGo(moving[id].m, moving[id].body) end moving[id] = nil end return { ok = true } end,
  look = function()
    local all = {}
    for id, known in pairs(moving) do
      local m = known.m
      all[#all + 1] = { id = id, key = m.order.way and m.order.way.key, alongM = m.alongM, offM = m.offM, kt = m.speed / MS_PER_KT, isSet = m.isSet == true, why = m.why,
        status = m.status }
    end
    return { ok = true, time = DCS.getModelTime(), mission = mission, aircraft = all }
  end,
}

_G.SOURCE_GROUND = {
  call = function(text)
    open()
    local done, answer = pcall(function()
      local q = net.json2lua(text)
      if not native and q["do"] ~= "hello" then return { ok = false, why = closed } end
      return ANSWERS[q["do"]](q)
    end)
    return net.lua2json(done and answer or { ok = false, why = tostring(answer) })
  end,
}

local function step()
  if not native or next(moving) == nil then return end
  local now = DCS.getModelTime()
  for id, known in pairs(moving) do
    local done, isThere = pcall(movement.step, known.m, known.body, now)
    if not done then log.write("SOURCE_GROUND", log.ERROR, tostring(isThere)) end
    if not done or not isThere then moving[id] = nil end
  end
end

DCS.setUserCallbacks({ onSimulationFrame = step, onSimulationStop = function() moving, mission = {}, mission + 1 end })
