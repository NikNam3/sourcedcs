-- Loaded into the server hook once. It moves the hidden vehicles (10 reports a second to each player) and holds the trial DLLs.
-- Places are the ship's own: metres ahead (f) and right (r) of her middle, heading in radians from her bow.
if not SDCS_SHOW then SDCS_SHOW = { movers = {}, err = nil } end
local S = SDCS_SHOW
local DIR = lfs.writedir() .. [[Scripts\SourceGround\]]
local function dll(file, entry) local l = package.loadlib(DIR .. file, entry) return l and l() or nil end
S.d = S.d or dll("showtrial.dll", "luaopen_trial") -- ship parts, crew walking and signs, vehicles (../tower-trial/trial.c, native/build.sh)
S.x = S.x or dll("showextra.dll", "luaopen_showextra") -- ship speaker, moving parts of an aircraft (native/extra.c)

local DECK = 20.15
local function each(fn) for _, i in ipairs(net.get_player_list()) do if i ~= 1 then fn(i) end end end
local function wrap(a) return (a + math.pi) % (2 * math.pi) - math.pi end

-- the place `s` metres along a path, and the direction there
local function along(path, s)
  for i = 2, #path do
    local a, b = path[i - 1], path[i]
    local len = math.sqrt((b[1] - a[1]) ^ 2 + (b[2] - a[2]) ^ 2)
    if s <= len or i == #path then
      local k = len > 0 and math.min(1, s / len) or 1
      return a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, math.atan2(b[2] - a[2], b[1] - a[1]), i == #path and s >= len
    end
    s = s - len
  end
end

local function tell(m, f, r, h, vf, vr, now)
  m.at = { f, r, h }
  each(function(i) S.d.tell(m.id, i, f, DECK - m.lower, r, h % (2 * math.pi), vf, 0, vr, now) end)
end

-- A player's DCS keeps a vehicle on the sailing deck only while it is told where the vehicle is: every mover reports until it is removed.
local function put(name, m)
  local old = S.movers[name]
  if old and old.id == m.id then m.at, m.h = old.at, old.h end
  S.movers[name] = m
end
-- m = { id, path, speed, lower, back, face }: drives the path once and then stands. `back` drives it tail first, `face` is where it looks while it stands.
function S.drive(name, m) put(name, m) m.s = 0 end
-- m = { id, jet, lower, gear, bar }: stays before (or behind) the jet the hook is rolling
function S.tow(name, m) m.isTow = true m.last = nil put(name, m) end

local function stepDrive(m, now, dt)
  local f, r, dir, isEnd = along(m.path, m.s)
  if not isEnd then m.s = m.s + m.speed * dt end
  if m.axles and m.rearSteer then -- the path is the fixed front axle's; the steering rear end swings out behind it
    local v = isEnd and 0 or m.speed
    local h = m.back and dir + math.pi or dir
    tell(m, f - m.axles[1] * math.cos(h), r - m.axles[1] * math.sin(h), h, v * math.cos(dir), v * math.sin(dir), now)
    return true
  end
  if m.axles then -- the path is the front axle's; the rear axle trails it; axles = { metres ahead of the middle, metres behind it }
    local front, back = m.axles[1], m.axles[2]
    local L = front + back
    m.rear = m.rear or { f - L * math.cos(dir), r - L * math.sin(dir) }
    local h = math.atan2(r - m.rear[2], f - m.rear[1])
    m.rear = { f - L * math.cos(h), r - L * math.sin(h) }
    local v = isEnd and 0 or m.speed
    tell(m, m.rear[1] + back * math.cos(h), m.rear[2] + back * math.sin(h), h, v * math.cos(h), v * math.sin(h), now)
    return true
  end
  local want = m.face or (m.back and dir + math.pi or dir)
  m.h = m.h and m.h + math.max(-0.8 * dt, math.min(0.8 * dt, wrap(want - m.h))) or want
  local v = isEnd and 0 or m.speed
  tell(m, f, r, m.h, v * math.cos(dir), v * math.sin(dir), now)
  return true
end

local function stepTow(m, now, dt)
  local seen = net.json2lua(SOURCE_GROUND.call('{"do":"deckLook"}'))
  local isTold = false
  for _, o in ipairs(seen.objects or {}) do
    if o.id == m.jet and o.f then
      isTold = true
      local h = math.rad(o.h)
      local d, side = m.gear + m.bar, m.side or 0 -- metres ahead of the jet's middle, and to its right
      local f, r = o.f + d * math.cos(h) - side * math.sin(h), o.r + d * math.sin(h) + side * math.cos(h)
      local vf, vr = 0, 0
      if m.last and dt > 0 then vf, vr = (f - m.last[1]) / dt, (r - m.last[2]) / dt end
      if math.abs(vf) > 4 or math.abs(vr) > 4 then vf, vr = 0, 0 end
      m.last = { f, r }
      tell(m, f, r, h + math.pi, vf, vr, now)
    end
  end
  if not isTold and m.at then tell(m, m.at[1], m.at[2], m.at[3], 0, 0, now) end -- the jet has not set off yet
  return true
end

-- m = { pivot = { f, r }, axis, d, amp, period, t0 }: stands d metres from the pivot (a nose wheel) on a line that swings amp radians to each side of axis
local function stepSwing(m, now)
  local t = now - m.t0
  local w = 2 * math.pi / m.period
  local swung = t < m.ends and m.amp * math.sin(w * t) or 0
  local turns = t < m.ends and m.amp * w * math.cos(w * t) or 0
  local a = m.axis + swung
  m.face = a + math.pi
  tell(m, m.pivot[1] + m.d * math.cos(a), m.pivot[2] + m.d * math.sin(a), m.face, -m.d * math.sin(a) * turns, m.d * math.cos(a) * turns, now)
  return true
