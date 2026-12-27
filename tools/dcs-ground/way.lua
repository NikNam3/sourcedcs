-- A way as DCS's taxi route holds one: exactly `count` points, close together in the curves and far apart on the straights. Pure: no DCS here,
-- so tests/way.test.lua runs it. Points are { x, z }. DCS drives a B-spline over them (native/aircraft.c), which stays within OFF_M of the way.
local way = {}

local STEP_M = 1       -- the way is looked at once a metre
local BEND_M = 6       -- how it bends is seen over so far to both sides
local BEND_DEG = 3     -- less is straight
local NEAR_M, GROWS = 3.5, 0.45 -- between two points in a curve, and how much more for each metre away from one
local FAR_M = 120

local function dist(a, b) return math.sqrt((a[1] - b[1]) ^ 2 + (a[2] - b[2]) ^ 2) end

--- The way as places one STEP_M after the other, and its length.
function way.walk(points)
  local out, left = { { points[1][1], points[1][2] } }, STEP_M
  local length = 0
  for i = 2, #points do
    local a, b = points[i - 1], points[i]
    local len, at = dist(a, b), 0
    length = length + len
    while len - at >= left do
      at = at + left
      left = STEP_M
      out[#out + 1] = { a[1] + (b[1] - a[1]) * at / len, a[2] + (b[2] - a[2]) * at / len }
    end
    left = left - (len - at)
  end
  local last = points[#points]
  if dist(out[#out], last) > 0.2 then out[#out + 1] = { last[1], last[2] } end
  return out, length
end

local function bendAt(places, i)
  local a, p, b = places[math.max(1, i - BEND_M)], places[i], places[math.min(#places, i + BEND_M)]
  local turn = math.atan2(b[2] - p[2], b[1] - p[1]) - math.atan2(p[2] - a[2], p[1] - a[1])
  if a == p or b == p then return 0 end
  return math.abs(math.deg((turn + math.pi) % (2 * math.pi) - math.pi))
end

--- How far apart points may be at each place.
local function gaps(places)
  local gap = {}
  for i = 1, #places do gap[i] = bendAt(places, i) >= BEND_DEG and NEAR_M or FAR_M end
  gap[1], gap[#gap] = NEAR_M, NEAR_M -- the curve starts and ends beside its outermost points by a part of this
  for i = 2, #places do gap[i] = math.min(gap[i], gap[i - 1] + GROWS * STEP_M) end
  for i = #places - 1, 1, -1 do gap[i] = math.min(gap[i], gap[i + 1] + GROWS * STEP_M) end
  return gap
end

--- `points` as exactly `count` of them, the first and the last the same.
function way.fit(points, count)
  local places = way.walk(points)
  local gap, sum = gaps(places), { 0 }
  for i = 2, #places do sum[i] = sum[i - 1] + dist(places[i - 1], places[i]) / ((gap[i - 1] + gap[i]) / 2) end
  local out, i = { places[1] }, 1
  for k = 1, count - 2 do
    local want = sum[#places] * k / (count - 1)
    while sum[i + 1] < want do i = i + 1 end
    local t = (want - sum[i]) / (sum[i + 1] - sum[i])
    out[#out + 1] = { places[i][1] + (places[i + 1][1] - places[i][1]) * t, places[i][2] + (places[i + 1][2] - places[i][2]) * t }
  end
  out[#out + 1] = places[#places]
  return out
end

--- Where the curve over the points is after `t` (0 to 1) of its part `i`: DCS's own way of driving it.
function way.curve(points, i, t)
  local out = {}
  for j = 1, 2 do
    local a, b, c, d = points[i][j], points[i + 1][j], points[i + 2][j], points[i + 3][j]
    out[j] = (a + 4 * b + c) / 6 + (c - a) / 2 * t + (a - 2 * b + c) / 2 * t * t + (3 * b - a - 3 * c + d) / 6 * t * t * t
  end
  return out
end

--- How far along `points` the place nearest to `p` is, and how far off that it is. Not before `from` metres, nor farther than `most` beyond it.
function way.along(points, p, from, most)
  from = from or 0
  local best, off, len = from, math.huge, 0
  for i = 2, #points do
    local a, b = points[i - 1], points[i]
    local l = dist(a, b)
    if l > 0 and len + l > from and len <= from + (most or math.huge) then
      local t = ((p[1] - a[1]) * (b[1] - a[1]) + (p[2] - a[2]) * (b[2] - a[2])) / (l * l)
      t = math.max(0, (from - len) / l, math.min(1, t))
      local d = dist(p, { a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t })
      if d < off then best, off = len + l * t, d end
    end
    len = len + l
  end
  if off == math.huge then return len, dist(p, points[#points]) end
  return best, off
end

way.dist, way.bendAt = dist, bendAt
return way
