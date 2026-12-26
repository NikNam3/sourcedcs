# tools/dcs-host

Scripts for the Windows machine the DCS server runs on. A DCS update resets `Scripts\MissionScripting.lua`, which takes
the DCS-gRPC line with it; these put it back before DCS reads the file. They also write each day's mission, with the
weather, time and date the website hands out.

| File | What it does |
| --- | --- |
| `repair-mission-scripting.ps1` | Puts the DCS-gRPC line back, removes LotAtc Link's block, keeps the rest as DCS ships it. Leaves a file it does not recognise alone. Runs elevated, as a scheduled task. |
| `prepare-mission.ps1` | Writes `Missions\Today\SOURCE_today.miz`: the newest mission in `Missions\Template` with today's weather, start time and date. |
| `SourceMissionReload.lua` | A DCS hook: when a mission is reloaded inside the running server, `prepare-mission.ps1` writes it new first, so it gets the right start time and an admin's request. |
| `start-dcs.ps1` | Runs the repair, writes the mission, then starts DCS. Runs at logon, from the Startup folder. |
| `update-dcs.ps1` | The desktop icon "Update DCS": stops DCS, runs its updater, starts it through `start-dcs.ps1`. |
| `install.ps1` | Installs the five, their three scheduled tasks and the shortcuts. Safe to run again. |

The hook is read when DCS starts, so a new one works after the next DCS start.

Install or update: copy the folder to the machine and, in an administrator PowerShell, run
`powershell -ExecutionPolicy Bypass -File install.ps1`.

- **To fly a new mission version**, copy it into `Saved Games\DCS.dcs_serverrelease\Missions\Template`. The newest file there
  is the original, which is never changed. A mission started from the server's own list runs until the next restart.
- **The website's token**: one line in `%LOCALAPPDATA%\SOURCE DCS\dcs-host-token.txt`, the same as `DCS_HOST_TOKEN` in the
  website's `infra/.env`.
- **Reload a mission by stopping and starting the server.** DCS locks the mission file while it is loaded, and only then is it
  free for some seconds. After an instant reload (DCS-gRPC's `ReloadCurrentMission`) DCS flies the mission of the start
  before, an admin's request stays open, and `start-dcs.log` says so.
- **Without the website** the saved package (`weather-package.json`, same folder) goes on for ever; after the last planned day
  that day's weather repeats. If the mission cannot be written, DCS starts with the last one.
- **Update DCS with the icon**, not from inside DCS: DCS's own updater may start the server before the repair.
- LotAtc's `lotatc_link_install` must be `false` in its `config.custom.lua`, or LotAtc writes its block again.
- Logs: `%ProgramData%\SOURCE DCS\dcs-host.log` (repair) and `%LOCALAPPDATA%\SOURCE DCS\start-dcs.log`. Backups of every
  changed file: `%ProgramData%\SOURCE DCS\backup`.
