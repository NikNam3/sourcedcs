-- The last mile to a ship's wires (docs/adr/0225): DCS flies an aircraft it has told to land, and here it is held on the line, metre by metre, down to the
-- deck. DCS's own final ends a few metres beside, above or below, and an S-3B then floats over the wires. Its attitude, engines and hook stay DCS's.
-- Pure: `body` is what native/ offers for the aircraft and the ship, or tests/fake-final.lua.
--   order  { line = { f, r, deg }, touchF, upM, slope }   metres ahead and right of the ship's middle and above the sea
--          line    a place on the middle of her landing area, and how far that points left of her bow
--          touchF  where its wheels are to be on deck, upM how high it is there, slope the climb of the path behind it, metres for each metre
--   step   false when it is over: aboard, or there is no such aircraft or ship any more. One that goes round is held again on its next pass
local final = {}

local FROM_M = 1500            -- behind the touchdown
local BESIDE_M, ABOVE_M = 150, 40 -- one farther off than this is not on this final
local ACROSS, ACROSS_MS = 0.4, 3  -- a second: this part of what is left, and no faster than that
local UP, UP_MS = 2, 4         -- DCS pushes against it: with half of it, it stayed 2 m high (2026-12-29)
local FIRM_M, DOWN, DOWN_MS = 47, 8, 6 -- so near the touchdown it is pressed onto the deck: its pilot flares half a metre above it, adds power and floats over the wires
local LEAVES_M = 75            -- so far over the touchdown it is down or going round
local ROLLS_MS = 22            -- slower than this over the deck, it is in the wires
local SPEED_S = 0.25           -- DCS moves it in some frames and not in others: over less than this its speed is no speed
local LONGEST_S = 0.1          -- after a stutter it is not thrown

local function within(v, most) return math.max(-most, math.min(most, v)) end

function final.new(order) return { order = order } end

--- How high it is to be, so far ahead of her middle.
function final.upAt(order, f) return order.upM + math.max(0, order.touchF - f) * order.slope end

--- From her middle: metres ahead, metres right of the landing area's own middle.
local function placeOf(order, at, ship)
  local c, s = math.cos(ship.heading), math.sin(ship.heading)
  local dx, dz = at.x - ship.x, at.z - ship.z
  local f, r = dx * c + dz * s, dz * c - dx * s
  return f, r - (order.line.r - (f - order.line.f) * math.tan(math.rad(order.line.deg)))
end

function final.step(m, body, dt)
  local at, ship = body.at(), body.ship()
  if not at or not ship then return false end
  local f, right = placeOf(m.order, at, ship)
  m.sinceS = (m.sinceS or 0) + dt
  if not m.fromF then m.fromF, m.sinceS = f, 0
  elseif m.sinceS >= SPEED_S then m.speed, m.fromF, m.sinceS = (f - m.fromF) / m.sinceS, f, 0 end
  m.f, m.right = f, right
  local above = at.y - final.upAt(m.order, f)
  local isOver = f > m.order.touchF
  if isOver and m.speed and math.abs(m.speed) < ROLLS_MS and math.abs(above) < 1 and math.abs(right) < 15 then return false end
  m.isHeld = f > m.order.touchF - FROM_M and f < m.order.touchF + LEAVES_M and math.abs(right) < BESIDE_M and math.abs(above) < ABOVE_M and (m.speed or 0) > ROLLS_MS
  if not m.isHeld then return true end
  dt = math.min(dt, LONGEST_S)
  local across = within(-ACROSS * right, ACROSS_MS) * dt
  local up = f > m.order.touchF - FIRM_M and within(-DOWN * above, DOWN_MS) or within(-UP * above, UP_MS)
  return body.nudge(-math.sin(ship.heading) * across, up * dt, math.cos(ship.heading) * across)
end

return final
