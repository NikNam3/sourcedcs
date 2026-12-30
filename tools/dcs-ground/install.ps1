# Installs the ground traffic's hook into a DCS profile, or removes it (-Remove). DCS must not run: it keeps the DLL open.
param([string]$From = $PSScriptRoot, [string]$DcsProfile = 'DCS.dcs_serverrelease', [switch]$Remove)
$ErrorActionPreference = 'Stop'
$Scripts = "$env:USERPROFILE\Saved Games\$DcsProfile\Scripts"
if (-not (Test-Path "$env:USERPROFILE\Saved Games\$DcsProfile")) { throw "no DCS profile $DcsProfile" }
$Hook, $Dir = "$Scripts\Hooks\SourceGround.lua", "$Scripts\SourceGround"

if ($Remove) {
  foreach ($file in $Hook, "$Dir\way.lua", "$Dir\pace.lua", "$Dir\movement.lua", "$Dir\deck.lua", "$Dir\final.lua", "$Dir\source_ground.dll") { if (Test-Path $file) { Remove-Item $file } }
  'removed'
  return
}
if (-not (Test-Path "$From\native\source_ground.dll")) { throw 'native\source_ground.dll is not there: build it first (README.md)' }
New-Item -ItemType Directory -Force "$Scripts\Hooks", $Dir | Out-Null
Copy-Item "$From\way.lua", "$From\pace.lua", "$From\movement.lua", "$From\deck.lua", "$From\final.lua", "$From\native\source_ground.dll" $Dir -Force
Copy-Item "$From\SourceGround.lua" $Hook -Force
'installed; it works from the next DCS start'
