-- An aircraft as DCS taxis one: it drives along the B-spline over its route's points, never back to the start of it, at TAXI_MS where nothing
-- slows it, and at BEND_MS in a bend.
local way = require("way")
local TAXI_MS, BEND_MS, BEND_RAD = 8, 4, 0.05

return function(points)
  local b = { status_ = 9, part = 1, t = 0, v = 0, wanted_ = TAXI_MS, pushed = nil, written = 0 }
  local flat = {}
  for _, p in ipairs(points) do flat[#flat + 1], flat[#flat + 2], flat[#flat + 3] = p[1], 50, p[2] end
  b.flat = flat
  local function list() local out = {} for i = 1, #b.flat / 3 do out[i] = { b.flat[3 * i - 2], b.flat[3 * i] } end return out end
  function b.at() return way.curve(list(), b.part, b.t) end
  function b.pose()
    if b.isGone then return nil end
    local a, c = b.at(), way.curve(list(), b.part, b.t + 0.01)
    return a[1], 50, a[2], math.atan2(c[2] - a[2], c[1] - a[1])
  end
  function b.aim() return b.at() end
  function b.route() return b.hasRoute ~= false and b.flat or nil end
  function b.setRoute(new) if #new ~= #b.flat then return false end b.flat = new b.written = b.written + 1 return true end
  function b.setPace(x, z) b.pushed = math.sqrt(x * x + z * z) return true end
  function b.wanted() return b.wanted_ end
  function b.setWanted(v) b.wanted_ = v return true end
  function b.status() return b.status_ end
  function b.setStatus(s) b.status_ = s return true end
  function b.groundAt() return 50 end
  local function isBend()
    local points = list()
    local function course(t) local a, c = way.curve(points, b.part, t), way.curve(points, b.part, t + 0.01) return math.atan2(c[2] - a[2], c[1] - a[1]) end
    return math.abs(math.sin(course(0.99) - course(0))) > BEND_RAD
  end
  function b.drive(dt)
    local most = math.min(isBend() and BEND_MS or TAXI_MS, b.wanted_)
    b.v = b.pushed or (b.v > most and math.max(most, b.v - 2 * dt) or math.min(b.v + 1.5 * dt, most))
    b.pushed = nil
    local left, points = b.v * dt, list()
    while left > 1e-6 and (b.part < #points - 3 or b.t < 1) do
      local a = way.curve(points, b.part, b.t)
      local t = math.min(1, b.t + 0.01)
      local d = way.dist(a, way.curve(points, b.part, t))
      if d > left then b.t = b.t + (t - b.t) * left / d return end
      left, b.t = left - d, t
      if b.t >= 1 and b.part < #points - 3 then b.part, b.t = b.part + 1, 0 end
    end
  end
  return b
end
