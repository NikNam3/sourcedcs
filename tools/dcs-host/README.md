# tools/dcs-host

Scripts for the Windows machine the DCS server runs on. A DCS update resets `Scripts\MissionScripting.lua`, which takes
the DCS-gRPC line with it; these put it back before DCS reads the file.

| File | What it does |
| --- | --- |
| `repair-mission-scripting.ps1` | Puts the DCS-gRPC line back, removes LotAtc Link's block, keeps the rest as DCS ships it. Leaves a file it does not recognise alone. Runs elevated, as a scheduled task. |
| `start-dcs.ps1` | Runs the repair, then starts DCS. Runs at logon, from the Startup folder. |
| `update-dcs.ps1` | The desktop icon "Update DCS": stops DCS, runs its updater, starts it through `start-dcs.ps1`. |
| `install.ps1` | Installs the three, their two scheduled tasks and the shortcuts. Safe to run again. |

Install or update: copy the folder to the machine and, in an administrator PowerShell, run
`powershell -ExecutionPolicy Bypass -File install.ps1`.

- **Update DCS with the icon**, not from inside DCS: DCS's own updater may start the server before the repair.
- LotAtc's `lotatc_link_install` must be `false` in its `config.custom.lua`, or LotAtc writes its block again.
- Logs: `%ProgramData%\SOURCE DCS\dcs-host.log` (repair) and `%LOCALAPPDATA%\SOURCE DCS\start-dcs.log`. Backups of every
  changed file: `%ProgramData%\SOURCE DCS\backup`.
