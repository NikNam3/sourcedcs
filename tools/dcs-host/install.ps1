# Installs the DCS host scripts on the DCS machine. Run elevated, as the user the server runs under. Safe to run again.
# The scripts go to Program Files, which only administrators can change, because one of them runs elevated.
param([string]$From = $PSScriptRoot)
$ErrorActionPreference = 'Stop'
$Dir = "$env:ProgramFiles\SOURCE DCS"
$Data = "$env:ProgramData\SOURCE DCS"
$Startup = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup"
$PowerShell = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$DcsExe = 'C:\Program Files\Eagle Dynamics\DCS World Server\bin\DCS_server.exe'
function Script-Args([string]$name, [string]$window) { "-NoProfile -ExecutionPolicy Bypass -WindowStyle $window -File `"$Dir\$name`"" }

New-Item -ItemType Directory -Force $Dir, "$Data\backup", "$env:USERPROFILE\Saved Games\DCS.dcs_serverrelease\Missions\Template" | Out-Null
foreach ($name in 'repair-mission-scripting.ps1', 'prepare-mission.ps1', 'start-dcs.ps1', 'update-dcs.ps1') { Copy-Item "$From\$name" $Dir -Force }

Copy-Item "$From\SourceMissionReload.lua" (New-Item -ItemType Directory -Force "$env:USERPROFILE\Saved Games\DCS.dcs_serverrelease\Scripts\Hooks").FullName -Force

function Add-Task([string]$name, [string]$script, [string]$level, [string]$dailyZulu = '') {
  $file, $switches = $script -split ' ', 2
  $action = New-ScheduledTaskAction -Execute $PowerShell -Argument "$(Script-Args $file 'Hidden') $switches".Trim()
  $principal = New-ScheduledTaskPrincipal -UserId "$env:COMPUTERNAME\$env:USERNAME" -LogonType Interactive -RunLevel $level
  # Priority 4 is normal; the default, 7, would start DCS below normal, since it inherits the task's priority.
  $settings = New-ScheduledTaskSettingsSet -Priority 4 -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
  $task = @{ TaskName = $name; Action = $action; Principal = $principal; Settings = $settings }
  if ($dailyZulu) {
    $task.Trigger = New-ScheduledTaskTrigger -Daily -At '00:00'
    $task.Trigger.StartBoundary = "2026-01-01T${dailyZulu}:00Z"   # a time with a Z does not move with daylight saving
  }
  Register-ScheduledTask @task -Force | Out-Null
}
Add-Task 'SOURCE DCS - Repair MissionScripting' 'repair-mission-scripting.ps1' 'Highest'
Add-Task 'SOURCE DCS - Start DCS server' 'start-dcs.ps1' 'Limited'
# The daily restart is at 06:00Z: the package it needs is there even if the website is not.
Add-Task 'SOURCE DCS - Renew weather' 'prepare-mission.ps1 -RenewOnly' 'Limited' '05:45'

$shell = New-Object -ComObject WScript.Shell
function Add-Shortcut([string]$path, [string]$arguments) {
  $link = $shell.CreateShortcut($path)
  $link.TargetPath = $PowerShell
  $link.Arguments = $arguments
  $link.WorkingDirectory = $Dir
  $link.IconLocation = "$DcsExe,0"
  $link.Save()
}
Add-Shortcut "$Startup\SOURCE DCS Server.lnk" (Script-Args 'start-dcs.ps1' 'Minimized')
$update = "$env:USERPROFILE\Desktop\Update DCS.lnk"
Add-Shortcut $update (Script-Args 'update-dcs.ps1' 'Normal')
$bytes = [IO.File]::ReadAllBytes($update)
$bytes[0x15] = $bytes[0x15] -bor 0x20   # "Run as administrator"
[IO.File]::WriteAllBytes($update, $bytes)

# The old Startup shortcut would start DCS before the repair: keep it in the backup folder.
Get-ChildItem "$Startup\*.lnk" | Where-Object { $shell.CreateShortcut($_.FullName).TargetPath -eq $DcsExe } |
  ForEach-Object { Move-Item $_.FullName "$Data\backup\" -Force; "moved $($_.Name) to the backup folder" }
'installed'
