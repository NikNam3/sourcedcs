# DES-NIXOS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move production from the DigitalOcean droplet to a netcup VPS Lite 1 that is a NixOS machine built from
this repo's flake, with pinned images, one secrets file and nightly backups to the human's backup server.

**Architecture:** NixOS owns the host (users, SSH, firewall, Docker, swap, image prune, backups over WireGuard);
the Docker Compose stack and `deploy.yml` stay as they are. Host changes are built on a GitHub runner and switched
onto the server over SSH. Tasks 1–2 land on the current droplet first, tasks 3–6 need no server, tasks 7–8 are the
install and the move, done with the human.

**Tech Stack:** NixOS (stable branch), flakes, disko, nixos-anywhere, `pkgs.testers.runNixOSTest` VM tests,
restic, WireGuard, GitHub Actions, Docker Compose, `node --test` for the infra checks.

**Spec:** `docs/wip/DES-NIXOS.md` (section numbers below are its sections).

## Global Constraints

- Nothing secret in the Nix store or the repo. `infra/.env` is a file on the server that **only the human edits**;
  never print, read or copy its values. The same holds for `/var/lib/sourcedcs-backup/env` and the old
  `LocalSettings.php`.
- The app deploy path does not change: `deploy.yml`'s script stays byte-identical; only its secrets change (task 8).
- The checkout stays at `/opt/sourcedcs`, compose runs in `/opt/sourcedcs/infra`, so the project is `infra` and the
  volumes keep their names `infra_<name>`.
- No systemd unit runs `docker compose`. Containers come back through `restart: unless-stopped`.
- Every host module is one job, well under 300 lines, under `infra/nixos/modules/`; the host is
  `infra/nixos/hosts/sdcs-prod/`.
