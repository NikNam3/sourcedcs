-- In tools/dcs-ground: nix develop path:native -c lua tests/test.lua
package.path = "./?.lua;./tests/?.lua;" .. package.path
local way, movement, pace, fakeBody = require("way"), require("movement"), require("pace"), require("fake-body")

local failed, ran = 0, 0
local function test(name, fn)
  ran = ran + 1
  local ok, why = pcall(fn)
  if not ok then failed = failed + 1 end
  print((ok and "ok   " or "FAIL ") .. name .. (ok and "" or ": " .. tostring(why)))
end
local function near(a, b, by, what) if math.abs(a - b) > by then error((what or "") .. " " .. a .. " is not " .. b, 2) end end

-- DCS's own way: straight on for 600 m, a corner, 300 m to the runway
local function dcsWay(n)
  local points = way.fit({ { 0, 0 }, { 600, 0 }, { 600, 296 } }, (n or 100) - 1)
  points[#points + 1] = { 600, 300 }
  return points
end
-- ours: another corner
local OURS = { { 0, 0 }, { 200, 0 }, { 200, 150 }, { 600, 150 }, { 600, 300 } }

local function run(m, body, seconds, from, each)
  local now = from or 0
  for _ = 1, seconds * 20 do
    now = now + 0.05
    assert(movement.step(m, body, now))
    body.drive(0.05)
    if each then each(now) end
  end
  return now
end

test("a way becomes exactly as many points as asked, close to it all along", function()
  for _, n in ipairs({ 30, 60, 104, 200 }) do
    local points = way.fit(OURS, n)
    assert(#points == n)
    near(way.dist(points[1], OURS[1]) + way.dist(points[n], OURS[5]), 0, 0.01)
    for i = 1, n - 3 do for t = 0, 1, 0.2 do
      local _, off = way.along(OURS, way.curve(points, i, t))
      assert(off < 2.5, n .. " points: " .. off .. " m off")
    end end
  end
end)

test("how far along a way is not lost where it comes back beside itself", function()
  local loop = { { 0, 0 }, { 100, 0 }, { 100, 10 }, { 0, 10 } }
  near(way.along(loop, { 50, 6 }, 40, 30), 50, 0.1)
  near(way.along(loop, { 50, 6 }, 140, 30), 160, 0.1)
end)

test("a way to another runway end than DCS's is not taken", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  movement.order(m, { way = { key = "a", to = "RUNWAY", points = { { 0, 0 }, { 0, 400 }, { -900, 400 } } }, stopM = 0, tower = "TAXI" })
  run(m, body, 30)
  assert(m.why == "OTHER_END" and not m.isSet)
  near(way.dist(body.at(), { 0, 0 }), 0, 3)
end)

test("it drives our way to the end DCS had, and keeps DCS's last points", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  local last = { body.flat[298], body.flat[300], body.flat[295], body.flat[297] }
  movement.order(m, { way = { key = "a", to = "RUNWAY", points = OURS } })
  local worst = 0
  run(m, body, 160, 0, function() worst = math.max(worst, m.offM) end)
  assert(m.isSet and body.written == 1)
  assert(worst < 3, "off " .. worst)
  near(way.dist(body.at(), OURS[5]), 0, 12)
  assert(body.flat[298] == last[1] and body.flat[300] == last[2] and body.flat[295] == last[3] and body.flat[297] == last[4])
end)

test("it stops where it must, without a jerk, and goes on when told", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  movement.order(m, { way = { key = "a", to = "RUNWAY", points = OURS }, stopM = 300 })
  local before, hardest = 0, 0
  local now = run(m, body, 80, 0, function() hardest = math.max(hardest, before - body.v) before = body.v end)
  near(m.alongM, 300, 1)
  assert(m.alongM <= 300.5 and body.v == 0)
  assert(hardest / 0.05 < 3, "brakes with " .. hardest / 0.05)
  movement.order(m, { way = { key = "a" }, stopM = 420 })
  run(m, body, 40, now)
  near(m.alongM, 420, 1)
  assert(body.written == 1)
end)

test("it stands while its AI has no way yet, and until ours is in", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  body.hasRoute = false
  movement.order(m, { way = { key = "a", to = "RUNWAY", points = OURS }, stopM = 500 })
  local now = run(m, body, 5)
  assert(not m.isSet and body.v == 0)
  body.hasRoute = true
  run(m, body, 20, now)
  assert(m.isSet and body.v > 5)
end)

test("a new way while it rolls keeps what it has driven", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  movement.order(m, { way = { key = "a", to = "RUNWAY", points = OURS } })
  local now = run(m, body, 20)
  local at = body.at()
  local other = { { 0, 0 }, { 200, 0 }, { 200, 80 }, { 500, 80 }, { 500, 300 }, { 600, 300 } }
  movement.order(m, { way = { key = "b", to = "SPOT", points = other } })
  movement.step(m, body, now + 0.05)
  assert(m.isSet and body.written == 2)
  near(way.dist(body.at(), at), 0, 0.5)
  local worst = 0
  run(m, body, 150, now + 0.05, function() worst = math.max(worst, m.offM) end)
  assert(worst < 4.1, "off " .. worst)
  near(way.dist(body.at(), { 600, 300 }), 0, 1)
end)

test("too few points for the way: it says so, and stands", function()
  local body, m = fakeBody(dcsWay(12)), movement.new()
  local bends = { { 0, 0 } }
  for i = 1, 20 do bends[#bends + 1] = { 30 * i, i % 2 * 60 } end
  movement.order(m, { way = { key = "a", to = "SPOT", points = bends }, stopM = 100 })
  run(m, body, 5)
  assert(m.why == "NO_ROOM" and body.written == 0 and body.v == 0)
end)

test("DCS's tower: nobody waits for one that taxis, and it lets each out of its parking place itself", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  local function told(status, now) body.status_ = status movement.step(m, body, now) return body.status_ end
  movement.order(m, { way = { key = "a", to = "RUNWAY", points = OURS }, stopM = 0, tower = "TAXI" })
  assert(told(6, 1) == 6, "starting is left alone")
  assert(told(8, 2) == 8, "waiting to be let out too")
  assert(told(9, 3) == 23 and told(10, 4) == 23, "on its way")
  movement.order(m, { way = { key = "a" }, tower = "GO" })
  assert(told(23, 61) == 9 and told(10, 62) == 10 and told(14, 63) == 14)
  movement.order(m, {})
  assert(told(9, 64) == 9)
end)

test("on a straight it is faster than DCS drives, faster still back along the runway, and slow before each bend", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  movement.order(m, { way = { key = "a", to = "RUNWAY", points = OURS, fastM = 350 } })
  local most, before, hardest = { 0, 0, 0 }, 0, 0
  run(m, body, 150, 0, function()
    local part = m.alongM < 190 and 1 or m.alongM > 360 and m.alongM < 740 and 2 or 0
    if part > 0 then most[part] = math.max(most[part], body.v) end
    for _, bend in ipairs({ 200, 350, 750 }) do if math.abs(m.alongM - bend) < 1 then most[3] = math.max(most[3], body.v) end end
    if m.isSet then hardest = math.max(hardest, before - body.v) end
    before = body.v
  end)
  near(most[1], 11, 0.3, "taxiway")
  near(most[2], 15, 0.3, "runway")
  assert(most[3] <= 8, "no faster than DCS into a bend, which slows for it by itself: " .. most[3])
  assert(hardest / 0.05 < 3, "brakes with " .. hardest / 0.05)
end)

test("a hold line is stronger than the push, and a standing one is not pushed", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  movement.order(m, { way = { key = "a", to = "RUNWAY", points = OURS, fastM = 0 }, stopM = 500 })
  local furthest = 0
  local now = run(m, body, 100, 0, function() furthest = math.max(furthest, m.alongM) end)
  assert(body.v == 0 and furthest <= 500.5, "went to " .. furthest)
  movement.order(m, { way = { key = "a" }, stopM = 560 })
  run(m, body, 40, now)
  near(m.alongM, 560, 1)
end)

test("while it stands its AI does not want to roll, and once it goes or is let go it wants what it did", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  movement.order(m, { way = { key = "a", to = "RUNWAY", points = OURS }, stopM = 300 })
  local now = run(m, body, 120)
  near(m.alongM, 300, 1, "stands")
  assert(body.wanted_ == 0, body.wanted_)
  movement.order(m, { way = { key = "a" }, stopM = 420 })
  run(m, body, 5, now)
  assert(body.wanted_ == 8 and m.alongM > 301, m.alongM)
  now = run(m, body, 120, now + 5)
  assert(body.wanted_ == 0)
  movement.letGo(m, body)
  assert(body.wanted_ == 8)
end)

test("one that is gone is let go", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  body.isGone = true
  assert(movement.step(m, body, 1) == false)
end)

test("an aircraft that flies is let go at once, whoever it is: its pace is never touched", function()
  local body, m = fakeBody(dcsWay()), movement.new()
  local pose = body.pose
  body.pose = function() local x, _, z, h = pose() return x, 50 + 40, z, h end
  movement.order(m, { stopM = 0 })
  assert(movement.step(m, body, 1) == false and body.pushed == nil)
end)

test("the tower is asked twice a second at most, and at once after a new order", function()
  local body, m, asked = fakeBody(dcsWay()), movement.new(), 0
  body.status = function() asked = asked + 1 return 9 end
  movement.order(m, { stopM = 0, tower = "TAXI" })
  for i = 1, 100 do movement.step(m, body, i / 50) end
  assert(asked <= 5, asked)
  movement.order(m, { stopM = 0, tower = "GO" })
  movement.step(m, body, 2.01)
  assert(asked <= 6 and m.toldAt == 2.01)
end)

print(ran .. " tests, " .. failed .. " failed")
os.exit(failed == 0 and 0 or 1)
