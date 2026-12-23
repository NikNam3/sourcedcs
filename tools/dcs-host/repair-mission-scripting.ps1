# Puts DCS's Scripts\MissionScripting.lua in the state the server needs. A DCS update resets the file.
#   - the DCS-gRPC line sits right after ScriptingSystem.lua, once;
#   - LotAtc Link's block is gone (the link crashes there and skips the sanitize block below it);
#   - everything else stays as DCS ships it, the sanitize block included.
# A file that does not look as expected is left alone. Exit codes: 0 right or repaired, 2 not recognised, 1 failed.
# Runs elevated, as the scheduled task "SOURCE DCS - Repair MissionScripting" (install.ps1).
param(
  [string]$Path = 'C:\Program Files\Eagle Dynamics\DCS World Server\Scripts\MissionScripting.lua',
  [string]$DataDir = "$env:ProgramData\SOURCE DCS"
)
$ErrorActionPreference = 'Stop'
$GrpcLine = 'dofile(lfs.writedir()..[[Scripts\DCS-gRPC\grpc-mission.lua]])'

New-Item -ItemType Directory -Force "$DataDir\backup" | Out-Null
function Write-Log([string]$text) {
  Add-Content "$DataDir\dcs-host.log" "$((Get-Date).ToUniversalTime().ToString('u')) repair: $text"
  Write-Output $text
}

try {
  # Latin-1 maps every byte to itself, so nothing but the lines below can change.
  $encoding = [Text.Encoding]::GetEncoding(28591)
  $before = [IO.File]::ReadAllText($Path, $encoding)
  $newline = if ($before.Contains("`r`n")) { "`r`n" } else { "`n" }
  $lines = $before -split "`r?`n"

  $anchors = @($lines | Where-Object { $_ -match '^\s*dofile\(\s*[''"]Scripts/ScriptingSystem\.lua[''"]\s*\)' })
  $missing = @('os', 'io', 'lfs' | Where-Object { $name = $_; -not ($lines | Where-Object { $_ -match "^\s*sanitizeModule\('$name'\)" }) })
  if ($anchors.Count -ne 1 -or $missing.Count -gt 0) {
    Write-Log "NOT RECOGNISED, left alone: $($anchors.Count) ScriptingSystem lines, sanitize lines missing: $($missing -join ',')"
    exit 2
  }

  $out = New-Object System.Collections.Generic.List[string]
  $afterLotAtc = $false
  foreach ($line in $lines) {
    if ($line -match '^\s*--\s*LotAtc Link automatic install\s*$') { continue }
    if ($line -match '^\s*dofile\(.*lotatcMissionServer\.lua') { $afterLotAtc = $true; continue }
    if ($afterLotAtc -and $line -match '^\s*--\s*End\s*$') { $afterLotAtc = $false; continue }
    $afterLotAtc = $false
    if ($line -match '^\s*dofile\(.*grpc-mission\.lua') { continue }
    $out.Add($line)
    if ($line -eq $anchors[0]) { $out.Add($GrpcLine) }
  }
  $after = $out -join $newline

  if ($after -ceq $before) { Write-Log 'already right'; exit 0 }
  $backup = "$DataDir\backup\MissionScripting-$((Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')).lua"
  Copy-Item $Path $backup
  [IO.File]::WriteAllText($Path, $after, $encoding)
  Write-Log "repaired; the file before it is $backup"
  exit 0
} catch {
  Write-Log "FAILED: $_"
  exit 1
}
