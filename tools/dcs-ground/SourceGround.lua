-- A DCS hook (Saved Games\...\Scripts\Hooks): lets crc-sync move AI aircraft on the ground (docs/adr/0221). It is called through DCS-gRPC's
-- HookService.Eval, one text of JSON in, one out:
--   { do = "hello" }                                 -> { ok, version, mission }, `ok` false with `why` where native/ does not find its way about DCS
--                                                       `mission` counts them: an order for another one than runs now is not taken, its ids are others'
--   { do = "drive", mission, orders = { { id, way, stopM, tower }, ... } }   movement.lua's, `id` DCS's object id (Unit.id_), places as { lat, lon }
--   { do = "look" }                                  -> { ok, time, mission, aircraft = { { id, key, alongM, offM, kt, isSet, why, status }, ... } }
--                                                       `key` the way's it speaks of, nil without one
--   { do = "forget", ids = { id, ... } }             they are DCS's own again
--   { do = "deck", mission, orders = { { id, shipId, tugId, ...deck.lua's }, ... } }  a display object or a cold jet on a ship's deck is moved (docs/adr/0229).
--                                                   With `shipId` the ship keeps no spot for it any more: players may appear there
--   { do = "deckLook" }                              -> { ok, mission, objects = { { id, key, alongM, isThere, f, r, h }, ... } }
--   { do = "deckTaxi", mission, shipId, id }        -> { ok, status, isTold }  an AI aircraft with its engines running may taxi to its catapult: DCS leaves one made
--                                                   while the mission runs at "starting" for ever (docs/adr/0234). `status` the ship's tower's, before; nil: not known
--   { do = "deckApproach", mission, shipId, id, inMin, angels, nm }  -> { ok, isSet }  one told to land on a ship in Case II or III leaves its marshal in so many
--                                                   minutes, at `angels` thousand feet and `nm` miles astern: DCS's own is 21 miles out and farther (docs/adr/0225)
--   { do = "final", mission, shipId, id, ...final.lua's order }  -> { ok }  one told to land on a ship is held on the line to her wires for its last mile, on every pass
--                                                   until it is aboard, `forget` or gone
--   { do = "deckCase", mission, shipId }            -> { ok, case }  the recovery Case DCS lets her aircraft fly, 1 to 3; nil: not known
--   `hello` says `approach` = 1, `taxi` = 1 and `final` = 1 where this hook knows these, and `deck` = 2 where this hook knows these two; `forget` leaves such an object where it stands
-- What it was told lasts for the mission. A mistake in here is logged once and leaves the aircraft to DCS: the server is never stopped by it.
local VERSION = 4
local DIR = lfs.writedir() .. [[Scripts\SourceGround\]]
local MS_PER_KT = 0.514444
local SPOT_S = 5
local STARTED, READY = 6, 8 -- what a ship's tower has written down for an aircraft

-- DCS gives every hook file globals of its own; what other files or Eval are to see goes into _G.
_G.SOURCE_GROUND_WAY = dofile(DIR .. "way.lua")
_G.SOURCE_GROUND_PACE = dofile(DIR .. "pace.lua")
local movement = dofile(DIR .. "movement.lua")
local deck = dofile(DIR .. "deck.lua")
local final = dofile(DIR .. "final.lua")
local terrain = require("terrain")
local native, closed
local moving = {} -- id -> movement
local onDeck = {} -- id -> { m = deck.lua's, body, tug }
local onFinal = {} -- id -> { m = final.lua's, body }
local gone = {} -- id -> ship: no longer moved, destroyed perhaps, and its spot is still to be given back
local steppedAt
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

local function deckBodyOf(id)
  return {
    place = function() return native.deckPlace(id) end,
    setPlace = function(f, r, h, up) return native.setDeckPlace(id, f, r, h, up) end,
  }
end

local function finalBodyOf(id, shipId)
  local function placeOf(of) local x, y, z, heading = native.pose(of) return x and { x = x, y = y, z = z, heading = heading } end
  return {
    at = function() return placeOf(id) end,
    ship = function() return placeOf(shipId) end,
    nudge = function(x, y, z) return native.nudge(id, x, y, z) end,
  }
end

local function moveOnDeck(order)
  local known = onDeck[order.id] or { m = deck.new(), body = deckBodyOf(order.id) }
  if not deck.order(known.m, order) then return end -- a way it was never told: crc-sync sees that and tells it whole
  known.tug = order.tugId and deckBodyOf(order.tugId)
  known.shipId, known.id = order.shipId, order.id
  gone[order.id] = nil
  onDeck[order.id] = known
end

local function letGoOnDeck(id)
  if onDeck[id] and onDeck[id].shipId then gone[id] = onDeck[id].shipId end
  onDeck[id] = nil
end

-- One that stands on its spot keeps it, and is asked for again later.
local function leaveSpots()
  local now = DCS.getModelTime()
  for id, known in pairs(onDeck) do
    if known.shipId and now - (known.askedAt or -SPOT_S) >= SPOT_S then known.askedAt = now native.leaveSpot(known.shipId, id) end
  end
  for id, shipId in pairs(gone) do if native.leaveSpot(shipId, id) then gone[id] = nil end end
end

local ANSWERS = {
  hello = function() return { ok = native ~= nil, version = VERSION, mission = mission, deck = 2, taxi = 1, approach = 1, final = 1, why = closed } end,
  drive = function(q)
    if q.mission ~= mission then return { ok = false, why = "another mission" } end
    for _, order in ipairs(q.orders) do drive(order) end
    return { ok = true }
  end,
  forget = function(q) for _, id in ipairs(q.ids) do if moving[id] then movement.letGo(moving[id].m, moving[id].body) end moving[id] = nil onFinal[id] = nil letGoOnDeck(id) end return { ok = true } end,
  deck = function(q)
    if q.mission ~= mission then return { ok = false, why = "another mission" } end
    for _, order in ipairs(q.orders) do moveOnDeck(order) end
    return { ok = true }
  end,
  deckLook = function()
    local all = {}
    leaveSpots()
    for id, known in pairs(onDeck) do
      local f, r, h = known.body.place()
      all[#all + 1] = { id = id, key = known.m.order.key, alongM = known.m.doneM + known.m.legM, isThere = known.m.isThere == true, f = f, r = r, h = h }
    end
    return { ok = true, mission = mission, objects = all }
  end,
  deckTaxi = function(q)
    if q.mission ~= mission then return { ok = false, why = "another mission" } end
    local status = native.deckStatus(q.shipId, q.id)
    return { ok = true, status = status, isTold = status == STARTED and native.setDeckStatus(q.shipId, q.id, READY) }
  end,
  final = function(q)
    if q.mission ~= mission then return { ok = false, why = "another mission" } end
    onFinal[q.id] = { m = final.new(q), body = finalBodyOf(q.id, q.shipId) }
    return { ok = true }
  end,
  deckCase = function(q) return { ok = q.mission == mission, case = q.mission == mission and native.deckCase(q.shipId) or nil } end,
  deckApproach = function(q)
    if q.mission ~= mission then return { ok = false, why = "another mission" } end
    local minute = math.floor((DCS.getCurrentMission().mission.start_time + DCS.getModelTime()) / 60) + q.inMin
    return { ok = true, isSet = native.setDeckApproach(q.shipId, q.id, minute % 1440, q.angels, q.nm) }
  end,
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

local function each(all, fn)
  for id, known in pairs(all) do
    local done, isThere = pcall(fn, known)
    if not done then log.write("SOURCE_GROUND", log.ERROR, tostring(isThere)) end
    if not done or not isThere then all[id] = nil end
  end
end

local function step()
  if not native then return end
  local now = DCS.getModelTime()
  local dt = steppedAt and now - steppedAt or 0
  steppedAt = now
  each(moving, function(known) return movement.step(known.m, known.body, now) end)
  if dt > 0 then each(onFinal, function(known) return final.step(known.m, known.body, dt) end) end
  if dt > 0 then each(onDeck, function(known)
    local isThere = deck.step(known.m, known.body, known.tug, dt)
    if not isThere then gone[known.id] = known.shipId end
    return isThere
  end) end
end

DCS.setUserCallbacks({ onSimulationFrame = step, onSimulationStop = function() moving, onDeck, onFinal, gone, steppedAt, mission = {}, {}, {}, {}, nil, mission + 1 end })
