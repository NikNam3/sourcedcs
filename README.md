# SOURCE DCS

Open-source tooling and infrastructure for the SOURCE virtual aviation squadron. This monorepo contains the squadron website, a tactical briefing application, a DCS multiplayer GCI/datalink client + its sync backend, and a Python converter that turns raw DCS mission files into brief packages.

---

## Repository Layout

```
sourcedcs-web/    Squadron website — Node.js / Express (also hosts crc-desktop downloads)
atobrief/         Tactical briefing app — Node.js / Express + Socket.IO
crc-sync/         crc-desktop's multiplayer sync backend — Node.js / Express + WebSocket
crc-desktop/      DCS GCI/datalink desktop client — Electron
tools/miztoyaml/  .miz → YAML converter — Python 3
tools/missile_simulation/  Browser-based air-to-air missile flyout simulator
sot/              Single source of truth for shared run-time data — TypeScript / Express + Postgres
piper/            The simulated pilots' text to speech — Python / Piper, its own container
sot-client/       The package the apps talk to the SOT with
perf/             F-16 performance calculator (TOLD) — TypeScript, static
infra/            Docker Compose production stack (Nginx, MariaDB, Casdoor, MediaWiki) and the NixOS host (infra/nixos/)
docs/             Reference documentation
```

> `asacs_link` no longer exists in this repo — it was retired and replaced by `crc-sync` (backend) + `crc-desktop` (client). If you find references to it elsewhere, they're stale.

---

## Components

### sourcedcs-web — Squadron Website

Public-facing squadron website. Handles roster display, event scheduling, gallery, squadron/wing pages, join applications, and Casdoor SSO login.

**Quick start**

```bash
cd sourcedcs-web
npm install
npm start          # → http://localhost:3000 (the Docker stack sets PORT=7000)
```

See [`sourcedcs-web/CASDOOR_SETUP.md`](sourcedcs-web/CASDOOR_SETUP.md) for authentication configuration.

---

### atobrief — Tactical Briefing Application

Browser-based briefing tool for presenting Air Tasking Orders (ATOs), Airspace Control Orders (ACOs), SPINS, COMMS, and Weather data. Features live editing, YAML import/export, an interactive SVG map, and real-time presenter/presentee synchronisation over Socket.IO.

**Quick start**

```bash
cd atobrief
npm install
npm start          # → http://localhost:4000
```

Load a YAML package via the upload screen (drag-drop or file picker) or join an active presenter's session with a session ID and password.

**Tabs**

| Tab | Content |
|-----|---------|
| ATO | Mission cards, intel strip, Gantt timeline |
| ACO | Airspace control measure table |
| SPINS | Flexible section-based operational procedures |
| COMMS | UHF / VHF preset frequency grids |
| WX | Decoded METAR / TAF + mission weather notes |
| MAP | Interactive SVG map — routes, airspace, targets, marshal points |

**Themes** — toggle between **Pro** (light, professional) and **Movie** (dark CRT green).

**YAML format** — see [`docs/atobrief/yaml-format.md`](docs/atobrief/yaml-format.md).

---

### crc-sync — crc-desktop Multiplayer Sync Backend

Central sync backend for `crc-desktop`: the sole gRPC (DCS telemetry) and SRS-transponder client on behalf of every connected desktop client, broadcasting merged track state + a collaborative overlay (manual IFF declarations, renames, track numbers) over a Casdoor-authed WebSocket. Replaces the retired `asacs_link`.

**Quick start**

```bash
cd crc-sync
npm install
npm start          # → http://localhost:3000
npm test
```

See [`crc-sync/README.md`](crc-sync/README.md) for architecture details.

---

### crc-desktop — DCS GCI/Datalink Desktop Client ("CRC")

Electron desktop client that connects to `crc-sync` for the live tactical picture. Bundles a local Node server (plain `http`/`https`) that is also its own SRS client (the RADIO panel, ADRs 0158-0161); the old Python bridge was removed (ADR 0173).

**Quick start**

```bash
cd crc-desktop
npm install
npm install --prefix app   # app/ is its own package -- see crc-desktop/README.md
npm start
npm test
```

**Building an installer**

```bash
npm run pack:linux   # AppImage
npm run pack:win     # NSIS installer
```

