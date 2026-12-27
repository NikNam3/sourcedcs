-- One AI aircraft on the ground, moved by DCS's own driver over a way of ours: the way is written into the taxi route its AI has, and it is held
-- by never letting it be faster than it may be to stop where it must. Nothing is steered. Pure: `body` is what native/ offers for the aircraft
-- (SourceGround.lua), or tests/fake-body.lua.
--   Where its way is straight it is pushed on, faster than DCS drives (pace.lua).
--   way    { key, fastM, to = "RUNWAY"|"SPOT", points = { { x, z }, ... } }. Set once per `key`, as soon as the AI has a route; written while it rolls, what it
--          has driven stays as it was and the points that are left go over the new way. The last bit to the runway stays DCS's own. DCS takes off from the end it
--          chose itself, wherever it stands (seen 2026-12-26: from the other end it turned round and ran off): a way to another is not taken, OTHER_END
--   stopM  metres along the way where it is to stand; nil: as far as the way goes
--   tower  "TAXI": DCS's tower takes it for one that taxis in, so others land and taxi meanwhile. "GO": it may take off. nil: left as DCS has it
local way = SOURCE_GROUND_WAY or require("way")
local pace = SOURCE_GROUND_PACE or require("pace")
local movement = {}

local KEEP = 3           -- a curve is made of four points: these beyond the one it drives on stay
local MOST_OFF_M = 4     -- DCS's curve may leave the way so far, else there are too few points for it
local SLOWS = 0.9        -- m/s^2
local CREEPS = 1.3        -- 1/s: the last metre is taken slower and slower
local THERE_M = 0.1
local GAINS = 0.8        -- m/s^2, faster than DCS drives
local SEEN_S = 0.2
local TELLS_S = 0.5      -- asking DCS's tower takes a search through its airfields: not each frame
local FLIES_M = 15       -- its middle so far over the ground: it is not one that taxis, whoever it is
local SAME_END_M = 300   -- from the end of DCS's own way: the same runway end
local STARTED_M = 3      -- farther from the start of its route it is on it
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
local function written(old, ours, at, aim)
  local n = #old
  local keep = way.dist(at, old[2]) > STARTED_M and partAt(old, aim) + KEEP or 2
  if n - keep < 6 then return nil, "NO_ROOM" end
  local rest = restOf(ours.points, old[keep])
  local last = rest[#rest]
  local beyond
  if ours.to == "RUNWAY" then
    if way.dist(last, old[n - 1]) > SAME_END_M then return nil, "OTHER_END" end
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

function movement.new() return { alongM = 0, offM = 0, speed = 0, order = {} } end

--- What it is to do from now on: the whole order each time.
function movement.order(m, order)
  local isNewWay = order.way and (not m.order.way or m.order.way.key ~= order.way.key)
  if isNewWay then m.isSet, m.why, m.alongM = false, nil, 0 end
  if not order.way then m.isSet, m.why = false, nil end
  if order.way and not isNewWay then order.way = m.order.way end
  m.order, m.toldAt = order, nil
end

local function setWay(m, body, at)
  local flat = body.route()
  if not flat then return end -- its AI has none yet
  local old = pairsOf(flat)
  local points, why = written(old, m.order.way, at, body.aim() or at)
  m.why = why
  if points then
    local out = {}
    for _, p in ipairs(points) do out[#out + 1], out[#out + 2], out[#out + 3] = p[1], body.groundAt(p[1], p[2]), p[2] end
    m.isSet = body.setRoute(out)
    m.paces = pace.of(m.order.way.points, m.order.way.fastM)
    m.why = not m.isSet and "NOT_TAKEN" or nil
  end
end

--- Faster than DCS on a straight, and down again in time; true while it is this that moves it.
local function push(m, body, heading, dt)
  local most = m.isSet and m.offM < MOST_OFF_M and pace.at(m.paces, m.alongM) or 0
  if most <= pace.TAXI_MS and (m.pushed or 0) <= most then m.pushed = nil return end
  if not m.pushed and m.speed < pace.TAXI_MS - 1 then return end -- it gets going by itself
  m.pushed = math.min(most, (m.pushed or m.speed) + GAINS * dt)
  return m.pushed
end

local function hold(m, body, at, heading, dt)
  local pushed = push(m, body, heading, dt)
  local stopM = m.order.stopM
  if not stopM then
    if pushed then body.setPace(math.cos(heading) * pushed, math.sin(heading) * pushed) end
    return
  end
  local left = m.isSet and stopM - m.alongM or 0 -- without its way it stands: DCS's own is not the one it was given
  local most = left <= THERE_M and 0 or math.min(math.sqrt(2 * SLOWS * left), CREEPS * left)
  if pushed and pushed <= most then most = pushed elseif m.speed <= most and most > 0 then return end
  m.pushed = pushed and most > 0 and most or nil
  body.setPace(math.cos(heading) * most, math.sin(heading) * most)
  return most == 0
end

--- While it is to stand its AI is not to want to roll: against our brake it would run its engine up (83 %, F-16, 2026-12-27). As it was once it goes.
local function idle(m, body, isToStand)
  if not body.wanted then return end -- an older source_ground.dll
  if isToStand then
    local wanted = body.wanted()
    if wanted and wanted > 0 then m.wanted = wanted body.setWanted(0) end
  elseif m.wanted then
    if body.wanted() == 0 then body.setWanted(m.wanted) end
    m.wanted = nil
  end
end

--- It is DCS's own again.
function movement.letGo(m, body) idle(m, body, false) end

--- The tower's own words before TAXIES are left alone: DCS lets it out of its parking place by itself, and one it has not let out never rolls.
local function tell(m, body)
  local status = body.status()
  m.status = status
  if status ~= TAXIES and status ~= CROSSES and status ~= GIVEN_WAY then return end
  local wanted
  if m.order.tower == "GO" then wanted = status == CROSSES and CROSSES or TAXIES
  elseif m.order.tower == "TAXI" then wanted = GIVEN_WAY end
  if wanted and wanted ~= status then body.setStatus(wanted) end
end

--- Once a frame; false when the aircraft is not there any more, or flies.
function movement.step(m, body, now)
  local x, y, z, heading = body.pose()
  if not x then return false end
  local at = { x, z }
  if not m.at or now - m.now >= SEEN_S then -- not each frame moves it
    m.speed = m.at and way.dist(at, m.at) / (now - m.now) or 0
    m.at, m.now = at, now
    if y - body.groundAt(x, z) > FLIES_M then return false end
  end
  if m.order.way and not m.isSet and not m.why then setWay(m, body, at) end
  if m.isSet then m.alongM, m.offM = way.along(m.order.way.points, at, m.alongM, LOOK_M) end
  idle(m, body, hold(m, body, at, heading, m.steppedAt and now - m.steppedAt or 0))
  m.steppedAt = now
  if not m.toldAt or now - m.toldAt >= TELLS_S then m.toldAt = now tell(m, body) end
  return true
end

return movement
