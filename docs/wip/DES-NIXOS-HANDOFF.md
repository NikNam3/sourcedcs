# DES-NIXOS handoff: start here

## State on 2026-12-05 (after the move), read this first

- **Production runs on the netcup server** (Nuremberg, `62.83.172.137`, IPv6 `2a03:4000:24:12b5::1`, A records only;
  AAAA waits on an inbound IPv6 test, issue #155). `ssh sdcs-prod` = that server as `deploy` (root SSH refused);
  `ssh sdcs-droplet` = the old droplet, stack stopped, powered off. **Claude only reads on the server; the human runs
  every changing command** after Claude explains it.
- Tasks 7 and 8 steps 1-8 are done (ledger `.superpowers/sdd/DES-NIXOS-plan/progress.md` in the worktree
  `.claude/worktrees/nixos-prod`). GitHub `production` secrets point at the server; every deploy and NixOS switch now
  waits for the human's approval (RUNBOOK "Approving a deploy").
- **Open: step 9, the backup.** The human's father runs the backup REST server and WireGuard at home.
  - Done: `/var/lib/sourcedcs-backup/wg-backup.conf` holds `[Interface]` + `PrivateKey` (made on the server; the public
    key went to the father). `/var/lib/sourcedcs-backup/env` (600) holds `BACKUP_DB_PASSWORD` (the existing MariaDB
    `backup` user, which came with the data).
  - Waiting on the father: his WG public key and endpoint, the server's tunnel `/32`, the REST server's tunnel address
    and port, a REST user `sdcs-prod` (private-repos, append-only) and its password. A **separate** restic repo from
    the human's laptop (agreed).
  - Then (human runs, one line each): finish `wg-backup.conf` with `sudo vim` (`Address`, `[Peer]` `PublicKey`,
    `Endpoint`, `AllowedIPs` = only the REST server's `/32`, no `DNS =`); test with `systemctl start
    wg-quick-wg-backup`, `wg show`, a curl to the REST server, `systemctl stop`; add `RESTIC_REPOSITORY`,
    `RESTIC_PASSWORD` (new, password manager), optional `HEALTHCHECK_URL` to `env`; `restic init` (restic is not on
    PATH: `nix run nixpkgs#restic --`, with the env sourced); `systemctl start sourcedcs-backup`; restore
    `infra_crc-sync-state.tar` into a scratch dir and compare its file list (plan task 8 step 9).
  - Until then the 04:00 UTC run fails and says so in Discord.
  - **Done 2026-12-05:** tunnel, REST login (`RESTIC_REST_USERNAME`/`RESTIC_REST_PASSWORD`, the URL without it),
    `RESTIC_CACERT` (the REST server's own certificate, a file on the server), `restic init` with the human's own key,
    first snapshot, restore check of `infra_crc-sync-state.tar` (same file list). The backup server is on only from
    20:10 to 01:00 German time, so the timer moved to 22:00 Europe/Berlin and the run takes its own SOT dump (branch
    `backup-evening`). Left: `HEALTHCHECK_URL` (RUNBOOK "Being told when something breaks"), step 10.
- Then: issue #154, destroy the droplet (snapshot optional) on or after 2026-12-12; mark DES-NIXOS done; delete the
  `nixos-prod` worktree. Multi-line pastes break in the human's terminal: give one-line commands.

The rest of this note is the pre-install handoff of 2026-12-03, kept for its rules and details.

---


Written 2026-12-03 at the end of the session that built and rehearsed the move. Spec `docs/wip/DES-NIXOS.md`,
plan `docs/wip/DES-NIXOS-plan.md` (tasks 7 and 8 are what is left), ledger
`.superpowers/sdd/DES-NIXOS-plan/progress.md` in the worktree `.claude/worktrees/nixos-prod` (git-ignored: every
ruling and finding of the run, read it before ruling again). Work in that worktree, branch `nixos-prod-squash`
(= `origin/main` at `8399d3ae`; the old `nixos-prod` branch is its unsquashed history, never push it: commit
`d2b9657f` names the home backup server's address).

## Where things stand

- **On `main` and deployed to today's droplet** (`c2aba3b7`, `8399d3ae`, CI green): the NixOS host
  (`nixosConfigurations.sdcs-prod`, `infra/nixos/`), R1 (third-party images pinned), R2 (`LocalSettings.php` in git,
  secrets from `infra/.env`; the human signed in and edited the wiki), the alerts (`sourcedcs-notify`,
  `sourcedcs-health`, failed-unit messages, `.github/workflows/uptime.yml`), compose health checks, certbot's restart
  policy, nginx without `depends_on`, the deploy building the wiki image.
- **Rehearsed** on a laptop VM the size of the Lite 1 with today's prod data (spec §13, plan task 11, complete):
  install, CI-style switch, restore, reboot, sign-ins, wiki edit, alerts in the real Discord channel. The VM and its
  data are deleted. **Not rehearsed:** WireGuard + restic (human's ruling: set up on netcup after the move works).
- **netcup VPS Lite 1 ordered 2026-12-03**, not yet delivered ("no entries found" in the SCP). The 14-day consumer
  withdrawal right ends about **2026-12-17**: finish task 8 before then, so withdrawing stays possible. The droplet
  stays until the move is proven and a week longer.

## What the human sends when the server is up (then start task 7)

1. Debian (13, or 12) reinstalled from the SCP with this key for root (Claude's key, `~/.ssh/sdcs_prod_claude`):
   `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAv1E8aTQa4ILRsfCIOMgBwfDMTekYRPNcy77XncP3vI`
2. The IPv4 address, the IPv6 /64 and its gateway (usually `fe80::1`), from the SCP's Network page. Public, they
   go in the repo.
3. The location (Nuremberg wanted: closest to the DCS server at Hetzner Falkenstein).

## Task 7: install (no downtime)

1. Put the IPv6 address (`<prefix>::1` or the one netcup names) into `infra/nixos/hosts/sdcs-prod/network.nix`
   (replaces `2001:db8::2`); `nix build .#nixosConfigurations.sdcs-prod.config.system.build.toplevel`; commit.
2. Install, never without BatchMode (the rehearsal's password-prompt spam: after kexec nixos-anywhere dropped the
   port and reached the laptop's own sshd):
   `SSH_ASKPASS= DISPLAY= nix run github:nix-community/nixos-anywhere -- --flake .#sdcs-prod --target-host root@<ipv4> -i ~/.ssh/sdcs_prod_claude --ssh-option BatchMode=yes`
3. Check: `ssh deploy@<ipv4>` with sudo works, `ssh root@<ipv4>` is refused, no failed units, zram + swapfile,
   three timers (`sourcedcs-backup`, `sourcedcs-health`, `sourcedcs-docker-prune`), `ping -6` from outside answers.
4. The human sets root's console password: `ssh -t deploy@<ipv4> sudo passwd root` (password manager only).
5. Host key: `ssh-keyscan -t ed25519 <ipv4>`, compared by the human with the netcup console's, into
   `infra/nixos/hosts/sdcs-prod/ssh_host_ed25519_key.pub`. **Commit it, but do not push it to `main` before task 8
   step 8**: with the key on `main`, `infra-nixos.yml`'s switch job runs against the `production` secret `HOST`,
   which still names the droplet, and fails on the key mismatch for every NixOS change until the secrets move.
   Push it together with the secrets swap.
6. The human writes the webhook file: `ssh -t deploy@<ipv4> 'sudo install -m 600 /dev/stdin /var/lib/sourcedcs-notify/webhook'`
   (paste, Enter, Ctrl-D); then `sudo sourcedcs-notify "test"` posts one message.
7. Steps 5-6 of the plan (WireGuard, restic, backup proof) move after task 8 (human's ruling).

## Task 8: the move (plan task 8, ~30-45 min downtime)

Follow the plan's steps; what the rehearsal added:
- A day before: DNS TTL of the six A records (and new AAAA) to 300 s at name.com. `olympus.sourcedcs.page` stays.
- Prepare: clone to `/opt/sourcedcs` as deploy; the human copies `infra/.env` straight across
  (`ssh sdcs-prod cat /opt/sourcedcs/infra/.env | ssh deploy@<ipv4> 'umask 077; cat > /opt/sourcedcs/infra/.env'`).
  It already holds the R2 keys and correct `WIKI_DB_PASSWORD`. Never print or edit it.
- Copy the volumes (stopped) as the plan says, not dumps: a volume copy keeps MariaDB's healthcheck file in step.
  After a restore **from a dump** instead, run `infra/scripts/mariadb-healthcheck-reset.sh` or casdoor, the wiki and
  nginx's sign-in path stay down.
- Step 7's check through `/etc/hosts`: first the temporary `infra/docker-compose.override.yml` with `extra_hosts`
  (the plan has it), or every sign-in fails until DNS moves. Step 8 removes it.
- Step 8: DNS, then the `production` secrets (`HOST`, `USERNAME=deploy`, `SSH_KEY` from `~/.ssh/sdcs_ci_deploy`),
  then push the host key.
- Then WireGuard + restic (plan task 7 step 5): `wg genkey` on the server, the human adds the peer and an
  append-only REST user for `sdcs-prod` and writes `/var/lib/sourcedcs-backup/{wg-backup.conf,env}` (env:
  `RESTIC_REPOSITORY`, `RESTIC_PASSWORD`, `BACKUP_DB_PASSWORD` = the droplet's `/root/.sdcs-backup-db-password`,
  `HEALTHCHECK_URL`); `restic init`; first backup + restore check (task 8 step 9).

## Open items for the human (not blocking the install)

- Put the webhook URL in GitHub as `DISCORD_WEBHOOK_URL` (the outside check); healthchecks.io check for the
  backup (period 1 day, grace 2 h, alerts to the same channel).
- `ATLAS_API_KEY=<key> node infra/uptime/atlas-create.js --af 4`, the id into `infra/uptime/targets.json`.
- Rotate the backup REST server's credentials (printed in an earlier session).
- Delete `/root/LocalSettings.pre-r2.php` on the droplet after 2026-12-10, and `/root/.sdcs-backup-db-password`
  after the backup runs on netcup.
- Laptop: `sudo sysctl -w net.ipv4.ip_unprivileged_port_start=1024` (or a reboot), `ssh-keygen -R '[127.0.0.1]:2222'`.

## Rules that hold

- Never edit or print `infra/.env`; the human copies it. Read the droplet freely, ask before changing it.
- No WireGuard value and no home-network address in the repo or the chat: files on the server only.
- Never push the `nixos-prod` branch; push only `nixos-prod-squash` (or a branch cut from `origin/main`).
- Push and merge only when the human says so; `nice -n 19` on test runs.