Production installers are built and published by CI on a `crc-desktop-vX.Y.Z` tag push, hosted at [sourcedcs.page/download.html](https://sourcedcs.page/download.html), and autoupdate via `electron-updater`. See [`crc-desktop/README.md`](crc-desktop/README.md) for the packaging gotchas (there are a couple of sharp edges — read it before touching `package.json`'s `build` config) and the root [`CLAUDE.md`](CLAUDE.md) for the full CI/deploy pipeline.

---

### tools/miztoyaml — DCS .miz to YAML Converter

Python 3 command-line tool that extracts flights, waypoints, airspace drawings, SAM sites, weather, and loadout data from a DCS `.miz` file and outputs a ready-to-load ATO brief YAML package.

**Requirements**

```bash
pip install pyyaml
```

**Usage**

```bash
# Basic — outputs mission.yaml in the current directory
python3 -m tools.miztoyaml mission.miz

# Choose coalition and output file
python3 -m tools.miztoyaml mission.miz --coalition red --output brief.yaml

# Verbose logging
python3 -m tools.miztoyaml mission.miz --verbose
```

**Tests**

```bash
python3 -m pytest tools/tests/ -v
```

---

## Infrastructure

The production stack is in `infra/` and runs with Docker Compose, on a server whose operating system is declared
with NixOS in `infra/nixos/`. Two layers, each with one job:

- **NixOS owns the host**: users and SSH, the firewall, Docker, swap, the nightly backup, the health checks and the
  Discord alerts. It is rebuilt from the repo, never edited by hand on the server.
- **Docker Compose owns the site**: `infra/docker-compose.yml`, the secrets in `infra/.env`, run from a git checkout
  in `/opt/sourcedcs`. A deploy is `git pull`, `docker compose pull`, `docker compose up -d`.

**Services**

| Service | Description |
|---------|-------------|
| nginx | Reverse proxy and TLS (Let's Encrypt certificates from `certbot`) |
| certbot | Renews the certificates every 12 h |
| main-website | `sourcedcs-web` |
| atobrief | `atobrief` |
| perf | `perf`, the F-16 performance calculator (static) |
| crc-sync | `crc-sync`, the backend crc-desktop connects to |
| piper | The simulated pilots' text to speech, for crc-sync alone |
| sot, sot-postgres, sot-backup | The single source of truth, its database and its nightly dump |
| casdoor | SSO identity provider (OAuth 2.0 / JWT) |
| mediawiki, mediawiki-jobs | Squadron wiki and its job runner (the one locally built image) |
| mariadb | Database for MediaWiki and Casdoor |

`main-website`, `atobrief`, `perf`, `crc-sync`, `sot` and `piper` are built and pushed to `ghcr.io` by their own GitHub
Actions workflows on push to `main`/`dev`; `deploy.yml` then SSHes in as `deploy` and redeploys. A change under
`infra/nixos/` is applied by `infra-nixos.yml` (`nixos-rebuild switch`, built on GitHub's runner, never on the
server). Read `CLAUDE.md`'s "How the docker-image services deploy" before changing either pipeline: there are
non-obvious gotchas in it that have caused real outages. Day-to-day operation is in [`infra/RUNBOOK.md`](infra/RUNBOOK.md).

### Running your own copy on NixOS

This is how production was built (December 2026, a netcup VPS), so it is the tested way to stand the stack up.
You need:

- **A server**: an x86_64 KVM VPS with 2 vCPU, 4 GB RAM and 40 GB of disk or more (the full stack uses about 1 GB
  of RAM and 11 GB of disk). Install any Linux on it you can reach as `root` with an SSH key: it is replaced.
- **Nix with flakes** on your own x86_64 Linux machine (the system is built there and copied over).
- **Six DNS names** pointing at the server: the site, wiki, auth (Casdoor), atobrief, crc-sync and perf
  (`DOMAIN`, `WIKI_DOMAIN`, `AUTH_DOMAIN`, `ATOBRIEF_DOMAIN`, `CRCSYNC_DOMAIN`, `PERF_DOMAIN` in `.env`).
- **The application secrets** listed in [`.env.example`](.env.example): a Discord bot, Casdoor
  ([`sourcedcs-web/CASDOOR_SETUP.md`](sourcedcs-web/CASDOOR_SETUP.md)), database passwords, the SOT keys.

**1. Make the host yours** (in a fork; everything is under `infra/nixos/`):

| File | What to change |
|------|----------------|
| `keys/*.pub` | Delete ours, add yours. Every key here may log in as `deploy` with sudo; nobody logs in as root. Keep a separate key for CI if GitHub should deploy. |
| `hosts/sdcs-prod/network.nix` | IPv4 comes by DHCP. The static IPv6 address is netcup's way; put in yours, or, if your provider announces IPv6 by router advertisements, set `IPv6AcceptRA = true` and drop `address` and `routes`. |
| `hosts/sdcs-prod/disk.nix` | The disk device (`/dev/vda` on virtio; check with `lsblk` on the server). It is wiped. |
| `hosts/sdcs-prod/ssh_host_ed25519_key.pub` | Delete it: it is our server's. You add your own after the install (step 4). |

Leave the name `sdcs-prod`: it is the flake output the commands and workflows use. The nightly backup
(`modules/backups.nix`) goes over WireGuard to a restic server of your own; until you write its two files (step 4)
it fails every night at 04:00 UTC and says so.

**2. Build it** on your machine:

```bash
nix build .#nixosConfigurations.sdcs-prod.config.system.build.toplevel
nix flake check        # optional: the VM tests in infra/nixos/tests (needs KVM)
```

**3. Install** with [nixos-anywhere](https://github.com/nix-community/nixos-anywhere). It boots a NixOS installer
in the server's memory, **wipes the disk**, installs and reboots. Keep it on one line:

```bash
SSH_ASKPASS= DISPLAY= nix run github:nix-community/nixos-anywhere -- --flake .#sdcs-prod --target-host root@<server-ip> -i <your-key> --ssh-option BatchMode=yes
```

**4. Check it and finish the host:**

```bash
ssh-keygen -R <server-ip>                      # the installer's host key is gone
ssh deploy@<server-ip> 'sudo -n true && echo SUDO-OK; systemctl --failed; swapon --show; systemctl list-timers "sourcedcs-*"'
ssh -o BatchMode=yes root@<server-ip> true     # must say: Permission denied
```

- A root password for the provider's web console (the way in if SSH breaks): `ssh -t deploy@<server-ip> sudo passwd root`.
- The host key: compare `ssh-keygen -lF <server-ip>` with `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` in
  that console, then save it as `infra/nixos/hosts/sdcs-prod/ssh_host_ed25519_key.pub` (`ssh-keygen -F` gives the line).
- Discord alerts (optional): `ssh -t deploy@<server-ip> 'sudo install -m 600 /dev/stdin /var/lib/sourcedcs-notify/webhook'`,
  paste the webhook URL, Enter, Ctrl-D; `sudo sourcedcs-notify "test"` posts one message.
- The backup (optional): `/var/lib/sourcedcs-backup/wg-backup.conf` (a wg-quick file) and
  `/var/lib/sourcedcs-backup/env` (`RESTIC_REPOSITORY`, `RESTIC_PASSWORD`, `BACKUP_DB_PASSWORD`, optional
  `HEALTHCHECK_URL`), both root-only. See `modules/backups.nix` and RUNBOOK "The MariaDB backup user".

**5. Start the stack** (as `deploy` on the server):

```bash
cd /opt/sourcedcs                              # NixOS made it; git clone refuses a non-empty folder
git init -q && git remote add origin <your-fork-url> && git fetch -q origin main && git checkout -q -B main --track origin/main
cp .env.example infra/.env && chmod 600 infra/.env && vim infra/.env
cd infra && docker compose pull && docker compose build mediawiki mediawiki-jobs
```

nginx refuses to start while a certificate it names is missing, so the first certificates come from certbot on
its own, one per domain, before the first `up`. Then renewals are moved to nginx's webroot:

```bash
for d in <your six domains>; do docker compose run --rm -p 80:80 --entrypoint certbot certbot certonly --standalone -d "$d" -m <your-email> --agree-tos -n; done
docker compose up -d
for d in <your six domains>; do docker compose exec certbot certbot reconfigure --cert-name "$d" --webroot -w /var/www/certbot -n; done
```

(Production moved its existing certificates across, so this bootstrap is the one step above not yet run end to end
here.) An empty stack then needs its first-run setup: Casdoor's applications, the SOT's reference data (RUNBOOK
"sot: first deploy" and "Shared data in the SOT"), MediaWiki's database (production's came from the old server).
To move an existing installation instead, copy the Docker volumes across with the old stack stopped; RUNBOOK and
[`docs/wip/DES-NIXOS.md`](docs/wip/DES-NIXOS.md) §9 describe how production did it.

**6. Deploy from GitHub** (optional): in the repository's `production` environment set `HOST` (the server),
`USERNAME=deploy`, `PATH=/opt/sourcedcs` and `SSH_KEY` (the private half of a key in `infra/nixos/keys/`). With the
host key file committed, `infra-nixos.yml` applies every change under `infra/nixos/` by itself.

---

## Documentation

| Document | Description |
|----------|-------------|
| [`docs/atobrief/yaml-format.md`](docs/atobrief/yaml-format.md) | ATO brief YAML package schema reference |
| [`docs/atobrief/weather-txt.md`](docs/atobrief/weather-txt.md) | `weather.txt` supplemental METAR/TAF format |
| [`crc-desktop/README.md`](crc-desktop/README.md) | crc-desktop dev setup, packaging gotchas, the radio, autoupdate |
| [`infra/RUNBOOK.md`](infra/RUNBOOK.md) | Operating the production stack: deploys, the SOT, alerts, backups, incidents |
| [`docs/wip/DES-NIXOS.md`](docs/wip/DES-NIXOS.md) | Why and how the server is NixOS (the design behind `infra/nixos/`) |
| [`crc-sync/README.md`](crc-sync/README.md) | crc-sync architecture and deploy |
| [`sourcedcs-web/CASDOOR_SETUP.md`](sourcedcs-web/CASDOOR_SETUP.md) | Casdoor SSO configuration guide |
| [`CLAUDE.md`](CLAUDE.md) | Full commands/architecture reference, including the crc-desktop release pipeline and docker-image deploy chain |

---

## License

MIT
