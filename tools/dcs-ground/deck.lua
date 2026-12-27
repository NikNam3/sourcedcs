-- One object on a ship's deck, moved in the ship's own frame: metres ahead (f) and right (r) of her middle, h degrees from her bow, so she may
-- sail and turn meanwhile (docs/adr/0229). It goes exactly over the places it is given and decides nothing: which way is free is crc-sync's.
-- Pure: `body` is what native/deck.c offers for the object, or tests/fake-deck.lua.
--   order  { key, legs = { { { f, r, h }, ... }, ... }, fastMs, alongM, isHeld, up, tug = { gearM, barM } }
--          one leg of one place: it is put there at once, `up` metres high (the flight deck's height or the hangar's), without a way
--          one that has arrived and stands on the wrong one of the two is put back: DCS lifted a jet to the flight deck again (2026-12-27)
--          it stands still between two legs: there it changes from being pulled to being pushed. A new `key` is a new way, begun `alongM` along it
--          isHeld  it comes to a stand where it is, and goes on when that is over
--          tug     the tractor before it: metres from its middle to the nose gear, and from there to the tractor's middle
local deck = {}

local GAINS, SLOWS = 0.35, 0.45  -- m/s^2: a jet on a tow bar
local TURNS = 14                 -- degrees a second at most, so it is slow in a tight turn
local HITCH_DEG = 60             -- the tractor stands no more across the jet's nose than this
local SWINGS = 35                -- degrees a second, the tractor about the nose gear
local THERE_M = 0.001
local SLOWEST = 0.05             -- m/s: the last centimetres too are covered
local WRONG_DECK_M = 3
local LONGEST_S = 0.5            -- after a stutter it goes on, and does not jump

local function turn(from, to) return (to - from + 180) % 360 - 180 end
local function dist(a, b) return math.sqrt((a[1] - b[1]) ^ 2 + (a[2] - b[2]) ^ 2) end

local function legOf(points)
  local at = { 0 }
  for i = 2, #points do at[i] = at[i - 1] + dist(points[i - 1], points[i]) end
  return { points = points, at = at, length = at[#at] }
end

--- The place so far along a leg, and how many degrees it turns there for a metre.
local function placeAt(leg, m)
  local i = 1
  while i < #leg.points - 1 and leg.at[i + 1] < m do i = i + 1 end
  local a, b = leg.points[i], leg.points[i + 1] or leg.points[i]
  local len = (leg.at[i + 1] or leg.at[i]) - leg.at[i]
  local part = len > 0 and math.max(0, math.min(1, (m - leg.at[i]) / len)) or 1
  local by = turn(a[3], b[3])
  return a[1] + (b[1] - a[1]) * part, a[2] + (b[2] - a[2]) * part, a[3] + by * part, len > 0 and by / len or 0
end

function deck.new() return { speed = 0, doneM = 0, legM = 0, leg = 1, hitch = 0 } end

--- What it is to do from now on, the whole order each time; the way's places only the first time.
function deck.order(m, order)
  if order.legs and (not m.order or m.order.key ~= order.key) then
    m.legs, m.leg, m.legM, m.doneM, m.speed, m.isThere = {}, 1, 0, 0, 0, false
    for i, points in ipairs(order.legs) do m.legs[i] = legOf(points) end
    local left = order.alongM or 0
    while m.leg < #m.legs and left >= m.legs[m.leg].length do
      left = left - m.legs[m.leg].length
      m.doneM, m.leg = m.doneM + m.legs[m.leg].length, m.leg + 1
    end
    m.legM = math.min(left, m.legs[m.leg].length)
  elseif not m.order or m.order.key ~= order.key then return false end
  m.order = order
  return true
end

local function pace(m, leg, turnsPerM, dt)
  local left = leg.length - m.legM
  local most = math.min(m.order.fastMs, math.sqrt(2 * SLOWS * math.max(0, left)))
  if turnsPerM ~= 0 then most = math.min(most, TURNS / math.abs(turnsPerM)) end
  most = m.order.isHeld and 0 or math.max(SLOWEST, most)
  m.speed = math.max(m.speed - (m.order.isHeld and SLOWS or 2 * SLOWS) * dt, math.min(m.speed + GAINS * dt, most))
end

--- Where its tractor is: it steers the nose gear, so it stands across the jet's nose as much as the jet turns.
local function tugAt(m, f, r, h, turnsPerM, isBack, dt)
  local tug = m.order.tug
  local wanted = math.deg(math.atan(math.rad(turnsPerM) * tug.gearM))
  if isBack then wanted = -wanted end
  wanted = math.max(-HITCH_DEG, math.min(HITCH_DEG, wanted))
  if m.speed > SLOWEST then m.hitch = m.hitch + math.max(-SWINGS * dt, math.min(SWINGS * dt, wanted - m.hitch)) end
  local nose, bar = math.rad(h), math.rad(h + m.hitch)
  return f + tug.gearM * math.cos(nose) + tug.barM * math.cos(bar), r + tug.gearM * math.sin(nose) + tug.barM * math.sin(bar), h + m.hitch
end

--- Whether it is pushed on this leg: its places lead away from where its nose looks.
local function isPushed(leg)
  local a, b = leg.points[1], leg.points[2]
  return b ~= nil and (b[1] - a[1]) * math.cos(math.rad(a[3])) + (b[2] - a[2]) * math.sin(math.rad(a[3])) < 0
end

--- Once a frame; false when DCS has no such object any more. `tug` is the body of its tractor.
function deck.step(m, body, tug, dt)
  if m.isThere or not m.legs then
    local f, r, h, up = body.place()
    if f and up and m.isThere and m.order.up and math.abs(up - m.order.up) > WRONG_DECK_M then body.setPlace(f, r, h, m.order.up) end
    return f ~= nil
  end
  dt = math.min(dt, LONGEST_S)
  local leg = m.legs[m.leg]
  local _, _, _, turns = placeAt(leg, m.legM)
  pace(m, leg, turns, dt)
  m.legM = math.min(leg.length, m.legM + m.speed * dt)
  local f, r, h, turnsPerM = placeAt(leg, m.legM)
  if not body.setPlace(f, r, h, m.order.up) then return false end
  if m.order.tug and tug then tug.setPlace(tugAt(m, f, r, h, turnsPerM, isPushed(leg), dt)) end
  if leg.length - m.legM < THERE_M then
    m.speed = 0
    if m.leg == #m.legs then m.isThere = true else m.doneM, m.leg, m.legM = m.doneM + leg.length, m.leg + 1, 0 end
  end
  return true
end

return deck
