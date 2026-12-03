# DES-NIXOS: the production server as a NixOS configuration

Status: design, 2026-12-03. Decisions marked **(human)** were made by the maintainer in conversation. Everything
else is the designer's call and can be overruled. The decisions are in section 10.

## 1. Intent

The production server moves from a DigitalOcean droplet (Frankfurt, 1 vCPU, 2 GB, about $15 a month) to a netcup
VPS **(human)**, and the new server is a NixOS machine whose whole configuration lives in this repo's flake
**(human, option A)**. Rebuilding the server is one command, and a change to its configuration is a commit.

Option A means **NixOS owns the host and the Docker Compose stack stays as it is** **(human)**. The apps keep
deploying the way they do today: image build, `deploy.yml`, wire protocol gate, `git pull`, `docker compose pull`,
`docker compose up -d`. Nix does not package any app.

## 2. Goals, non-goals

**Goals**
1. The host (users, SSH, firewall, Docker, swap, log limits, image clean-up, backups) is declared in
   `infra/nixos/` and nowhere else. `infra/setup.sh` (the Fedora bootstrap) is retired.
2. A fresh server is installed from the flake over SSH with one command (`nixos-anywhere`).
3. A host change reaches the server from `main` without anyone logging in (section 6).
4. Nothing secret enters the Nix store or the repo. `infra/.env` stays a file on the server that the human edits.
5. The app deploy path is unchanged: `deploy.yml` and `infra/RUNBOOK.md` keep working with only the server's
   address, user and key changed.
6. The data comes over intact, with one short announced downtime.

**Non-goals**
- Packaging the apps, MariaDB, Postgres, nginx or MediaWiki as NixOS services (option B). They stay containers.
- Replacing certbot with NixOS's ACME module. The certificates stay in the `certbot-certs` volume, renewed by the
  certbot container as today.
- Monitoring. DigitalOcean's graphs go away; crc-sync's METRICS panel (`docs/adr/0141`) stays. A follow-up can add
  something, not this work.
- Secrets management with sops-nix or agenix. A possible later step; `.env` as a plain file is enough now.

## 3. What the current server is (measured 2026-12-03)

- Fedora 43, root login with a key, `PasswordAuthentication no`, firewalld with ssh, http, https open.
- Docker CE with the compose plugin; zram swap of 1.9 GB (about 290 MB used). No cron jobs or timers of our own.
- The repo checkout is `/opt/sourcedcs`; compose runs from `/opt/sourcedcs/infra`, so the project name is
  `infra` and every volume is named `infra_<name>`.
- Volumes in use: `infra_mariadb-data` (255 MB), `infra_mediawiki-images` (342 MB), `infra_sourcedcs-web-data`
  (1.1 GB), `infra_sot-pgdata` (65 MB), `infra_crc-sync-state` (13 MB), `infra_certbot-certs`, `infra_casdoor-conf`,
  `infra_certbot-webroot`. About 1.8 GB in all. The other volumes on the droplet (`crc-sync-state`,
  `sourcedcs_crc-sync-state`, `mediawiki-images`, the anonymous ones) are empty or leftovers and do not move.
- Bind mounts are all from the checkout (`infra/nginx/**`, `infra/mediawiki/**`, `infra/init.sh`,
  `infra/casdoor_entrypoint.sh`, `infra/sot-backup`), plus `/opt/sourcedcs/backups/sot` for the nightly SOT dumps.
  No compose file uses SELinux `:z` labels, so nothing depends on Fedora.
