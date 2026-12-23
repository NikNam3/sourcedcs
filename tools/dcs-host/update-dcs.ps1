# The desktop icon "Update DCS": stops the server, runs DCS's own updater, then starts the server through
# start-dcs.ps1, which repairs MissionScripting.lua before DCS reads it. Runs elevated.
$Dcs = 'C:\Program Files\Eagle Dynamics\DCS World Server'
$StartTask = 'SOURCE DCS - Start DCS server'

function Stop-Dcs {
  $running = Get-Process DCS_server -ErrorAction SilentlyContinue
  if (-not $running) { return }
  $running | ForEach-Object { $_.CloseMainWindow() | Out-Null }
  $running | Wait-Process -Timeout 45 -ErrorAction SilentlyContinue
  Get-Process DCS_server -ErrorAction SilentlyContinue | Stop-Process -Force
}

Write-Host 'This stops the DCS server (players are disconnected), updates it and starts it again.'
if ((Read-Host 'Type Y to go on') -ne 'Y') { exit }

Stop-Dcs
Write-Host 'Updating. Answer the updater window if it asks something.'
Start-Process "$Dcs\bin\DCS_updater.exe" -ArgumentList 'update' -WorkingDirectory $Dcs -Wait
# The updater can hand over to a second copy of itself: go on only when none has run for 10 s.
$quiet = 0
while ($quiet -lt 10) {
  Start-Sleep 1
  if (Get-Process DCS_updater -ErrorAction SilentlyContinue) { $quiet = 0 } else { $quiet++ }
}
Stop-Dcs   # the updater may have started the server itself, with the file still reset
Start-ScheduledTask -TaskName $StartTask
Write-Host 'Done: the server is starting.'
Start-Sleep 5
