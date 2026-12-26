-- One AI aircraft on the ground, moved by DCS's own driver over a way of ours: the way is written into the taxi route its AI has, and it is held
-- by never letting it be faster than it may be to stop where it must. Nothing is steered. Pure: `body` is what native/ offers for the aircraft
-- (SourceGround.lua), or tests/fake-body.lua.
--   way    { key, to = "RUNWAY"|"SPOT", points = { { x, z }, ... } }. Set once per `key`, as soon as the AI has a route; written while it rolls, what it
--          has driven stays as it was and the points that are left go over the new way. To a runway the end stays DCS's: from there it takes off
--   stopM  metres along the way where it is to stand; nil: as far as the way goes
--   tower  "TAXI": DCS's tower forgets that it wants to take off, so others land meanwhile. "GO": it may take off. nil: left as DCS has it
local way = SOURCE_GROUND_WAY or require("way")
local movement = {}

local KEEP = 3           -- a curve is made of four points: these beyond the one it drives on stay
local MOST_OFF_M = 4     -- DCS's curve may leave the way so far, else there are too few points for it
local SLOWS = 0.9        -- m/s^2
local CREEPS = 1.3        -- 1/s: the last metre is taken slower and slower
local THERE_M = 0.1
local LOOK_M = 80        -- along the way it is looked for so far ahead of where it was
local TAXIES, CROSSES, GIVEN_WAY = 9, 10, 23 -- what DCS's tower has written down for an aircraft (native/tower.h)

local function pairsOf(flat) local out = {} for i = 1, #flat / 3 do out[i] = { flat[3 * i - 2], flat[3 * i] } end return out end

--- The part of DCS's curve its AI is on.
local function partAt(points, aim)
  local best, at = math.huge, 1
  for i = 1, #points - 3 do for t = 0, 1, 0.1 do
    local d = way.dist(way.curve(points, i, t), aim)
    if d < best then best, at = d, i end
  end end
  return at
end

--- The way from the place nearest to `from` on.
local function restOf(points, from)
  local at = way.along(points, from)
  local out, len = { from }, 0
  for i = 2, #points do
    len = len + way.dist(points[i - 1], points[i])
    if len > at + 2 then out[#out + 1] = points[i] end
  end
  if #out == 1 then out[2] = points[#points] end
  return out
end

--- DCS's points with ours in them, or nil and why not.
local function written(old, ours, aim, hasMoved)
  local n = #old
  local keep = hasMoved and partAt(old, aim) + KEEP or 2
  if n - keep < 6 then return nil, "NO_ROOM" end
  local rest = restOf(ours.points, old[keep])
  local last = rest[#rest]
  local beyond
  if ours.to == "RUNWAY" then
    rest[#rest], beyond = old[n - 1], old[n]
  else
    local before = rest[#rest - 1]
    local len = way.dist(before, last)
    beyond = { last[1] + (last[1] - before[1]) / len * 3, last[2] + (last[2] - before[2]) / len * 3 }
  end
  local fitted, out = way.fit(rest, n - keep), {}
  for i = 1, #fitted - 3 do for t = 0, 1, 0.25 do
    local _, off = way.along(rest, way.curve(fitted, i, t))
    if off > MOST_OFF_M then return nil, "NO_ROOM" end
  end end
  for i = 1, n do out[i] = i < keep and old[i] or i == n and beyond or fitted[i - keep + 1] end
  return out
end

function movement.new() return { alongM = 0, offM = 0, speed = 0, hasMoved = false, order = {} } end

--- What it is to do from now on: the whole order each time.
function movement.order(m, order)
  local isNewWay = order.way and (not m.order.way or m.order.way.key ~= order.way.key)
  if isNewWay then m.isSet, m.why, m.alongM = false, nil, 0 end
  if order.way and not isNewWay then order.way = m.order.way end
  m.order = order
end

local function setWay(m, body, at)
  local flat = body.route()
  if not flat then return end -- its AI has none yet
  local points, why = written(pairsOf(flat), m.order.way, body.aim() or at, m.hasMoved)
  m.why = why
  if points then
    local out = {}
    for _, p in ipairs(points) do out[#out + 1], out[#out + 2], out[#out + 3] = p[1], body.groundAt(p[1], p[2]), p[2] end
    m.isSet = body.setRoute(out)
    m.why = not m.isSet and "NOT_TAKEN" or nil
  end
end

local function hold(m, body, at, heading)
  local stopM = m.order.stopM
  if not stopM then return end
  local left = m.isSet and stopM - m.alongM or 0 -- without its way it stands: DCS's own is not the one it was given
  local most = left <= THERE_M and 0 or math.min(math.sqrt(2 * SLOWS * left), CREEPS * left)
  if m.speed > most or most == 0 then body.setPace(math.cos(heading) * most, math.sin(heading) * most) end
end

local function tell(m, body)
  local status = body.status()
  if m.order.tower == "TAXI" and (status == TAXIES or status == CROSSES) then body.setStatus(GIVEN_WAY)
  elseif m.order.tower == "GO" and status == GIVEN_WAY then body.setStatus(TAXIES) end
end

--- Once a frame; false when the aircraft is not there any more.
function movement.step(m, body, now)
  local x, _, z, heading = body.pose()
  if not x then return false end
  local at = { x, z }
  if m.at and now > m.now then
    m.speed = way.dist(at, m.at) / (now - m.now)
    m.hasMoved = m.hasMoved or m.speed > 0.5
  end
  m.at, m.now = at, now
  if m.order.way and not m.isSet and not m.why then setWay(m, body, at) end
  if m.isSet then m.alongM, m.offM = way.along(m.order.way.points, at, m.alongM, LOOK_M) end
  hold(m, body, at, heading)
  tell(m, body)
  return true
end

return movement