- Only three things on the server are not in git: `infra/.env`, `infra/mediawiki/LocalSettings.php` (gitignored,
  it holds the wiki's database and OAuth secrets) and `backups/`. Everything else is the checkout.
- crc-sync reaches the DCS server (`195.201.80.178`, Hetzner Falkenstein) for DCS-gRPC (50051) and SRS (5002),
  6 ms away. Any netcup location in Europe keeps this within about 15 ms.
- Discord is only inside sourcedcs-web (`discord-client.js` over REST, `discord-gateway.js` over the Gateway
  websocket for voice activity), with `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` and the channel ids from `.env`; the
  booking channel id is in the data volume (`booking-resources.json`). Every connection is outbound and Discord
  does not care about the address, so the move needs nothing on Discord's side. Only one stack may run with the
  bot token at a time (two Gateway connections would both count voice time), which step 3 of section 9 ensures.
  If Casdoor offers "Log in with Discord", that provider lives in the casdoor database and its callback is on the
  `auth.` domain, so it moves with `infra_mariadb-data` unchanged.
- GitHub environments `production` and `development` each have `HOST`, `PATH`, `SSH_KEY`, `USERNAME`. The last
  `dev` deploy ran in April 2026.

## 4. Module layout

```
flake.nix                                   + input nixpkgs-server (the stable NixOS branch), disko
                                            + nixosConfigurations.sdcs-prod
infra/nixos/
  hosts/sdcs-prod/
    default.nix        imports the modules below; hostname, time zone, stateVersion, the server's IPv6 address
    disk.nix           disko layout for /dev/vda (section 5)
    hardware.nix       qemu-guest profile, virtio modules, boot loader
  modules/
    base.nix           users and SSH keys, sshd (keys only, no root password), nix settings and GC, journald size
    network.nix        systemd-networkd: IPv4 by DHCP, the static IPv6 netcup assigns; firewall 22, 80, 443
    docker.nix         Docker with the compose plugin, json-file log limits, weekly image and build-cache prune
    swap.nix           zram swap (same as today) plus a 2 GB swap file
    checkout.nix       /opt/sourcedcs and /opt/sourcedcs/backups exist, owned by the deploy user; git installed
    backups.nix        nightly off-server copy (section 7)
.github/workflows/
  infra-nixos.yml      builds the system on every change; on main, switches the server to it (section 6)
```

One job per file, none near 300 lines. The `stateVersion` is set once at install and never changed.

**No systemd unit for the stack.** Every service has `restart: unless-stopped`, so Docker brings the stack back
after a reboot, as it does today. A unit that runs `docker compose up` would be a second deploy path beside
`deploy.yml`, and the two would race.

**The deploy user.** Today `deploy.yml` logs in as root. The new server has a user `deploy` in the `docker` group,
owning `/opt/sourcedcs`, with the CI key and the human's key; root login over SSH is off. Membership of `docker` is
as powerful as root, so this is about not logging in as root by habit, not about security. Open question Q2.

## 5. Install

1. Order the netcup VPS with any Linux image (Debian), with IPv4 **(human: IPv4 is needed, github.com, ghcr.io and
   discord.com have no IPv6)**. Note the IPv4 address, the IPv6 /64 and the gateway from the netcup panel.
2. Put the IPv6 address into `hosts/sdcs-prod/default.nix`.
3. From the human's machine: `nix run github:nix-community/nixos-anywhere -- --flake .#sdcs-prod root@<ip>`. It
   boots the NixOS installer by kexec, partitions with `disk.nix`, installs and reboots. The kexec image needs
   about 1 GB of RAM, so either netcup plan is fine.
4. Disk: GPT with a 1 MB BIOS boot partition, a 512 MB ESP and one ext4 root. Grub is installed for both BIOS and
   EFI, because netcup's KVM boots BIOS on some plans and EFI on others.
5. If anything goes wrong, the netcup remote console reaches the machine, and grub offers the previous generations.

Before the real install, `nixos-rebuild build-vm --flake .#sdcs-prod` boots the configuration in a local VM, to
check SSH, the firewall and that `docker compose up` starts against a dummy `.env`.

## 6. How a host change deploys

**Push from CI, built on the runner** (recommended; open question Q3 for the alternative).

`infra-nixos.yml` runs on pull requests and pushes that touch `infra/nixos/**`, `flake.nix` or `flake.lock`:
1. Every run builds `nixosConfigurations.sdcs-prod.config.system.build.toplevel` (Nix installed by an action, the
   public binary cache). A configuration that does not build fails here, not on the server.
2. On `main` only, in the `production` environment: `nixos-rebuild switch --flake .#sdcs-prod --target-host
   deploy@$HOST --use-remote-sudo`. The runner builds; only the finished system is copied to the server, so the
   server's RAM never has to hold a Nix evaluation. It reuses the `HOST` and `SSH_KEY` secrets.
3. `concurrency` shares the group of `deploy.yml`, so a host switch never runs at the same time as an app deploy.

A switch restarts Docker only when Docker's own configuration changed. That restarts every container (a short
outage), so a change to `docker.nix` says so in its commit and is merged when nobody is flying.

**Updating NixOS.** `flake.lock` pins nixpkgs. Updating is a human-run `nix flake update nixpkgs-server`, committed
on its own; the workflow then deploys it. No unattended upgrades: an update lands only when someone merged it.
Moving to the next NixOS release (every May and November) is the same with the input's branch changed.

The existing dev shells stay on their own `nixpkgs` (unstable). The server uses `nixpkgs-server` (stable).

## 7. Backups off the server

Today the only backups are the SOT dumps in `/opt/sourcedcs/backups/sot`, on the same disk as the data, and
DigitalOcean's weekly droplet snapshots. netcup's plans include snapshots but no scheduled backup, so the new
server needs its own.

