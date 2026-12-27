-- How fast an aircraft may taxi at each place of its way. DCS drives TAXI_MS on every straight and 4 m/s in every bend and has no word for more,
-- so where the way allows it, the aircraft is pushed (movement.lua). Pure.
--   - a straight: STRAIGHT_MS, and RUNWAY_MS from `fastM` on, the runway it taxies back along
--   - a bend: what is as easy for the aircraft in a wide one as in a narrow one; it is that slow before the bend begins
--   - the end of the way: END_MS
local way = SOURCE_GROUND_WAY or require("way")
local pace = {}

pace.TAXI_MS = 8.33     -- DCS's own (seen in DCS 2.9.34, 2026-12-27)
local STRAIGHT_MS = 11  -- 21 kt
local RUNWAY_MS = 15    -- 29 kt
local BEND_MS, END_MS = 4, 3
local SIDEWAYS = 0.8    -- m/s^2, in a bend
local SLOWS = 0.7       -- m/s^2: easier than the most it can
local BEND_M = 6        -- way.lua looks so far to both sides

--- One speed for each metre of the way.
function pace.of(points, fastM)
  local places = way.walk(points)
  local out = {}
  for i = 1, #places do
    local most = fastM and i - 1 >= fastM and RUNWAY_MS or STRAIGHT_MS
    local bend = math.rad(way.bendAt(places, i))
    out[i] = bend > 0.01 and math.max(BEND_MS, math.min(most, math.sqrt(SIDEWAYS * BEND_M / bend))) or most
  end
  out[#out] = END_MS
  for i = #out - 1, 1, -1 do out[i] = math.min(out[i], math.sqrt(out[i + 1] ^ 2 + 2 * SLOWS)) end
  return out
end

--- The speed at `alongM`, and at once what comes in the next metre.
function pace.at(speeds, alongM)
  local i = math.max(1, math.min(#speeds, math.floor(alongM) + 1))
  return math.min(speeds[i], speeds[i + 1] or speeds[i])
end

return pace
