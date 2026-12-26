# Writes today's mission before DCS starts (start-dcs.ps1): the newest mission in Missions\Template with the weather, start
# time and date the website hands out, saved as Missions\Today\SOURCE_today.miz and put first in the server's list. The
# original is never changed. It ends without an error whatever happens: DCS then starts with the file of the last start.
#   -RenewOnly   only fetch the package and send a report that is still owed (the 05:45Z task)
#   -Reload      a mission stopped inside the running DCS (SourceMissionReload.lua): write the next one, and keep what it
#                uses as `prepared`, since DCS may be closing or load too early
#   -Started n   DCS runs today's mission, which starts at n (seconds of the day): what was prepared for it is now used
# The website's answer (weather/src/package.ts in the repository) is saved and never expires: each planned day's weather and
# its fog on the in-game clock, an admin's open request, and the sunset of every day of the year. After the last planned
# day, that day repeats. The in-game clock runs whole hours away from real time, with
# sunset at about 00:00Z, and allows for the time DCS takes to load; the fog is counted from the start this script works out.
param(
  [switch]$RenewOnly,
  [switch]$Reload,
  [long]$Started = -1,
  [string]$Saved = "$env:USERPROFILE\Saved Games\DCS.dcs_serverrelease",
  [string]$Data = "$env:LOCALAPPDATA\SOURCE DCS",
  [string]$Url = 'https://sourcedcs.page/api/dcs-host',
  [long]$NowS = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(),
  [int]$FetchSeconds = $(if ($Reload) { 4 } else { 20 }),
  # From here until the mission runs (dcs.log): a reload, and the daily restart.
  [int]$LoadSeconds = $(if ($Reload) { 27 } else { 100 }),
  [int]$ReplaceSeconds = 20   # DCS locks the file until the mission has stopped, 6 to 12 s (dcs.log)
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$DayS = 86400
$PackageFile = Join-Path $Data 'weather-package.json'
$StateFile = Join-Path $Data 'weather-state.json'
$TokenFile = Join-Path $Data 'dcs-host-token.txt'
$Utf8 = New-Object Text.UTF8Encoding $false
New-Item -ItemType Directory -Force $Data | Out-Null
function Write-Log([string]$text) { Add-Content (Join-Path $Data 'start-dcs.log') "$((Get-Date).ToUniversalTime().ToString('u')) weather: $text" }

Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
# Finds where the values of a DCS table's own keys start and end, skipping texts, comments and inner tables. In C#: a
# mission is megabytes long.
Add-Type -TypeDefinition @'
using System.Collections.Generic;
public static class SourceDcsLua {
  public static Dictionary<string, int[]> Values(string s) {
    var found = new Dictionary<string, int[]>();
    int depth = 0, start = -1; string key = null;
    for (int i = 0; i < s.Length; i++) {
      char c = s[i];
      if (c == '-' && i + 1 < s.Length && s[i + 1] == '-') { while (i < s.Length && s[i] != '\n') i++; continue; }
      if (c == '"') {
        int from = i + 1;
        for (i++; i < s.Length && s[i] != '"'; i++) if (s[i] == '\\') i++;
        if (depth == 1 && start < 0 && s[from - 2] == '[') key = s.Substring(from, i - from);
        continue;
      }
      if (c == '=' && depth == 1 && key != null && start < 0) { start = i + 1; continue; }
      if (c == '{') depth++;
      if (c == '}') depth--;
      bool ends = (c == ',' && depth == 1) || (c == '}' && depth == 0);
      if (ends && start >= 0) { found[key] = new[] { start, i }; start = -1; key = null; }
      if (c == '}' && depth == 0) break;
    }
    return found;
  }
}
'@

function Get-Value([string]$lua, [string]$key) {
  $span = [SourceDcsLua]::Values($lua)[$key]
  if (-not $span) { throw "the file has no `"$key`"" }
  $lua.Substring($span[0], $span[1] - $span[0]).Trim()
}
function Set-Values([string]$lua, [hashtable]$values) {
  $spans = [SourceDcsLua]::Values($lua)
  foreach ($key in $values.Keys) { if (-not $spans.ContainsKey($key)) { throw "the file has no `"$key`"" } }
  # The last one first, so the places of the others stay right.
  foreach ($key in ($values.Keys | Sort-Object { $spans[$_][0] } -Descending)) {
    $lua = $lua.Remove($spans[$key][0], $spans[$key][1] - $spans[$key][0]).Insert($spans[$key][0], " $($values[$key])")
  }
  $lua
}

# ── the package ──

# DCS runs the mission file as code: only a plain table of numbers, simple texts and true/false may get into it.
$PlainTable = '\A(?>\s+|"[A-Za-z0-9 ._-]*"|[\[\]{}=,]|-?[0-9]+(?:\.[0-9]+)?|true|false)*\z'
function Read-Package([string]$json) {
  $package = $json | ConvertFrom-Json
  if ($package.version -ne 1 -or @($package.days).Count -lt 1 -or -not $package.sunset.'12-31') { throw 'the package is not one this script knows' }
  foreach ($mission in @($package.days) + @($package.request | Where-Object { $_ })) {
    if ($mission.table -isnot [string] -or $mission.table -cnotmatch $PlainTable) { throw "the weather table of $($mission.date) is no plain table" }
    $depth = 0
    foreach ($brace in [regex]::Matches($mission.table, '[{}]')) {
      if ($brace.Value -eq '{') { $depth++ } else { $depth-- }
      if ($depth -lt 0) { break }
    }
    if ($depth -ne 0) { throw "the weather table of $($mission.date) is not closed" }
    foreach ($key in @($mission.fog)) { if ($key) { [void][long]$key.zuluS; [void][long]$key.visibilityM; [void][long]$key.thicknessM } }
  }
  $package
}
function Get-Headers {
  if (-not (Test-Path $TokenFile)) { throw "no token: $TokenFile is missing" }
  @{ Authorization = "Bearer $((Get-Content $TokenFile -Raw).Trim())" }
}
# Asks for a new package until the time is up (the network may still be coming up); true when one was saved.
function Update-Package {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $deadline = [DateTime]::UtcNow.AddSeconds($FetchSeconds)
  $problem = ''
  do {
    try {
      $left = [int][Math]::Max(1, ($deadline - [DateTime]::UtcNow).TotalSeconds)
      $answer = Invoke-WebRequest "$Url/mission" -Headers (Get-Headers) -TimeoutSec $left -UseBasicParsing
      [void](Read-Package $answer.Content)
      [IO.File]::WriteAllText("$PackageFile.new", $answer.Content, $Utf8)
      Move-Item "$PackageFile.new" $PackageFile -Force
      return $true
    } catch { $problem = "$_"; Start-Sleep -Seconds 2 }
  } while ([DateTime]::UtcNow -lt $deadline)
  Write-Log "no new package: $problem"
  $false
}

# ── what this machine remembers: the last request it used, and a report still owed ──

function Read-State {
  if (Test-Path $StateFile) { try { return Get-Content $StateFile -Raw | ConvertFrom-Json } catch { Write-Log "the state could not be read: $_" } }
  [pscustomobject]@{ used = $null; report = $null }
}
function Set-Prepared($state, $prepared) { $state | Add-Member -NotePropertyName prepared -NotePropertyValue $prepared -Force }
function Save-State($state) { [IO.File]::WriteAllText($StateFile, ($state | ConvertTo-Json -Depth 5), $Utf8) }
function Send-Report($state) {
  if (-not $state.report) { return }
  try {
    $body = $Utf8.GetBytes(($state.report | ConvertTo-Json))
    [void](Invoke-WebRequest "$Url/start" -Method Post -Headers (Get-Headers) -ContentType 'application/json' -Body $body -TimeoutSec 10 -UseBasicParsing)
    $state.report = $null
  } catch { Write-Log "the start could not be reported, it is sent later: $_" }
  Save-State $state
}

# ── which weather, and which time ──

function Get-DateS([string]$date) { [DateTimeOffset]::new([DateTime]::ParseExact($date, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture), [TimeSpan]::Zero).ToUnixTimeSeconds() }
function Get-Utc([long]$seconds) { [DateTimeOffset]::FromUnixTimeSeconds($seconds).UtcDateTime }
function Format-Date([long]$seconds) { (Get-Utc $seconds).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture) }

# The mission for now: its weather, the in-game Zulu it starts at, how far its fog moves, and the request it is, if any.
function Select-Mission($package, $used) {
  $dayMidnight = $NowS - $NowS % $DayS
  $sunset = [long]$package.sunset.((Get-Utc $NowS).ToString('MM-dd', [Globalization.CultureInfo]::InvariantCulture))
  $bySunset = $sunset + $NowS + $LoadSeconds - $DayS   # that hour is at the next 00:00Z
  $today = Format-Date ($NowS - 3600 * $package.restartHourZ)
  $move = { param($mission) (Get-DateS $today) - (Get-DateS $mission.date) }

  $request = $package.request
  if ($request) {
    $isNew = -not $used -or $used.id -ne $request.id
    # Used today already, and the package does not know it yet: the day keeps it.
    if ($isNew -or $used.date -eq $today) {
      $start = $bySunset
      if ($null -ne $request.startZuluS) { $start = if ($isNew) { [long]$request.startZuluS } else { [long]$used.zuluS + $NowS - [long]$used.atS } }
      $shift = if ($null -ne $request.startZuluS) { 0 } else { & $move $request }
      return @{ mission = $request; startZuluS = $start; fogShiftS = $shift; date = $today; newRequest = $isNew }
    }
  }
  $days = @($package.days)
  $day = $days | Where-Object { $_.date -le $today } | Select-Object -Last 1   # yyyy-MM-dd sorts as text
  if (-not $day) { $day = $days[0] }
  $anchored = $day.anchor -and $day.date -eq $today
  $start = if ($anchored) { [long]$day.anchor.zuluS + $NowS - [long]$day.anchor.realS } else { $bySunset }
  $shift = if ($anchored) { 0 } else { & $move $day }
  @{ mission = $day; startZuluS = $start; fogShiftS = $shift; date = $today; newRequest = $false }
}

# The editor's manual fog: keys in seconds after the start. The first is what the fog is at the start.
function Get-FogTable($keys, [long]$startZuluS, [long]$shiftS) {
  $all = @($keys | Where-Object { $_ } | ForEach-Object { @{ t = [long]$_.zuluS + $shiftS - $startZuluS; v = [long]$_.visibilityM; h = [long]$_.thicknessM } })
  if ($all.Count -eq 0) { return '{ ["mode"] = 1 }' }
  $later = @($all | Where-Object { $_.t -gt 0 })
  $before = @($all | Where-Object { $_.t -le 0 }) | Select-Object -Last 1
  $first = if (-not $before) { $later[0] } elseif ($later.Count -eq 0) { $before } else {
    $f = -$before.t / ($later[0].t - $before.t)
    @{ v = [long]($before.v + $f * ($later[0].v - $before.v)); h = [long]($before.h + $f * ($later[0].h - $before.h)) }
  }
  $lines = @(@{ t = 0; v = $first.v; h = $first.h }) + $later | ForEach-Object { "{ [`"time`"] = $($_.t), [`"visibility`"] = $($_.v), [`"thickness`"] = $($_.h) }" }
  "{ [`"mode`"] = 4, [`"manual`"] = { $($lines -join ', ') } }"
}