`backups.nix` runs a nightly systemd timer:
1. `mariadb-dump` of the wiki and casdoor databases, through `docker exec` (credentials read from `.env` at run
   time, never in the store).
2. The newest SOT dump (already written by `sot-backup`).
3. A tar of `infra_sourcedcs-web-data`, `infra_crc-sync-state`, `infra_mediawiki-images`, `infra_casdoor-conf` and
   `infra_certbot-certs`.
4. `restic` sends the lot to the human's own backup server **(human)**: the restic REST server that the
   human's machine already backs up to (through backrest), in a repository of its own (`sdcs-prod`) and as a
   user of its own that the REST server runs **append-only**. A broken or taken-over VPS can add snapshots but
   cannot delete or rewrite old ones. Pruning (14 daily, 8 weekly) runs from the human's side, for example as a
   backrest plan on that repository, which also shows the server's backups in the same UI as the machine's.
5. The restic password and the REST credentials are a root-only file (`/var/lib/sourcedcs-backup/env`) that the
   human writes, like `.env`.

**Reaching the backup server.** It sits at a private address (`10.68.60.100`, port 8000) on the human's network,
which the human's machines reach through the human's own WireGuard VPN **(human)**. The VPS becomes one more peer
of that VPN (`networking.wireguard.interfaces.wg-backup` in `backups.nix`):
- The VPS's private key is generated on the VPS at first boot (`generatePrivateKeyFile`) and never leaves it. Only
  its public key goes to the WireGuard server, which the human adds as a peer with one tunnel address.
- The VPS routes only `10.68.60.100/32` into the tunnel (its `allowedIPs`), so none of its other traffic goes there.
- The WireGuard server's firewall lets the VPS peer reach `10.68.60.100:8000` and nothing else. WireGuard itself
  only limits which source address a peer may use, so this rule is what keeps a taken-over VPS off the rest of
  the human's network. It is set by the human on the WireGuard server, outside this repo.
- The non-secret values (the server's endpoint and public key, the VPS's tunnel address) are in `backups.nix`.
- The tunnel is up only while a backup runs (the timer starts it and stops it), so the VPS is not a permanent
  member of the human's network.

The restore steps go into `infra/RUNBOOK.md` with the rest of section 9, and are tried once on the new server
before the old one is deleted.

## 8. What changes elsewhere

- `deploy.yml`: no change to the script. The `production` secrets get the new `HOST`, `USERNAME=deploy`, `SSH_KEY`
  and `PATH=/opt/sourcedcs`.
- `infra/setup.sh`: removed; its jobs are `infra/nixos/`.
- `infra/RUNBOOK.md`: a new section "The server (NixOS)": install, how host changes deploy, updating NixOS, rolling
  back a generation, backups and restore. The old droplet sections stay as history.
- `CLAUDE.md`: the deploy section names the NixOS host and `infra-nixos.yml`; the Nix line ("dev shells only")
  says the flake also holds the server.
- `.github/workflows/infra-nixos.yml`: new.

## 9. Moving the data

Lower the DNS TTL of every record (main domain, `wiki.`, `auth.`, `ato.`, `asacs.`, `perf.`) to 300 s a day
before.

1. **Prepare the new server.** Install (section 5). Clone the repo to `/opt/sourcedcs` as `deploy`. The human
   copies `infra/.env` and `infra/mediawiki/LocalSettings.php` across by hand (unless R2 in section 11 has made
   the second one a tracked file). `docker compose pull` every image, so the switch is not waiting on downloads.
2. **Announce a 30-minute window** with nobody controlling or flying.
3. **Stop the old stack**: `docker compose stop` on the droplet, so the databases are consistent on disk.
4. **Copy the volumes.** For each volume in section 3: `docker run --rm -v infra_<name>:/v alpine tar -C /v -c .`
   piped over SSH into the same command with `tar -x` on the new server, which creates the volume with the same
   name. Copy `/opt/sourcedcs/backups/sot` too. About 1.8 GB.
5. **Start the new stack**: `docker compose up -d` in `/opt/sourcedcs/infra`. The certificates come with
   `infra_certbot-certs`, so nginx starts with valid certificates before DNS points at it.
6. **Check it** with the hostnames pointed at the new address in the human's `/etc/hosts`: the site and sign-in,
   the wiki, atobrief, perf, crc-sync with a crc-desktop (DCS feed and the radio relay), `sot` healthy.
7. **Switch DNS**, then update the GitHub `production` secrets and run the Deploy workflow by hand, to prove the
   app path, and the `infra-nixos.yml` workflow by hand, to prove the host path.
