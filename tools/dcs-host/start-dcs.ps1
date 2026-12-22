# Starts the DCS server: repairs MissionScripting.lua first (elevated, through its scheduled task), then DCS. Runs at
# logon from the Startup folder and after an update (update-dcs.ps1). A failed repair is logged and never stops the
# server: a server without DCS-gRPC is better than none.
param([switch]$DryRun)
$Dcs = 'C:\Program Files\Eagle Dynamics\DCS World Server'
$RepairTask = 'SOURCE DCS - Repair MissionScripting'
$Log = "$env:LOCALAPPDATA\SOURCE DCS\start-dcs.log"
New-Item -ItemType Directory -Force (Split-Path $Log) | Out-Null
function Write-Log([string]$text) { Add-Content $Log "$((Get-Date).ToUniversalTime().ToString('u')) $text" }

if (-not $DryRun -and (Get-Process DCS_server -ErrorAction SilentlyContinue)) { Write-Log 'DCS is already running'; exit 0 }

try {
  $asked = Get-Date
  Start-ScheduledTask -TaskName $RepairTask -ErrorAction Stop
  $deadline = $asked.AddSeconds(30)
  do {
    Start-Sleep -Milliseconds 500
    $running = (Get-ScheduledTask -TaskName $RepairTask).State -eq 'Running'
    $info = Get-ScheduledTaskInfo -TaskName $RepairTask
    $done = -not $running -and $info.LastRunTime -ge $asked.AddSeconds(-2)
  } until ($done -or (Get-Date) -gt $deadline)
  Write-Log $(if ($done) { "repair finished, code $($info.LastTaskResult)" } else { 'repair did not finish in 30 s' })
} catch { Write-Log "repair could not run: $_" }

if ($DryRun) { Write-Log 'dry run: DCS not started'; exit 0 }
Start-Process "$Dcs\bin\DCS_server.exe" -WorkingDirectory $Dcs
Write-Log 'DCS started'
