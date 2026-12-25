-- A DCS hook (Saved Games\...\Scripts\Hooks): a mission reloaded inside the running server gets its weather, start time and
-- an admin's request too. When a mission stops, prepare-mission.ps1 writes the next one while DCS closes this one (about
-- 14 s). A stop can also be DCS closing, so a request counts as used only once DCS runs the written mission: at the start
-- the script is told which start time DCS runs. Both run beside DCS, which never waits for them.
local SCRIPT = [[C:\Program Files\SOURCE DCS\prepare-mission.ps1]]
local TODAY = 'SOURCE_today.miz'

local function run(switches)
  os.execute('start "" /b powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' .. SCRIPT .. '" ' .. switches)
end

local function guarded(fn)
  return function()
    local ok, problem = pcall(fn)
    if not ok then log.write('SOURCE_RELOAD', log.ERROR, tostring(problem)) end
  end
end

DCS.setUserCallbacks({
  onSimulationStop = guarded(function() run('-Reload') end),
  onSimulationStart = guarded(function()
    if not string.find(DCS.getMissionFilename() or '', TODAY, 1, true) then return end
    run(string.format('-Started %d', DCS.getCurrentMission().mission.start_time))
  end),
})