8. **Keep the droplet** powered off for a week, then delete it. Going back inside that week means pointing DNS
   back at it, and anything written on the new server since the switch is lost.

## 10. Decisions

Answered **(human)**, 2026-12-03:
- **Q1. Backups:** to the human's own backup server (section 7).
- **Q2. Deploy user:** `deploy`, as section 4.
- **Q3. Host changes:** pushed from CI, as section 6.
- **Q4. DCS server access:** not restricted by address. DCS-gRPC and SRS on `195.201.80.178` are open to anyone
  and carry nothing confidential; DCS-gRPC supports access control but it is not set up. The new address needs no
  change there.
- **Q5. `development` environment:** not used; ignored by this work. It may come back on its own NixOS host later,
  which `infra/nixos/hosts/` leaves room for.
- **Q6. Plan:** netcup VPS Lite 1 G12.5s (2 vCore, 4 GB, 80 GB, €5.86 a month, 6-month term, location in Europe
  chosen by netcup).
- **Q7. Rethinks:** R1 and R2 come along (section 11).
- **Q8. Reaching the backup server:** through the human's existing WireGuard VPN, the VPS as a new peer (section 7)
  **(human)**. Not Tailscale.

Open: none. Needed from the human at install time: the WireGuard server's endpoint and public key, a free tunnel
address for the VPS, the firewall rule of section 7 on the WireGuard server, and a REST server user for
`sdcs-prod` in append-only mode.

## 11. Rethinks to take with the migration

The human asked for parts of the stack that are objectively bad to be redone with the move **(human)**. Each is
proposed, not decided, and each is small enough to land before the data moves, so the new server starts with it.

- **R1. Pin every third-party image.** `casbin/casdoor:latest`, `nginx:alpine` and `certbot/certbot` are moving
  tags (`mariadb:11`, `postgres:17-alpine` and `mediawiki:1.43` move inside a major). The deploy never pulls them,
  so they change only when someone runs a bare `docker compose pull` or the volume of a fresh server pulls them,
  which is exactly the migration: the new server would get a newer Casdoor than the one that wrote
  `infra_casdoor-conf` and the casdoor database. Fix: pin each to the exact version running today (read from the
  droplet before the move), and update them on purpose, one commit each. Cost: one commit.
- **R2. One secrets file: move the secrets out of `LocalSettings.php` into `.env`, and track `LocalSettings.php`.**
  Today two files on the server hold secrets **(human)**: `.env` and `LocalSettings.php`. The wiki's database
  password is in both (`WIKI_DB_PASSWORD` in `.env`, `$wgDBpassword` in `LocalSettings.php`), so a rotation has to
  remember two places; `$wgSecretKey`, `$wgUpgradeKey` and the OpenID Connect client secret exist only in
  `LocalSettings.php`, which is not in git, so the server cannot be rebuilt from the repo and `.env` alone.
  MediaWiki's settings are PHP, so each becomes `getenv(...)`: `$wgDBpassword` reads the existing
  `WIKI_DB_PASSWORD`, and three new `.env` keys carry the rest (`WIKI_SECRET_KEY`, `WIKI_UPGRADE_KEY`,
  `WIKI_OIDC_CLIENT_SECRET`, added by name to `.env.example`; the human moves the values across). Compose passes
  them to `mediawiki` and `mediawiki-jobs`, and the file is committed (the `require_once` of
  `LocalSettings.perf.php` folds into it). Afterwards `.env` is the only secrets file, and the only file the
  migration copies by hand besides `backups/`. Cost: small; the wiki is checked with sign-in and an edit before
  the move.
- **R3. Backups that leave the server** are section 7. Today there are none outside DigitalOcean's snapshots, and
  `infra/backup_mediawiki.sh` is a manual script that writes into the checkout. It is replaced by `backups.nix`.
- **R4. No root logins and no image pile-up** are sections 4 and the weekly prune in `docker.nix`.

Looked at and **not** proposed:
- **One database engine instead of MariaDB and Postgres.** Casdoor runs on Postgres, but MediaWiki's Postgres
  support is second-class, so MariaDB would stay for the wiki anyway. Saving one engine is not worth a wiki risk.
- **NixOS's ACME module instead of the certbot container.** nginx would have to move out of its container and away
  from the template check in `infra-nginx-check.yml`. What runs today works.
- **The wiki itself** is the largest memory user (about 400 MB) and has drawn the scraper and PHP2Shell incidents
  (RUNBOOK). Whether the squadron still needs a MediaWiki is the human's question, not a technical defect; if not,
  dropping it would make the 2 GB plan comfortable.
