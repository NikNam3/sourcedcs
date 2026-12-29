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

-- On a deck: pulled ahead and round a corner, then pushed back
local deck, fakeDeck = require("deck"), require("fake-deck")
local function arc() local out = {} for a = 0, 90, 5 do out[#out + 1] = { 20 + 8 * math.sin(math.rad(a)), 8 - 8 * math.cos(math.rad(a)), a } end return out end
local function deckOrder(more)
  local pull = { { 0, 0, 0 } }
  for _, p in ipairs(arc()) do pull[#pull + 1] = p end
  local order = { key = "a", fastMs = 1.5, legs = { pull, { { 28, 8, 90 }, { 28, -4, 90 } } } }
  for k, v in pairs(more or {}) do order[k] = v end
  return order
end
local function tow(m, body, tug, seconds, each)
  for _ = 1, seconds * 40 do
    local f, r, h = body.place()
    assert(deck.step(m, body, tug, 0.025))
    local f2, r2, h2 = body.place()
    if each then each(math.sqrt((f2 - f) ^ 2 + (r2 - r) ^ 2) / 0.025, math.abs(h2 - h) / 0.025) end
  end
end

test("deck: it goes the whole way without a jump, stands between the legs, and ends exactly there", function()
  local body, m, stood, last = fakeDeck(0, 0, 0), deck.new(), 0, 0
  deck.order(m, deckOrder())
  tow(m, body, nil, 60, function(ms, degS)
    assert(ms < 1.55 and degS < 15, ms .. " " .. degS)
    assert(math.abs(ms - last) < 0.12, "a jerk " .. ms - last)
    if last > 0.2 and ms <= 0.2 then stood = stood + 1 end
    last = ms
  end)
  assert(m.isThere and stood == 2, stood)
  near(body.at[1], 28, 0.02) near(body.at[2], -4, 0.02) near(body.at[3], 90, 0.01)
end)

test("deck: held it comes to a stand and goes on; told the same way again it does not begin anew", function()
  local body, m = fakeDeck(0, 0, 0), deck.new()
  deck.order(m, deckOrder())
  tow(m, body, nil, 6)
  deck.order(m, { key = "a", fastMs = 1.5, isHeld = true })
  tow(m, body, nil, 5)
  local at = body.at[1]
  assert(at > 2)
  tow(m, body, nil, 5)
  near(body.at[1], at, 0.001)
  deck.order(m, { key = "a", fastMs = 1.5 })
  tow(m, body, nil, 60)
  assert(m.isThere)
end)

test("deck: it is taken up in the middle of a way; a way it was never told is not taken", function()
  local body, m = fakeDeck(28, 6, 90), deck.new()
  assert(deck.order(m, { key = "a", fastMs = 1 }) == false)
  assert(deck.step(m, body, nil, 0.02))
  local first = 20 + 0
  for i = 2, #arc() do first = first + math.sqrt((arc()[i][1] - arc()[i - 1][1]) ^ 2 + (arc()[i][2] - arc()[i - 1][2]) ^ 2) end
  deck.order(m, deckOrder({ alongM = first + 2 }))
  tow(m, body, nil, 0.025)
  near(body.at[2], 6, 0.05) near(body.at[3], 90, 0.01)
end)

test("deck: one place alone: it is put there, high or low, and stays", function()
  local body, m = fakeDeck(28, 6, 90), deck.new()
  deck.order(m, { key = "a", fastMs = 1, up = 10.7, legs = { { { -40, 3, 270 } } } })
  tow(m, body, nil, 1)
  assert(m.isThere and body.at[1] == -40 and body.at[3] == 270 and body.up == 10.7 and body.moved == 1, body.moved)
end)

test("deck: one that DCS lifts from the hangar to the flight deck is put back down", function()
  local body, m = fakeDeck(28, 6, 90), deck.new()
  deck.order(m, { key = "a", fastMs = 1, up = 10.7, legs = { { { -3, 5, 90 } } } })
  for _ = 1, 3 do deck.step(m, body, nil, 0.02) end
  body.up = 21
  deck.step(m, body, nil, 0.02)
  assert(body.up == 10.7 and body.at[1] == -3, body.up)
end)

test("deck: the tractor stays before the nose and swings to the side it turns to", function()
  local body, tug, m, most = fakeDeck(0, 0, 0), fakeDeck(11, 0, 0), deck.new(), 0
  deck.order(m, deckOrder({ tug = { gearM = 5.5, barM = 5.5 } }))
  for _ = 1, 60 * 40 do
    local f, r = tug.place()
    assert(deck.step(m, body, tug, 0.025))
    local h = math.rad(body.at[3])
    near(math.sqrt((tug.at[1] - body.at[1] - 5.5 * math.cos(h)) ^ 2 + (tug.at[2] - body.at[2] - 5.5 * math.sin(h)) ^ 2), 5.5, 0.001)
    assert(math.sqrt((tug.at[1] - f) ^ 2 + (tug.at[2] - r) ^ 2) / 0.025 < 9, "the tractor jumps")
    most = math.max(most, tug.at[3] - body.at[3])
  end
  assert(most > 20 and most <= 60, most)
end)

test("deck: a heading over the bow is turned the short way; one that is gone is let go", function()
  local body, m = fakeDeck(0, 0, 350), deck.new()
  deck.order(m, { key = "a", fastMs = 1, legs = { { { 0, 0, 350 }, { 5, 0, 10 } } } })
  tow(m, body, nil, 3, function(_, degS) assert(degS < 15 or degS > 340 / 0.025, degS) end)
  assert(m.legM > 0.5)
  body.isGone = true
  assert(deck.step(m, body, nil, 0.02) == false)
end)

local final, fakeFinal = require("final"), require("fake-final")
local ORDER = { line = { f = 0, r = 10, deg = 9 }, touchF = -88, upM = 22, slope = 0.0625 }
local function flyDown(o, seconds, held)
  local b, m, isOn = fakeFinal(o), final.new(ORDER), true
  for _ = 1, seconds * 30 do
    if held and isOn then isOn = final.step(m, b, 1 / 30) end
    b.fly(1 / 30)
  end
  return b, m, isOn
end

test("one that comes down beside and above the line is on it at the touchdown and takes a wire", function()
  for _, heading in ipairs({ 0, 2.1, -1 }) do
    local o = { f = -1400, right = 40, y = 112, shipHeading = heading }
    local alone = flyDown(o, 70, false)
    assert(alone.ms > 20, "without it, it floats over")
    local b, _, isOn = flyDown(o, 70, true)
    near(b.right, 0, 0.5)
    assert(b.ms == 0 and not isOn, "aboard, and it is let go")
    assert(b.most < 0.2, "never thrown")
  end
end)

test("one that is not on this final is left alone", function()
  for _, o in ipairs({ { f = -3000, right = 0, y = 210 }, { f = -900, right = 400, y = 73 }, { f = -900, right = 0, y = 180 }, { f = 60, right = 0, y = 60 } }) do
    local b, m = fakeFinal(o), final.new(ORDER)
    for _ = 1, 10 do assert(final.step(m, b, 1 / 30)) b.f = b.f + 1 end
    assert(b.nudged == 0)
  end
end)

test("one that is gone is over", function()
  local b, m = fakeFinal({ f = -900, right = 0, y = 73 }), final.new(ORDER)
  b.isGone = true
  assert(not final.step(m, b, 1 / 30))
end)

print(ran .. " tests, " .. failed .. " failed")
os.exit(failed == 0 and 0 or 1)