# ── the files ──

function Read-Mission([string]$path) {
  $zip = [IO.Compression.ZipFile]::OpenRead($path)
  try {
    $reader = New-Object IO.StreamReader ($zip.GetEntry('mission').Open()), $Utf8
    try { @{ text = $reader.ReadToEnd(); entries = $zip.Entries.Count } } finally { $reader.Dispose() }
  } finally { $zip.Dispose() }
}
function Write-Mission([string]$from, [string]$to, [string]$text) {
  Copy-Item $from $to -Force
  $zip = [IO.Compression.ZipFile]::Open($to, 'Update')
  try {
    $zip.GetEntry('mission').Delete()
    $stream = $zip.CreateEntry('mission').Open()
    try { $bytes = $Utf8.GetBytes($text); $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
  } finally { $zip.Dispose() }
}
# Puts the mission first in the server's list and makes it the one that starts; the others stay behind it.
function Set-FirstMission([string]$path) {
  $file = Join-Path $Saved 'Config\serverSettings.lua'
  $lua = [IO.File]::ReadAllText($file, $Utf8)
  $mine = $path.Replace('\', '\\')
  $others = [regex]::Matches((Get-Value $lua 'missionList'), '"((?:[^"\\]|\\.)*)"') | ForEach-Object { $_.Groups[1].Value } | Where-Object { $_ -ne $mine }
  $i = 0
  $list = @($mine) + @($others | Where-Object { $_ }) | ForEach-Object { $i++; "`t`t[$i] = `"$_`",`n" }
  $new = Set-Values $lua @{ missionList = "`n`t{`n$($list -join '')`t}"; listStartIndex = '1' }
  if ($new -eq $lua) { return }
  Copy-Item $file "$file.bak" -Force
  [IO.File]::WriteAllText($file, $new, $Utf8)
}

# ── the work ──

$state = Read-State
try {
  if ($Started -ge 0) {
    $prepared = $state.prepared
    if (-not $prepared) { exit 0 }
    Set-Prepared $state $null
    if ([long]$prepared.startTimeS -eq $Started) {
      $state.used = $prepared.used
      $state.report = $prepared.report
      Write-Log 'DCS runs the reloaded mission'
    } else { Write-Log 'DCS loaded before the reloaded mission was written, it runs the one before' }
    Save-State $state
    Send-Report $state
    exit 0
  }

  $fresh = Update-Package
  if ($RenewOnly) { Send-Report $state; Write-Log $(if ($fresh) { 'package renewed' } else { 'package not renewed' }); exit 0 }

  $used = $state.used
  $prepared = $null
  $report = [ordered]@{ at = $NowS * 1000; date = $null; requestId = $null; requestAt = $null; mode = 'FALLBACK'; detail = '' }
  try {
    $template = Get-ChildItem (Join-Path $Saved 'Missions\Template') -Filter *.miz -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc | Select-Object -Last 1
    if (-not $template) { throw 'there is no mission in Missions\Template' }
    if (-not (Test-Path $PackageFile)) { throw 'there is no package yet' }
    $package = Read-Package ([IO.File]::ReadAllText($PackageFile, $Utf8))
    $original = Read-Mission $template.FullName
    $folder = Join-Path $Saved 'Missions\Today'
    New-Item -ItemType Directory -Force $folder | Out-Null
    $today = Join-Path $folder 'SOURCE_today.miz'

    $theater = (Get-Value $original.text 'theatre').Trim('"')
    $planned = $theater -eq $package.theater
    if ($planned) {
      $chosen = Select-Mission $package $used
      $local = $chosen.startZuluS + 3600 * $package.utcOffsetHours
      $date = Get-Utc $local
      $text = Set-Values $original.text @{
        weather    = "`n`t{`n$($chosen.mission.table)`t`t[`"fog2`"] = $(Get-FogTable $chosen.mission.fog $chosen.startZuluS $chosen.fogShiftS),`n`t}"
        start_time = "$($local % $DayS)"
        date       = "`n`t{`n`t`t[`"Day`"] = $($date.Day),`n`t`t[`"Year`"] = $($date.Year),`n`t`t[`"Month`"] = $($date.Month),`n`t}"
      }
      Write-Mission $template.FullName "$today.new" $text
    } else { $text = $original.text; Copy-Item $template.FullName "$today.new" -Force }

    $back = Read-Mission "$today.new"
    if ($back.text -cne $text -or $back.entries -ne $original.entries) { throw 'the new mission did not read back as written' }
    $until = [DateTime]::UtcNow.AddSeconds($(if ($Reload) { $ReplaceSeconds } else { 0 }))
    while ($true) {
      try { Move-Item "$today.new" $today -Force; break } catch { if ([DateTime]::UtcNow -ge $until) { throw }; Start-Sleep -Milliseconds 250 }
    }
    if (-not $Reload) { Set-FirstMission $today }   # a running DCS holds its own list

    if ($planned) {
      if ($chosen.newRequest) { $used = [pscustomobject]@{ id = $chosen.mission.id; atS = $NowS; zuluS = $chosen.startZuluS; date = $chosen.date } }
      $report.date = $chosen.date
      $report.mode = if ($fresh) { 'PACKAGE' } else { 'SAVED' }
      $prepared = [pscustomobject]@{ startTimeS = $local % $DayS; used = $used; report = $report }
      Write-Log "$(if ($Reload) { 'reload, ' })$($template.Name): weather of $($chosen.mission.date), starts $($date.ToString('yyyy-MM-dd HH:mm')) local$(if ($chosen.newRequest) { ', an admin''s request' })"
    } else {
      $report.detail = "theater $theater is not planned"
      Write-Log "$($template.Name): $($report.detail), it keeps its own weather"
    }
  } catch {
    $report.detail = "$_"
    Write-Log "today's mission was not written, DCS starts with the last one: $_"
  }
  if ($report.detail.Length -gt 400) { $report.detail = $report.detail.Substring(0, 400) }
  if ($used) { $report.requestId = $used.id; $report.requestAt = [long]$used.atS * 1000 }
  if ($Reload) { Set-Prepared $state $prepared; Save-State $state; exit 0 }
  Set-Prepared $state $null
  $state.used = $used
  $state.report = $report
  Save-State $state
  Send-Report $state
} catch { Write-Log "failed: $_" }
exit 0