- `stateVersion` is set once, in task 3, to the NixOS branch the server is installed with, and never changed.
- Server nixpkgs: input `nixpkgs-server`, the newest stable `nixos-YY.MM` branch on the day of task 3 (check
  https://status.nixos.org). The dev shells keep `nixpkgs` (unstable).
- Run tests with `nice -n 19`. Run only the test files the task touches; `node --test infra/tests/*.test.js` and the
  VM checks once at the end of each task.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **`git pull` on the server refuses to overwrite the untracked `LocalSettings.php`** once task 2 tracks it, and
   the whole deploy aborts under `set -e`. Task 2 moves the server's copy aside before the merge deploys.
2. **The backup env file is missing** (first boot, a typo): the backup must fail loudly with the file's path, never
   "succeed" with nothing sent. Task 5 tests it.
3. **The weekly prune deletes data**: it may remove old images and build cache only, never volumes or the images of
   running containers. Task 4 tests the command.
4. **Root login is switched off before the deploy key works**, locking everyone out. Task 3's VM test logs in as
   `deploy` with a key and checks root is refused.
5. **A pinned digest that is a single-platform manifest instead of the index**, or a tag that does not match the
   digest, which makes `docker compose pull` fail on the new server. Task 1 checks each pin with
   `docker buildx imagetools inspect`.

---

### Task 1: R1, pin every third-party image (on the droplet)

**Files:**
- Modify: `infra/docker-compose.yml` (the `image:` lines of nginx, certbot, mariadb, casdoor, sot-postgres,
  sot-backup)
- Modify: `infra/mediawiki/Dockerfile`
- Create: `infra/tests/image-pins.test.js`

**Interfaces:** Produces nothing other tasks call. Task 8 relies on `docker compose pull` on the new server
fetching exactly these images.

The images running on the droplet on 2026-12-03 (read with `docker inspect`):

| Service | Pin to |
|---|---|
| nginx | `nginx:1.31.10-alpine@sha256:b50897d5c7b1aa08067c3d90c5e8b3e47ec4e3c91c91446f67820228f7b41e34` |
| certbot | `certbot/certbot:v5.7.0@sha256:34ee91d2f43008eb78a007d22f23ed4b2eaa9a454cb27ca2c042b49527a695b4` |
| mariadb | `mariadb:11.8.8@sha256:24e76fcec8c003a0362d0dd53f4806e7e79458d7fdeaf47437760e19496f5a9c` |
| casdoor | `casbin/casdoor:<tag>@sha256:b7a2005518396a1d800ad77a695a4edb0c73eb1123070c35b5624440d5fdc550` |
| sot-postgres, sot-backup | `postgres:17.12-alpine@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73` |
| mediawiki (Dockerfile) | `FROM mediawiki:1.43.11`; Citizen from tag `v3.25.1` instead of `heads/main` |

PluggableAuth (7.5.0) and OpenIDConnect (8.3.0) stay on their `REL1_43` branches, which take only backports.

- [ ] **Step 1: Write the failing test** `infra/tests/image-pins.test.js`, in the style of `sot-compose.test.js`
  (reads the files as text, no YAML library):
  - `every third-party image has an exact tag and a digest`: each `image:` line not starting with
    `ghcr.io/niknam3/` and not `${...}` matches `/^[\w./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/`, and its tag is neither
    `latest` nor a bare major (`/^\d+(-alpine)?$/`).
  - `sot-postgres and sot-backup use the same postgres image`: the two `image:` values are equal.
  - `the wiki image is built from a patch release and pinned add-ons`: the Dockerfile's `FROM` matches
    `/^FROM mediawiki:\d+\.\d+\.\d+$/m`, and the file does not contain `heads/main`.
- [ ] **Step 2: Run it and watch it fail.** `nice -n 19 node --test infra/tests/image-pins.test.js`: FAIL on
  `casbin/casdoor:latest`.
- [ ] **Step 3: Find casdoor's tag.** `docker buildx imagetools inspect casbin/casdoor:<candidate>` for the release
  tags around 2026-10-25 (the image's creation date) until one shows digest `b7a20055…`. If none does, pin
  `casbin/casdoor@sha256:b7a2…` without a tag and widen the test's regex for that one image, with a comment why.
- [ ] **Step 4: Check every pin.** For each row, `docker buildx imagetools inspect <tag>` shows the same digest as
  its `Name:` line (the index, not one platform). For the Citizen tag, `curl -sI
  https://github.com/StarCitizenTools/mediawiki-skins-Citizen/archive/refs/tags/v3.25.1.tar.gz` answers 302.
- [ ] **Step 5: Change the six `image:` lines and the Dockerfile** to the table's values (the Citizen `mv` takes
  the new directory name `mediawiki-skins-Citizen-3.25.1`).
- [ ] **Step 6: Run the infra tests.** `nice -n 19 node --test infra/tests/*.test.js`: PASS.
- [ ] **Step 7: Build the wiki image locally.** `docker build infra/mediawiki`: succeeds, and
  `docker run --rm <image> grep -m1 '"version"' /var/www/html/skins/Citizen/skin.json` prints `3.25.1`.
- [ ] **Step 8: Commit** `infra/docker-compose.yml infra/mediawiki/Dockerfile infra/tests/image-pins.test.js`,
  message `fix(infra): pin every third-party image to the version running today (DES-NIXOS R1)`. The deploy after
  the merge recreates nginx, mariadb, casdoor, sot-postgres and sot-backup (same images, new references): merge it
  when nobody is flying. After the deploy, the human rebuilds the wiki on the droplet
  (`docker compose build mediawiki mediawiki-jobs && docker compose up -d mediawiki mediawiki-jobs`), then checks
  sign-in and an edit.

### Task 2: R2, one secrets file (on the droplet, with the human)

**Files:**
- Create (tracked): `infra/mediawiki/LocalSettings.php`
- Modify: `.gitignore` (drop the `infra/mediawiki/LocalSettings.php` line or lines)
- Modify: `infra/docker-compose.yml` (`environment:` of `mediawiki` and `mediawiki-jobs`)
- Modify: `.env.example` (three new names, beside `WIKI_DB_PASSWORD`)
- Create: `infra/tests/wiki-settings.test.js`

**Interfaces:** Produces the `.env` keys `WIKI_SECRET_KEY`, `WIKI_UPGRADE_KEY`, `WIKI_OIDC_CLIENT_SECRET`
(and uses the existing `WIKI_DB_PASSWORD`). Task 8 copies only `.env` by hand.

- [ ] **Step 1: Write the failing test** `infra/tests/wiki-settings.test.js`:
  - `LocalSettings.php is in the repo`: the file exists and `git ls-files --error-unmatch` finds it.
  - `its secrets come from the environment`: it contains `$wgDBpassword = getenv( 'WIKI_DB_PASSWORD' )`,
    `$wgSecretKey = getenv( 'WIKI_SECRET_KEY' )`, `$wgUpgradeKey = getenv( 'WIKI_UPGRADE_KEY' )` and
    `'clientSecret' => getenv( 'WIKI_OIDC_CLIENT_SECRET' )` (whitespace-tolerant regexes), and no
    `$wgSecretKey`, `$wgUpgradeKey` or `$wgDBpassword` assigned a string literal.
  - `compose passes them to both wiki services`: the `environment:` of `mediawiki` and of `mediawiki-jobs` each
    name all four keys as `- KEY=${KEY}`.
  - `.env.example names the new keys`: it has lines `WIKI_SECRET_KEY=`, `WIKI_UPGRADE_KEY=`,
    `WIKI_OIDC_CLIENT_SECRET=` with empty values.
  - `a missing secret stops the wiki`: the file throws (`throw new RuntimeException`) naming the variable when any
    of the four `getenv` calls returns `false`, so an unset key is an error on the first request, not an empty
    password. Test it by a regex on the guard.
- [ ] **Step 2: Run it and watch it fail.** `nice -n 19 node --test infra/tests/wiki-settings.test.js`: FAIL.
- [ ] **Step 3: Make the clean copy on the droplet, without reading the secrets.** The human runs a `sed` on
  `/opt/sourcedcs/infra/mediawiki/LocalSettings.php` that replaces the right-hand side of the four assignments
  (`$wgDBpassword`, `$wgSecretKey`, `$wgUpgradeKey`, and the `'clientSecret' =>` entry) with the `getenv` calls,
  writing `/root/LocalSettings.clean.php`. Then a check that compares, without printing them, the four original
  values against the clean file (`grep -cF` each value, expecting `0`). Only the clean file leaves the server.
- [ ] **Step 4: Check the rest of the clean file for personal data** before it goes into a public repo:
  `$wgEmergencyContact` and `$wgPasswordSender` hold e-mail addresses. If either is a personal address, it becomes
  `getenv( 'WIKI_CONTACT_EMAIL' )` too (one more `.env` key, added to steps 1 and 6). The OIDC `clientID`,
  `providerURL` and `redirectUri` are not secret and stay literal.
- [ ] **Step 5: Add the guard** (Step 1's last test) and the four `getenv` lines to the clean copy, put it at
  `infra/mediawiki/LocalSettings.php`, and drop the ignore line from `.gitignore`.
- [ ] **Step 6: Wire compose and `.env.example`** as the tests say.
- [ ] **Step 7: Run the infra tests.** `nice -n 19 node --test infra/tests/*.test.js`: PASS.
- [ ] **Step 8: Commit**, message `fix(infra): the wiki's secrets come from .env and LocalSettings.php is tracked
  (DES-NIXOS R2)`.
- [ ] **Step 9: Before merging, the human prepares the droplet:** adds the three (or four) values to `infra/.env`,
  then `mv /opt/sourcedcs/infra/mediawiki/LocalSettings.php /root/LocalSettings.pre-r2.php`, so the deploy's
  `git pull` can create the tracked file (Review Focus 1). Then merge; the deploy recreates both wiki containers.
- [ ] **Step 10: Check the wiki**: sign-in through "Log in with Discord", one edit, and
  `docker logs mediawiki-jobs --since 5m` shows jobs running. Going back: move the old file back and redeploy the
  previous commit.

### Task 3: The host skeleton: flake, disk, network, users and SSH

**Files:**
- Modify: `flake.nix` (inputs `nixpkgs-server`, `disko`; outputs `nixosConfigurations.sdcs-prod` and
  `checks.x86_64-linux.sdcs-prod-base`). The dev shells stay as they are.
- Create: `infra/nixos/hosts/sdcs-prod/default.nix`, `disk.nix`, `hardware.nix`
- Create: `infra/nixos/modules/base.nix`, `network.nix`
- Create: `infra/nixos/keys/deploy.pub` (the CI deploy key's public half) and `infra/nixos/keys/human.pub` (the
  human's key, from `~/.ssh/*.pub` after asking which)
- Create: `infra/nixos/tests/base.nix` (the VM test)

**Interfaces:**
- Produces: `nixosConfigurations.sdcs-prod`; user `deploy` (normal user, `extraGroups = [ "wheel" ]`, passwordless
  sudo for `wheel`, keys `deploy.pub` and `human.pub`); host option `sourcedcs.ipv6 = { address; gateway; }`
  (strings, no default) read by `network.nix`; the pattern `infra/nixos/tests/<name>.nix` →
  `checks.x86_64-linux.sdcs-prod-<name>`, each importing `infra/nixos/modules/*` but not `hosts/` (VMs have no
  disko disk and no netcup network).
- Values: hostname `sdcs-prod`; time zone `UTC`; disk `/dev/vda`, GPT: 1 MiB `EF02` BIOS boot, 512 MiB ESP at
  `/boot`, rest ext4 at `/`; grub with `efiSupport` and `efiInstallAsRemovable` on `/dev/vda`; `profiles/qemu-guest`;
  sshd with `PasswordAuthentication = false`, `KbdInteractiveAuthentication = false`, `PermitRootLogin = "no"`;
  firewall TCP 22, 80, 443 only; systemd-networkd, IPv4 by DHCP on the first ethernet interface, static IPv6 from
  `sourcedcs.ipv6`; `nix.gc` weekly, `--delete-older-than 30d`; `nix.settings.trusted-users = [ "deploy" ]`;
  journald `SystemMaxUse=500M`.
- Until the server exists, `default.nix` sets `sourcedcs.ipv6` to the documentation address `2001:db8::2` with
  gateway `fe80::1`, marked `# replaced in task 7`.

- [ ] **Step 1: Write the failing VM test** `infra/nixos/tests/base.nix` (`runNixOSTest`, one node importing the
  modules, plus a `client` node): `machine.wait_for_unit("sshd.service")`; from `client`, `ssh -i <test key>
  deploy@machine true` succeeds and `ssh root@machine true` fails; `machine.succeed("sudo -n -u deploy sudo -n
  true")`; from `client`, `nmap -Pn -p 22,80,443,3100 machine` shows 22 `open`, 80 and 443 `closed` (allowed,
  nothing listens yet) and 3100 `filtered`. The test key replaces `deploy.pub` in the test only.
- [ ] **Step 2: Run it and watch it fail.** `nice -n 19 nix build .#checks.x86_64-linux.sdcs-prod-base`: fails
  (no modules yet).
- [ ] **Step 3: Write `base.nix`, `network.nix`, the host files and the flake outputs** with the values above.
- [ ] **Step 4: Run the VM test.** Same command: builds, test passes.
- [ ] **Step 5: Build the real host.** `nice -n 19 nix build
  .#nixosConfigurations.sdcs-prod.config.system.build.toplevel`: succeeds.
- [ ] **Step 6: Commit**, message `feat(infra): the NixOS host for production, base and network (DES-NIXOS §4)`.

### Task 4: Docker, swap and the checkout

**Files:**
- Create: `infra/nixos/modules/docker.nix`, `swap.nix`, `checkout.nix`
- Modify: `infra/nixos/hosts/sdcs-prod/default.nix` (imports)
- Create: `infra/nixos/tests/docker.nix`
- Delete: `infra/setup.sh` (its jobs are now these modules)

**Interfaces:**
- Consumes: user `deploy` (task 3).
- Produces: `deploy` in group `docker`; `/opt/sourcedcs` and `/opt/sourcedcs/backups` owned by
  `deploy:deploy`, mode 0755 (tmpfiles); packages `git`, `docker-compose` plugin (`docker compose` works).
- Values: `virtualisation.docker` with `daemon.settings` `log-driver = "json-file"`, `log-opts = { max-size =
  "10m"; max-file = "3"; }`; timer `docker-prune` weekly running exactly `docker image prune --all --force
  --filter until=168h` then `docker builder prune --force --filter until=168h`; `zramSwap.enable = true` with
  `memoryPercent = 50`; `swapDevices = [ { device = "/var/lib/swapfile"; size = 2048; } ]`.

- [ ] **Step 1: Write the failing VM test** `infra/nixos/tests/docker.nix`: `docker.service` active;
  `su deploy -c 'docker compose version'` succeeds; `stat -c %U /opt/sourcedcs` is `deploy`; `swapon --show`
  lists a zram device and `/var/lib/swapfile`; `systemctl cat docker-prune.service` contains `image prune` and
  `builder prune` and contains none of `volume`, `--volumes`, `system prune` (Review Focus 3); start a container
  from a local image (`docker load` of `pkgs.dockerTools.examples.bash`), run `systemctl start
  docker-prune.service`, the running container's image is still there.
- [ ] **Step 2: Run it and watch it fail.** `nice -n 19 nix build .#checks.x86_64-linux.sdcs-prod-docker`.
- [ ] **Step 3: Write the three modules** with the values above, and import them in the host.
- [ ] **Step 4: Run both VM tests and the host build** (task 3 steps 4 and 5): pass.
- [ ] **Step 5: Remove `infra/setup.sh`**; `grep -rn "setup.sh" infra docs CLAUDE.md` shows no live reference (the
  RUNBOOK's history sections may keep theirs).
- [ ] **Step 6: Commit**, message `feat(infra): Docker, swap and the checkout on the NixOS host (DES-NIXOS §4)`.

### Task 5: Backups to the human's backup server over WireGuard

**Files:**
- Create: `infra/nixos/modules/backups.nix` (WireGuard interface, restic, the timer)
- Create: `infra/nixos/modules/backup/sourcedcs-backup.sh` (what is backed up; one job: collect, then hand to restic)
- Create: `infra/tests/backup-script.test.js` (the script against stub `docker` and `restic`)
- Create: `infra/nixos/tests/backups.nix` (two-node VM test)
- Delete: `infra/backup_mediawiki.sh`

**Interfaces:**
- Consumes: `BACKUP_DB_PASSWORD` in `/var/lib/sourcedcs-backup/env` (the read-only MariaDB user `backup`; was
  `.env`'s `MYSQL_ROOT_PASSWORD` until 2026-12-03, see spec §7), `/opt/sourcedcs/backups/sot/` (task 4's directory, filled by `sot-backup`).
- Produces: option `sourcedcs.backup.script` (a path, default the real script; the VM test swaps it); units
  `sourcedcs-backup.service` and `.timer` (daily 04:00 UTC, after `sot-backup`'s 03:00, `Persistent = true`);
  interface `wg-backup` from `networking.wg-quick.interfaces.wg-backup = { configFile =
  "/var/lib/sourcedcs-backup/wg-backup.conf"; autostart = false; }`, brought up by the backup service
  (`requires`/`after` `wg-quick-wg-backup.service`) and stopped when it ends. **No WireGuard value and no address of
  the human's network is in the repo** (DES-NIXOS §7): the conf file and the restic env file on the server hold all
  of them. A missing conf file fails the backup with its path, like the env file.
- The script's contract: `sourcedcs-backup.sh` reads `/var/lib/sourcedcs-backup/env` (`RESTIC_REPOSITORY`,
  `RESTIC_PASSWORD`); stages into a fresh `mktemp -d` under `/var/lib/sourcedcs-backup/staging`, removed on exit:
  `mariadb-dump --all-databases --single-transaction` through `docker exec mariadb` → `mariadb.sql`; the newest
  `sot-*.dump`; one `<volume>.tar` per volume (`infra_sourcedcs-web-data`, `infra_crc-sync-state`,
  `infra_mediawiki-images`, `infra_casdoor-conf`, `infra_certbot-certs`) via `docker run --rm -v <vol>:/v:ro`; then
  `restic backup --host sdcs-prod --tag nightly <staging>`. It never runs `restic forget` or `prune` (the repository
  is append-only; pruning is the human's backrest plan). Any failing step exits non-zero with one line naming it.

- [ ] **Step 1: Write the failing script tests** `infra/tests/backup-script.test.js`, running the script with
  `PATH` pointing at stub `docker` and `restic` that log their arguments, and env overrides
  `SOURCEDCS_BACKUP_ENV`, `SOURCEDCS_BACKUP_STAGING`, `SOURCEDCS_SOT_DUMPS`, `SOURCEDCS_DOTENV` for the paths:
  - `a missing env file fails and names it` (Review Focus 2): exit code ≠ 0, stderr contains the env file path,
    restic never called.
  - `a failed database dump stops the backup`: stub `docker exec` exits 1 → exit ≠ 0, restic never called.
  - `no SOT dump stops the backup`: empty dumps directory → exit ≠ 0, message names the directory.
  - `a good run sends one snapshot with everything`: restic called once with `backup --host sdcs-prod --tag
    nightly`, and the staged directory held `mariadb.sql`, the newest of two `sot-*.dump` files, and the five
    `.tar` files.
  - `it never forgets or prunes`: the script's text contains neither `forget` nor `prune`.
  - `the database password is never on a command line visible in the log`: the stub `docker` log does not contain
    the test's `MYSQL_ROOT_PASSWORD` value (pass it with `-e MYSQL_PWD` from the environment, not as `-p<value>`).
- [ ] **Step 2: Run them and watch them fail.** `nice -n 19 node --test infra/tests/backup-script.test.js`.
- [ ] **Step 3: Write `sourcedcs-backup.sh`** to the contract (`set -euo pipefail`, defaults for the four paths).
- [ ] **Step 4: Run the script tests**: PASS.
- [ ] **Step 5: Write the failing VM test** `infra/nixos/tests/backups.nix`, two nodes: `prod` imports the modules
  (with a stub script that backs up `/etc/hostname` instead of Docker, injected through a module option
  `sourcedcs.backup.script`, default the real script); `backup` runs a WireGuard peer and `services.restic.server`
  with `appendOnly = true` on a test-only tunnel address, port 8000; the test writes `prod`'s
  `wg-backup.conf` and restic env file itself. Checks: after boot `prod` has no `wg-backup` interface;
  `systemctl start sourcedcs-backup.service` succeeds; `restic snapshots` on `backup` lists one snapshot with host
  `sdcs-prod`; afterwards `prod` has no `wg-backup` interface again; `restic forget --keep-last 0` run from `prod`
  through the tunnel fails (append-only).
- [ ] **Step 6: Write `backups.nix`.** `grep -rnE '([0-9]{1,3}\.){3}[0-9]{1,3}' infra/nixos/modules infra/nixos/hosts`
  shows no address of the human's network.
- [ ] **Step 7: Run all VM tests and the host build**: pass.
- [ ] **Step 8: Remove `infra/backup_mediawiki.sh`.**
- [ ] **Step 9: Commit**, message `feat(infra): nightly backups to the backup server over WireGuard (DES-NIXOS §7)`.

### Task 6: Host changes deploy from CI

**Files:**
- Create: `.github/workflows/infra-nixos.yml`
- Create: `infra/tests/infra-nixos-workflow.test.js`
- Modify: `CLAUDE.md` (deploy section and the Nix line, DES-NIXOS §8)

**Interfaces:**
- Consumes: `nixosConfigurations.sdcs-prod`, the `checks` (tasks 3–5); secrets `HOST` and `SSH_KEY` of the
  `production` environment.
- Produces: the switch only runs when `infra/nixos/hosts/sdcs-prod/ssh_host_ed25519_key.pub` exists (task 7
  commits it), and that file is the runner's `known_hosts` entry for `HOST`; no `ssh-keyscan`.

- [ ] **Step 1: Write the failing test** `infra/tests/infra-nixos-workflow.test.js` (text checks like
  `sot-compose.test.js`):
  - `it runs on the host's files`: `paths` of both `pull_request` and `push` contain `infra/nixos/**`, `flake.nix`,
    `flake.lock`, `.github/workflows/infra-nixos.yml`.
  - `it builds and checks everything`: a step runs `nix flake check` and one builds
    `.#nixosConfigurations.sdcs-prod.config.system.build.toplevel`.
  - `it switches only from main, in production, once the host exists`: the switch job has `environment:
    production`, an `if:` naming `refs/heads/main` and `hashFiles('infra/nixos/hosts/sdcs-prod/ssh_host_ed25519_key.pub')`,
    and runs `nixos-rebuild switch --flake .#sdcs-prod --target-host deploy@` with `--use-remote-sudo`.
  - `it never runs beside an app deploy`: its `concurrency.group` expression is the same text as `deploy.yml`'s,
    and `cancel-in-progress: false`.
  - `the server key comes from the repo`: the workflow writes `known_hosts` from the `.pub` file and does not
    contain `ssh-keyscan`.
- [ ] **Step 2: Run it and watch it fail.**
- [ ] **Step 3: Write `infra-nixos.yml`.** Nix from `DeterminateSystems/nix-installer-action`; the VM checks need
  `/dev/kvm`, which `ubuntu-latest` has (enable it with the documented udev rule step if the check run says it is
  missing).
- [ ] **Step 4: Run the infra tests**: PASS. Push the branch and see the workflow's build job pass on the PR; the
  switch job is skipped (no host key yet).
- [ ] **Step 5: Update `CLAUDE.md`**: the deploy section names `infra-nixos.yml` and the NixOS host; the Nix dev
  environment line says the flake also holds `nixosConfigurations.sdcs-prod` (`infra/nixos/`).
- [ ] **Step 6: Commit**, message `ci(infra): build the NixOS host on every change and switch it from main
  (DES-NIXOS §6)`.

### Task 7: Install the server (with the human)

**Files:**
- Modify: `infra/nixos/hosts/sdcs-prod/default.nix` (real `sourcedcs.ipv6`)
- Create: `infra/nixos/hosts/sdcs-prod/ssh_host_ed25519_key.pub`
- Modify: `infra/RUNBOOK.md` (new section "The server (NixOS)": install, host changes, updating NixOS, rolling back
  a generation, backups and restore)

- [ ] **Step 1: Rehearsed** by task 11 (on the laptop, spec §13); its RUNBOOK notes apply here.
- [ ] **Step 2: The human orders the VPS Lite 1** with Debian and IPv4, and gives the IPv4 address, the IPv6 /64
  and gateway. Put the IPv6 values in the host file; build it.
- [ ] **Step 3: Install.** `nix run github:nix-community/nixos-anywhere -- --flake .#sdcs-prod --target-host root@<ip> --ssh-option BatchMode=yes` (BatchMode: in the rehearsal, a dropped port made ssh reach the laptop's own sshd and open password prompts; with it ssh fails instead). After
  the reboot: `ssh deploy@<ip>` works, `ssh root@<ip>` is refused, `ping -6` from outside answers. The human sets root's password for the netcup web console (the way back in when SSH breaks; SSH still refuses root): `ssh -t deploy@<ip> sudo passwd root`, kept in their password manager, never in the repo (users are mutable, so it survives switches).
- [ ] **Step 4: Commit the host key**: `ssh-keyscan -t ed25519 <ip>` compared with the key the netcup console
  shows (`cat /etc/ssh/ssh_host_ed25519_key.pub`), then committed. The human sets the `production` secrets of
  `infra-nixos.yml`'s job only when task 8 switches everything (same `HOST` secret as `deploy.yml`).
- [ ] **Step 5: WireGuard and restic, all on the server.** On the VPS, `umask 077; wg genkey >
  /var/lib/sourcedcs-backup/wg.key` and send the human only `wg pubkey < /var/lib/sourcedcs-backup/wg.key`. The
  human adds the peer and the firewall rule (VPS → the backup server's REST port only) on the WireGuard server and
  an append-only REST server user for `sdcs-prod`, then writes `/var/lib/sourcedcs-backup/wg-backup.conf` and
  `/var/lib/sourcedcs-backup/env` (root, 0600, with `BACKUP_DB_PASSWORD`: the `backup` user is made once on the
  droplet's MariaDB before the move, RUNBOOK "The MariaDB backup user", and moves with the data) and runs
  `restic init` once. None of these values goes into the repo
  or this conversation.
- [ ] **Step 6: Prove the backup end to end** without the stack: `systemctl start sourcedcs-backup.service` fails
  naming the missing mariadb container (Review Focus 2, as wanted). The full run is proven in task 8.
- [ ] **Step 7: Write the RUNBOOK section** (its restore from a backup: after importing `mariadb.sql`, run `infra/scripts/mariadb-healthcheck-reset.sh`, or MariaDB stays unhealthy and casdoor, the wiki and nginx never start; found in the rehearsal), then commit host file, key and RUNBOOK, message `feat(infra): the
  netcup server is installed (DES-NIXOS §5)`.

### Task 8: Move the data and switch (with the human)

Follows DES-NIXOS §9; each step's check is the line after the arrow.

- [ ] **Step 1: A day before**: DNS TTL of the main domain, `wiki.`, `auth.`, `ato.`, `asacs.`, `perf.` to 300 s →
  `dig +short` shows the low TTL.
- [ ] **Step 2: Prepare**: as `deploy`, clone to `/opt/sourcedcs`; the human copies `infra/.env` across;
  `docker compose pull` and `docker compose build` in `infra/` → every image present.
- [ ] **Step 3: Announce** the window; nobody controlling or flying.
- [ ] **Step 4: Stop the droplet's stack**: `docker compose stop` → `docker ps` empty.
- [ ] **Step 5: Copy the eight volumes and `backups/`**: per volume, `docker run --rm -v infra_<v>:/v alpine tar -C
  /v -c .` piped through `ssh deploy@<new>` into `docker run --rm -i -v infra_<v>:/v alpine tar -C /v -x` → a
  file count per volume matches on both sides.
- [ ] **Step 6: Start**: `docker compose up -d` on the new server → every container `Up`, `sot` and `mariadb`
  healthy.
- [ ] **Step 7: Check through `/etc/hosts`** on the human's machine. First, on the server, a temporary
  `infra/docker-compose.override.yml` giving `main-website`, `mediawiki`, `mediawiki-jobs`, `atobrief`, `crc-sync`
  and `casdoor` `extra_hosts: ["<domain>:host-gateway"]` for the six domains, then `docker compose up -d`: until DNS
  moves, a container calling `auth.<domain>` (every sign-in's code exchange) reaches the stopped droplet and the
  sign-in fails ("auth server unreachable", the wiki's 503; found in the rehearsal). Then: site and sign-in, wiki sign-in and edit,
  atobrief, perf, a crc-desktop on crc-sync (DCS feed and the radio relay), `sot` healthy, the Discord roster
  refreshes and `[voice-gateway]` connects in `docker logs main-website`.
- [ ] **Step 8: Switch DNS**; once `dig +short auth.<domain>` on the server names it, `rm infra/docker-compose.override.yml && docker compose up -d`; update the `production` secrets (`HOST`, `USERNAME=deploy`, `SSH_KEY` = the private half of `infra/nixos/keys/deploy.pub`, `~/.ssh/sdcs_ci_deploy` on the maintainer's machine: `gh secret set SSH_KEY --env production < ~/.ssh/sdcs_ci_deploy`; not before this step, the droplet still uses the old one,
  `PATH=/opt/sourcedcs`); run Deploy and `infra-nixos.yml` by hand → both green.
- [ ] **Step 9: The first full backup**: `systemctl start sourcedcs-backup.service` → a snapshot in backrest; restore
  `infra_crc-sync-state.tar` from it into a scratch directory and compare its file list.
- [ ] **Step 10: Power off the droplet** (keep it a week). Mark DES-NIXOS's status done, add the RUNBOOK note of the
  move, commit. After the week, the human deletes the droplet.

---

Added 2026-12-03 (spec §12, §13). **Order: tasks 9, 10 and 11 run before task 7.**

### Task 9: Being told on the host (spec §12, "On the host")

**Files:**
- Create: `infra/nixos/modules/notify.nix`, `infra/nixos/modules/notify/sourcedcs-notify.sh`
- Create: `infra/nixos/modules/health.nix`, `infra/nixos/modules/health/sourcedcs-health.sh`
- Modify: `infra/nixos/modules/default.nix`, `infra/nixos/modules/backups.nix` (`onFailure`),
  `infra/nixos/modules/docker.nix` (`onFailure` of the prune and of `docker.service`),
  `infra/nixos/modules/backup/sourcedcs-backup.sh` (the healthchecks.io ping)
- Test: `infra/tests/notify-script.test.js`, `infra/tests/health-script.test.js`, `infra/tests/backup-script.test.js`,
  `infra/nixos/tests/notify.nix` (registered as `checks.sdcs-prod-notify`)

**Interfaces:**
- Produces: `sourcedcs-notify <text>` on PATH (exit 0 sent, 1 not); `sourcedcs-notify@<unit>.service`;
  `sourcedcs-health.{service,timer}`; overridable paths `SOURCEDCS_NOTIFY_WEBHOOK`, `SOURCEDCS_HEALTH_STATE`,
  `SOURCEDCS_HEALTH_CERTS` (default: the `infra_certbot-certs` mountpoint), `SOURCEDCS_HEALTH_DISK` (default `/`).

- [ ] **Step 1: Script tests first** (stub `curl`, `docker`, `df`, `openssl` on PATH, as the backup test does):
  - notify: a missing webhook file fails and names it; a good run posts `{"content": ...}` with the text, cut to
    1,900 characters, valid JSON for quotes and newlines; the URL is not in stdout or stderr.
  - health: no containers → nothing sent; a stopped `unless-stopped` container on one run → nothing, on the second
    → one PROBLEM message naming it; third run same → nothing; running again → one RESOLVED message; an exited
    container with no restart policy → nothing; `unhealthy` and `restarting` count; disk 86 % twice → PROBLEM;
    a certificate 10 days from expiry twice → PROBLEM naming the domain; a restart count rising → one message at
    once; a notify failure leaves the state unchanged (told next run).
  - backup: `HEALTHCHECK_URL` set → one curl to it after restic, unset → none; a failed ping still exits 0.
- [ ] **Step 2: Run them** → fail (scripts missing).
- [ ] **Step 3: Write the scripts and modules.** State is one line per problem (`<key>\t<first seen run count>`),
  written only after notify succeeds.
- [ ] **Step 4: Run them** → pass.
- [ ] **Step 5: VM check `notify`:** a `hook` node runs a tiny HTTP listener that logs POST bodies; `prod` has the
  webhook file pointing at it. A failing backup (no tunnel file) → a message naming `sourcedcs-backup.service` arrives;
  a container `keep` with `--restart unless-stopped` stopped and two health runs → a PROBLEM naming it; started and two
  runs → RESOLVED. Watch it fail before the modules exist, then pass.
- [ ] **Step 6:** `nix flake check` → green; host builds. Commit `feat(infra): tell Discord when the host or a
  container breaks (DES-NIXOS §12)`.

### Task 10: Being told from outside, and compose health checks (spec §12)

**Files:**
- Create: `infra/uptime/targets.json`, `infra/uptime/check.js`, `infra/uptime/atlas-create.js`,
  `.github/workflows/uptime.yml`
- Modify: `infra/docker-compose.yml` (three `healthcheck`s), `infra/RUNBOOK.md` (section "Being told when something
  breaks": the webhook file, the GitHub secret, healthchecks.io, Atlas, the scheduled-workflow caveats)
- Test: `infra/tests/uptime-check.test.js`, `infra/tests/compose-healthchecks.test.js`

- [ ] **Step 1: Tests first.** check.js exports `check({targets, fetch, sleep, previous})` →
  `{problems: string[], notes: string[], message: string|null}`: a URL under 400 → no problem; 503 then 200 on the
  retry → no problem; 503 twice → a problem naming the URL and status; a timeout → a problem; Atlas
  `global_alert: true` → a problem; Atlas 500 → a note only; `previous` equal to `problems` → `message` null; a new or
  cleared problem → a message listing both. compose: the three services have a `wget` healthcheck on their port and
  path, `interval: 30s`, `retries: 3`, `start_period: 30s`. uptime.yml: schedule `*/15 * * * *`, `workflow_dispatch`,
  uses `secrets.DISCORD_WEBHOOK_URL`, restores and saves the state with `actions/cache`.
- [ ] **Step 2: Run** → fail. **Step 3: Write.** **Step 4: Run** → pass; `node infra/uptime/check.js --dry-run`
  against the live URLs → no problems.
- [ ] **Step 5:** `docker compose --env-file ../.env.example config -q` → valid. Commit `feat(infra): an outside
  check every 15 minutes and compose health checks (DES-NIXOS §12)`.

### Task 11: Rehearse the whole move on the laptop (spec §13, with the human)

No repo files from the VM. Everything under `/home/nklx/dev/sdcs-rehearsal/` (gitignored by being outside the repo).

- [ ] **Step 1: The VM.** `nix shell nixpkgs#qemu nixpkgs#cloud-utils`: a Debian 13 genericcloud image grown to
  80 GB, a cloud-init seed giving root the Claude key, qemu with KVM, 2 vCPU, 4 GB, virtio disk (`/dev/vda`),
  user networking with SSH forwarded to a local port. Boot it with SeaBIOS (netcup's default); `ssh root@` works.
- [ ] **Step 2: Install** with the plan's own command (`nixos-anywhere --flake .#sdcs-prod`, `-p <port>`). After the
  reboot: `deploy` logs in, root is refused, `systemctl --failed` lists nothing unexpected.
- [ ] **Step 3: Switch as CI does:** `nixos-rebuild switch --flake .#sdcs-prod --target-host deploy@localhost
  --use-remote-sudo` with `NIX_SSHOPTS=-p <port>` → a new generation; the base checks again.
- [ ] **Step 4: The data, read-only from the droplet:** `docker exec mariadb sh -c 'mariadb-dump -uroot
  -p"$MARIADB_ROOT_PASSWORD" --all-databases --single-transaction'` (the password stays in the container), the newest
  `backups/sot/*.dump`, and per non-database volume `docker run --rm -v infra_<v>:/v:ro alpine tar -C /v -c .`, each
  streamed over SSH to the laptop. Nothing on the droplet is stopped or written.
- [ ] **Step 5: The human writes the VM's `.env`** from prod's, with `DISCORD_BOT_TOKEN`, the DCS-gRPC and SRS hosts
  emptied or pointed at `127.0.0.1:1`. Clone the branch as `deploy` (a git bundle), restore volumes and dumps, `docker
  compose build` and `up -d`.
- [ ] **Step 6: Check:** every container up and healthy except what needs DCS; `free -m` and `docker stats` after
  10 minutes (does it fit in 4 GB?); the human browses through `/etc/hosts` (443 forwarded): site, sign-in, wiki
  sign-in and an edit, ato, perf, crc-desktop connects.
- [ ] **Step 7: Notifications and backup:** the webhook file pointed at a local listener (or the real channel if it
  exists); stop a container → PROBLEM, start → RESOLVED. With the human: a WireGuard peer for the VM and a test
  repository on the backup server; one backup through the tunnel; restore it and compare the file list.
- [ ] **Step 8:** Write what was learned into the RUNBOOK and plan tasks 7 and 8; stop and delete the VM; commit
  `docs(infra): the laptop rehearsal of the NixOS move (DES-NIXOS §13)`.