end
function S.swing(name, m) m.isSwing, m.t0 = true, DCS.getModelTime() put(name, m) end

-- m = { jet, samples = { { jf, jr, f, r, h }, ... } }: where to stand for where the jet is, so it keeps step with the jet, forwards and back
local function stepFollow(m, now, dt)
  local seen = net.json2lua(SOURCE_GROUND.call('{"do":"deckLook"}'))
  for _, o in ipairs(seen.objects or {}) do
    if o.id == m.jet and o.f then
      local best, near
      for i = math.max(1, m.i - 40), math.min(#m.samples, m.i + 40) do
        local p = m.samples[i]
        local d = (p[1] - o.f) ^ 2 + (p[2] - o.r) ^ 2
        if not near or d < near then best, near = i, d end
      end
      m.i, m.part = best, 0
      -- between that place and a neighbour, so it glides instead of hopping from one to the next
      for _, a in ipairs({ best - 1, best }) do
        local p, q = m.samples[a], m.samples[a + 1]
        if p and q then
          local df, dr = q[1] - p[1], q[2] - p[2]
          local t = ((o.f - p[1]) * df + (o.r - p[2]) * dr) / math.max(df * df + dr * dr, 1e-9)
          if t >= 0 and t <= 1 then m.i, m.part = a, t end
        end
      end
    end
  end
  local a, b = m.samples[m.i], m.samples[m.i + 1] or m.samples[m.i]
  local p = {}
  for k = 3, 5 do p[k] = a[k] + ((k == 5 and wrap(b[k] - a[k])) or (b[k] - a[k])) * (m.part or 0) end
  local vf, vr = 0, 0
  if m.at and dt > 0 then vf, vr = (p[3] - m.at[1]) / dt, (p[4] - m.at[2]) / dt end
  if math.abs(vf) > 4 or math.abs(vr) > 4 then vf, vr = 0, 0 end
  tell(m, p[3], p[4], p[5], vf, vr, now)
  return true
end
function S.follow(name, m) m.i = 1 put(name, m) end

-- m = { man, ship }: stays over that walker wherever he goes (the marker the human finds him by)
local function stepOver(m, now, dt)
  local i = -1
  for entry in (S.d.men(m.ship) .. "| "):gmatch("(.-)| ") do
    if i == m.man then
      local w = {} for x in entry:gmatch("%S+") do w[#w + 1] = x end
      local f, r = tonumber(w[5]), tonumber(w[7])
      if f and m.smooth then -- along the deck only: his steady speed since he set off, so the thing rolls evenly; his position only corrects it slowly
        m.f0 = m.f0 or f
        if not m.t0 and math.abs(f - m.f0) > 0.05 then m.t0 = now - dt m.x = m.f0 + m.df end
        local v = 0
        if f ~= m.last then m.moved = now end
        m.last = f
        if m.t0 then
          if now - m.moved < 0.4 then v = now - m.t0 > 1.5 and (f - m.f0) / (now - m.t0) or (f > m.f0 and 1.7 or -1.7) end
          m.x = m.x + v * dt + (v == 0 and 0.08 or 0.03) * (f + m.df - m.x)
          tell(m, m.x, r + (m.dr or 0), 0, v, 0, now)
        end
      elseif f then
        local vf, vr = 0, 0
        if m.at and dt > 0 then vf, vr = (f - m.at[1]) / dt, (r - m.at[2]) / dt end
        if math.abs(vf) > 4 or math.abs(vr) > 4 then vf, vr = 0, 0 end
        tell(m, f + (m.df or 0), r + (m.dr or 0), 0, vf, vr, now)
      end
    end
    i = i + 1
  end
  return true
end
function S.over(name, m) put(name, m) end

S.frame = function()
  local now = DCS.getModelTime()
  for _, run in pairs(S.runs or {}) do -- running men: the run movement is sent to each again every `every` seconds, on the server's own clock
    if not run.next or math.abs(now - run.next) > 5 then run.next = now end
    if now >= run.next then run.next = run.next + run.every run.send() end
  end
  local dt = S.was and now - S.was or 0
  if S.was and dt >= 0 and dt < 0.095 then return end -- a new mission starts its clock again: dt is then negative
  if dt < 0 then dt = 0 end
  S.was = now
  for name, m in pairs(S.movers) do
    if not (m.man and stepOver or m.samples and stepFollow or m.isSwing and stepSwing or m.isTow and stepTow or stepDrive)(m, now, math.min(dt, 0.3)) then S.movers[name] = nil end
  end
end

if not S.isHooked then
  S.isHooked = true
  DCS.setUserCallbacks({
    onSimulationFrame = function() if SDCS_SHOW and SDCS_SHOW.frame then local ok, e = pcall(SDCS_SHOW.frame) if not ok then SDCS_SHOW.err = tostring(e) SDCS_SHOW.movers = {} end end end,
    onPlayerConnect = function() if SDCS_SHOW then SDCS_SHOW.movers = {} end end, -- a joining player must not get a flood mid-load
  })
end
return "stage ready, trial " .. tostring(S.d ~= nil) .. ", extra " .. tostring(S.x ~= nil)
