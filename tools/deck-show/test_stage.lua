-- The mover of stage.lua against a make-believe hook: what it would tell a player while driving and towing.
local told, T, cb = {}, 0, nil
local d = { tell = function(id, i, f, y, r, h, vf, vy, vr, now) told[#told + 1] = { id = id, i = i, f = f, y = y, r = r, h = h, vf = vf, vr = vr } end }
lfs = { writedir = function() return "" end }
package.loadlib = function(file) if file:find("showtrial") then return function() return d end end end
net = { get_player_list = function() return { 1, 7 } end, json2lua = function(x) return x end }
DCS = { getModelTime = function() return T end, setUserCallbacks = function(c) cb = c end }
local jetF = 0
SOURCE_GROUND = { call = function() jetF = jetF + 0.2 return { objects = { { id = 3, f = jetF, r = 0, h = 0 } } } end }
print(dofile("stage.lua"))
local function run(s) for _ = 1, s * 30 do T = T + 1 / 30 cb.onSimulationFrame() end end

SDCS_SHOW.drive("a", { id = 5, path = { { 0, 0 }, { 10, 0 }, { 10, 10 } }, speed = 2, lower = 2.43 })
run(15)
local last = told[#told]
assert(not SDCS_SHOW.err, SDCS_SHOW.err)
assert(SDCS_SHOW.movers.a, "a vehicle that stands is still reported")
assert(math.abs(last.f - 10) < 0.3 and math.abs(last.r - 10) < 0.3 and last.vf == 0 and last.vr == 0, "it ends at the end and stands")
assert(last.i == 7 and math.abs(last.y - (20.15 - 2.43)) < 1e-6 and math.abs(last.h - math.pi / 2) < 0.1, "to the player, in the deck, nose along the way")
local n = #told
assert(n > 130 and n < 155, "about ten reports a second, moving or standing, got " .. n)
SDCS_SHOW.movers = {}

told = {}
SDCS_SHOW.tow("t", { id = 5, jet = 3, lower = 2.43, gear = 5.4, bar = 3.2 })
run(3)
assert(not SDCS_SHOW.err, SDCS_SHOW.err)
local t = told[#told]
assert(math.abs(t.f - (jetF + 8.6)) < 0.01 and math.abs(t.h - math.pi) < 1e-6 and t.vf > 1.5 and t.vf < 2.5, "it stays before the nose, facing it, at the jet's speed")
cb.onPlayerConnect()
assert(next(SDCS_SHOW.movers) == nil, "a joining player stops all movers")
print("ok: mover drives, tows and stops")
