# infra RUNBOOK

## Rotating the MapTiler key

crc-desktop ships with no MapTiler key. After login it asks crc-sync (`GET /api/client-config`, bearer token) and draws
its basemap with the key it gets back. The key is `CRCSYNC_MAPTILER_CLIENT_KEY`, else `CRCSYNC_MAPTILER_KEY` (one key is
enough; neither is a terrain key any more: terrain and contours come from the DCS cache, "Building the terrain cache"
below). Nothing is cached on the client: it is fetched again at every login. A refused, exhausted or missing key no longer
blanks the map: the client falls back to keyless OpenFreeMap with a grey FALLBACK BASEMAP note, and labels are drawn with
bundled glyphs.

The key that older crc-desktop releases shipped is in git history, so it is public. Only revoking it at MapTiler retires it.

1. In the MapTiler account, create a new key. Optionally restrict it, remembering the client loads from `http://localhost:<port>`
   (an origin allow-list that excludes localhost sends every client to the fallback basemap).
2. Set `CRCSYNC_MAPTILER_CLIENT_KEY` (and/or `CRCSYNC_MAPTILER_KEY`) in `infra/.env` on the server. Never commit it.
3. Deploy crc-sync by re-running the **Deploy** workflow (Actions, "Deploy", Run workflow on `main`; the human approves the
   `production` environment). Do not run `docker compose pull crc-sync && docker compose up -d` by hand: that pulls whatever
   `:latest` is and bypasses the wire protocol gate. Connected clients pick the new key up at their next login (restart or re-login).
4. Check: log in with a crc-desktop of this release; the MapTiler basemap draws (no FALLBACK BASEMAP note).
5. **Delete the old key in MapTiler.** Until then it still works, and it is public.

Every crc-desktop older than this change keeps the old key built in, so it loses its basemap and contours the moment step 5
is done. VERSION refuses those clients once the protocol is bumped anyway. A crc-desktop older than the DCS terrain change
(ADR 0133) still asks MapTiler for contours until it is updated.

## Building the terrain cache (crc-sync ADR 0133)

**Shipped caches:** `crc-sync/data/terrain/<Theater>-<n>m.terrain.gz` is baked into the image (Syria at 500 m, built
2026-10-22 against DCS 2.9.30.28536, validated: S-ARCH-89). crc-sync reads a cache in the state volume first and the
shipped one otherwise, so a deploy needs no build for a shipped theater. To ship a new or rebuilt map: build it (below),
`gzip -9 -c Syria-500m.terrain > crc-sync/data/terrain/Syria-500m.terrain.gz`, commit, deploy; then delete any older
copy of that theater in the volume's `terrain-cache/`, or it keeps winning.

crc-sync's radar masking, and crc-desktop's contours and debug line of sight, read a height grid of the whole map built
from DCS itself. **Only a human runs the build**, at a time the DCS server may be loaded: every request is a
`CustomService.Eval` on the sim thread. A mission on that theater must be running (the command checks it and refuses
another map; a mission change mid-build stops it).

```bash
cd <repo>/infra
docker compose exec crc-sync npm run terrain:build -- --theater Syria --extent -320000,300000,-579986,579998
#   required: --extent xMin,xMax,zMin,zMax (the DCS map rectangle in metres, x north, z east; see "The extent" below)
#   optional: --spacing 500 (metres, default 500)  --chunk 4000 (samples per Eval, at least one row)
#             --pause 500 (ms between Evals)        --out <dir> (default CRCSYNC_TERRAIN_CACHE_DIR)
#             --dry-run (plan only)                 --max-chunks <n> (stop cleanly after n Evals)
```

**Try it first.** `--dry-run` sends one small Eval (the theater check and the four map corners, no heights), prints the
grid, the number of Evals, the file size and the time the pauses alone take, and writes nothing. Then
`--max-chunks 3` asks three rows and stops: read the "ms in DCS per Eval" it prints before the full run. It leaves a
`.partial` and `.progress.json` that the full command resumes; build the probe with `--out /tmp/terrain-probe` if you would
rather throw it away.

- **Where it lands:** `/app/state/terrain-cache/Syria-500m.terrain` on the `crc-sync-state` volume
  (`CRCSYNC_TERRAIN_CACHE_DIR` is already that in the stack). While it runs, `Syria-500m.terrain.partial` and
  `.progress.json` sit beside it. Or build locally (`cd crc-sync && npm run terrain:build -- --theater Syria --extent ...` with
  `CRCSYNC_DCS_GRPC_HOST` set) and `docker compose cp Syria-500m.terrain crc-sync:/app/state/terrain-cache/` (owned by `node`).
- **Interrupted?** Run the same command again: it continues from the next row. To start over, delete the `.partial` and
  `.progress.json` files; to rebuild a finished file, delete it first.
- **How long:** Syria at 500 m is 1,319 rows × 2,397 columns, 6.3 MB, one row per Eval: roughly 13–20 minutes at
  `--pause 500`. The command prints the round trip, the time inside DCS and an ETA after every chunk. **Watch the first
  lines:** if "ms in DCS per Eval" is above ~10 ms with players on, raise `--pause` (e.g. 1500) or build when the server is
  empty. At 1 km: a few minutes.
- **Then** restart the mission (or crc-sync). crc-sync reads the file at every mission load and logs `terrain cache
  loaded`; `GET /api/terrain/status` (bearer token) says what is loaded or why not. Clients pick it up at their next
  `theater` message. Without a file for the theater: logged once, no masking, no contours.
- **Pick the spacing:** `docker compose exec crc-sync npm run terrain:validate -- --theater Syria --extent ...` (optional `--spacings
  1000,500,250 --pairs 200 --seed 1 --pause 500`) compares grid line of sight with DCS `land.isVisible`. If 500 m is clearly
  worse than 250 m, build `--spacing 250` (25 MB, ~45–60 min); the server takes the finest file present.
- **The extent** (ADR 0170). The tools no longer read it from a file: pass `--extent`, or they exit 2 before they
  contact DCS. Work it out locally from pydcs, `dcs/terrain/<map>/<map>.py`,
  `bounds = mapping.Rectangle(top, left, bottom, right)`: xMin = bottom, xMax = top, zMin = left, zMax = right. Then
  push the same values to the theater's SOT record (`terrainExtent`), so the record says what the cache was built for.
  A put replaces the whole record, so read it first and send it back whole with the extent in it:
  ```bash
  cd /opt/sourcedcs/infra
  docker compose exec sot sh -c 'wget -qO- --header "Authorization: Bearer $SOT_KEY_ADMIN" http://127.0.0.1:3100/v1/theaters/all'
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts theaters all \
    '{"op":"put","key":"Syria","record":{"utcOffsetHours":3,"transitionAltFt":10000,"tm":{"lon0":39,"fe":282801,"fn":-3879866,"k0":0.9996},"terrainExtent":{"xMin":-320000,"xMax":300000,"zMin":-579986,"zMax":579998}}}'
  ```
  The import gave Syria and Caucasus their extents; the other theaters have none yet.
- **Cleanup:** the old MapTiler tiles on the volume are never read again:
  `docker compose exec crc-sync rm -rf /app/state/terrain-cache/10`.
- No wire protocol change; nothing to set in `infra/.env`.

## perf: domain, certificate and first deploy

perf (the F-16 TOLD calculator, `perf/`) is served at `https://${PERF_DOMAIN}/f16/` by the `perf` container behind
the `PERF_DOMAIN` vhost. **Order matters:** nginx refuses its whole config when a certificate it names is missing,
or when `PERF_DOMAIN` is empty (`server_name ;`), and then every site is down. So, for a new domain:

1. DNS: an A record for the domain to the server.
2. Certificate, on the server (nginx's default port-80 server already answers ACME challenges for any host):
   ```bash
   docker exec certbot certbot certonly --webroot -w /var/www/certbot -d perf.sourcedcs.page \
     --non-interactive --agree-tos --keep-until-expiring
   ```
   The `certbot` container renews it with the others; nginx reloads certificates every 12 h.
3. `PERF_DOMAIN=perf.sourcedcs.page` in the server's `infra/.env`.
4. Only then merge the change that adds the vhost. Its deploy (`perf-docker.yml` → `deploy.yml`) pushes the image
   first, then pulls it, so the first `docker compose up -d` finds `perf:latest`.

Done for `perf.sourcedcs.page` on 12 Nov 2026 (steps 1 to 3).

## sot: first deploy

The SOT (`sot/`, ADR 0167) runs as `sot` with its database `sot-postgres`, inside the stack only (no port, no nginx
vhost). **Deploy pulls `sot` anonymously from GHCR**, so its package must be public, and the image must exist before
the first deploy that names it. Order:

1. Push and deploy phases 0 and 1 first (nothing in them pulls `sot`).
2. Merge phase 2 and watch its first `sot-docker.yml` run ("Build and Push sot Docker Image") push
   `ghcr.io/niknam3/sourcedcs/sot`. That run also triggers Deploy.
3. Before relying on that Deploy, check the package is public:
   ```bash
   curl -s "https://ghcr.io/token?scope=repository:niknam3/sourcedcs/sot:pull"
   ```
   A public package answers `{"token":"..."}`; a private one answers `DENIED`. A new GHCR package starts private:
   on GitHub, the package's page (Packages, `sourcedcs/sot`), **Package settings**, **Change visibility**, Public.
4. The three `infra/.env` keys are already set on the server: `SOT_DB_PASSWORD`, `SOT_KEY_CRC_SYNC`,
   `SOT_KEY_SOURCEDCS_WEB`.

**What failure looks like:** while the package is private (or the image was never pushed), every Deploy goes red at
`docker compose pull` (`denied` or `manifest unknown` for `sot`), and that blocks the other services' deploys too.
The fix is step 3 (or a successful `sot-docker.yml` run), then re-run the Deploy workflow.

## sot: health, logs, restart, database password

- Health (`/healthz` is `503 DB_UNAVAILABLE` while sot-postgres is down; compose runs the same probe every 30 s):
  ```bash
  docker exec sot wget -qO- localhost:3100/healthz
  docker inspect --format '{{.State.Health.Status}}' sot
  ```
- Logs: `docker logs --tail 200 sot` (and `docker logs --tail 200 sot-postgres`). A start-up error is one line, then
  exit 1; `restart: unless-stopped` retries.
- Memory: `mem_limit: 160m`, V8 old space 64 MB (ADR 0168). Idle RSS with Postgres and the DCS link is about
  98 MB; `docker stats --no-stream sot` shows it. An OOM kill shows as `OOMKilled: true` in `docker inspect sot`.
- Restart: `cd infra && docker compose restart sot`. Nothing depends on it being healthy, so a restart never blocks
  another service.
- **The database password is set once.** Postgres reads `SOT_DB_PASSWORD` only when it first creates the
  `sot-pgdata` volume. To change it later, change the role first, then `infra/.env`, then recreate `sot`:
  ```bash
  docker exec -it sot-postgres psql -U sot -d sot -c "ALTER ROLE sot PASSWORD 'the-new-password'"
  # the human edits SOT_DB_PASSWORD in infra/.env
  cd infra && docker compose up -d sot
  ```
  Changing only `infra/.env` leaves the old password in the database, and `sot` then exits 1 on every start.

## sot: backup and restore

The `sot-backup` service (`infra/sot-backup/backup.sh`, ADR 0169 §6) dumps the SOT database every
day at 03:00 UTC with `pg_dump -Fc` and keeps 14 days. Off-box copies are still to come: today the dumps live only on
the server, next to the database.

- **Where:** `/opt/sourcedcs/backups/sot/sot-YYYY-MM-DD.dump` (compose's `../backups/sot`, relative to `infra/`).
  Docker creates the folder on the first start of `sot-backup`.
- **Check the last one:**
  ```bash
  ls -lt /opt/sourcedcs/backups/sot | head -3
  docker logs --tail 20 sot-backup          # "wrote sot-....dump" or "dump failed: <reason>"
  docker exec sot-backup pg_restore -l /dumps/sot-YYYY-MM-DD.dump | head   # the dump reads back
  ```
  A failed dump logs one line and the next try is the next night; no dump is removed until a dump succeeds. Use
  `sudo ls` if the folder is not readable to you.
- **Restore** (a human, on the server):
  ```bash
  sudo /opt/sourcedcs/infra/scripts/sot-restore.sh /opt/sourcedcs/backups/sot/sot-YYYY-MM-DD.dump
  ```
  The dumps are `0600` and owned by root (they hold user data), hence `sudo` unless you are root.
  It stops `sot`, drops every `sot_*` schema, restores the dump (`pg_restore --clean --if-exists`) and writes a new
  epoch, all in one transaction, then starts `sot` again (also when the restore fails, which then changes nothing). The
  new epoch makes every client resync every topic (ADR 0167 §2): a restored database reuses seqs a client may already
  have seen. It prints the epoch before and after; they must differ. `sot` then applies any migration newer than the
  dump on its start.
- **A restore is SOT downtime: never recreate crc-sync during it.** A crc-sync started while the SOT is down has no
  frequencies (no radios, the SFA Bay closed) until the SOT answers; a running one keeps its last answer ("Moving the
  frequencies", ADR 0171). Prefer a time with no mission on.
- `sot-backup` uses the same pinned postgres image as `sot-postgres` (`postgres:17.x-alpine@sha256:…`, DES-NIXOS R1):
  never in the deploy's pull. A new version is a commit changing both `image:` lines, then
  `docker compose pull sot-backup sot-postgres`.

## Approving a deploy (since 2026-12-05)

Every deploy to the server waits for the human: the `production` environment has a required reviewer, so a
`deploy.yml` run on `main` and an `infra-nixos.yml` switch sit at "Waiting" after their build. Merging to `main` is
safe at any time; production moves only when someone approves.

- **Approve:** the run's page on GitHub, "Review deployments", tick `production`, "Approve and deploy". Or from a
  shell: `gh api -X POST repos/NikNam3/sourcedcs/actions/runs/<run id>/pending_deployments -F 'environment_ids[]=14493090484' -f state=approved -f comment=ok`
  (`gh run list --workflow deploy.yml` lists the waiting ones).
- **Several waiting:** approve the newest Deploy and reject the older ones. A Deploy pulls the newest published
  images whichever commit started it, so the newest run carries every merge before it. Deploy and the NixOS switch
  share one concurrency group: GitHub keeps one waiting run per group and cancels an older pending one, so after a
  burst check that the run you want is still there, and start Deploy by hand (`gh workflow run deploy.yml --ref main`)
  if not.
- **Nothing to deploy for days** is fine; production just stays where it is. A NixOS switch that restarts Docker
  (`docker.nix`, a nixpkgs update) is approved when nobody is flying.
- **Removing the gate:** Settings → Environments → `production` → Required reviewers.

## Wire protocol and the deploy gate (crc-sync ADR 0103)

crc-sync and crc-desktop each compile in a wire protocol number (`crc-sync/src/wire-protocol.js`, `crc-desktop/app/public/js/wire-protocol.js`).
A client whose number differs from the server's is refused with an "Update required" overlay (close code 4426); it does not reconnect on its own.
The per-frame `version: 1` is unrelated and stays 1.

- **Bump rule.** Any lane that changes the wire runs `cd crc-sync && npm run wire:record`. `crc-sync/tests/wire-protocol.test.mjs` fails
  until it has (message types, EFSP op kinds, top-level frame keys). The script bumps both copies by one only if the last
  `crc-desktop-v*` tag already shipped the current number; a number already ahead of the release is shared by every change until the
  next release, and running the script twice never bumps twice. A tag with no `wire-protocol.js` is protocol 1. A change the scan cannot see
  (a value's meaning) is bumped by hand with `npm run wire:record -- --bump`. A crc-desktop parity test fails if only one copy moved.
- **Release order.** Merge to `main`, tag `crc-desktop-vX.Y.Z` from `main` (the release uploads the installers, then dispatches the crc-sync
  image, which deploys). Between the upload and the crc-sync deploy, updated clients see "the server must be updated first" for a few minutes.
- **The gate** (`.github/scripts/protocol-gate.sh`, the "Wire protocol gate" step of `deploy.yml`, main only; its decision table is
  `infra/tests/protocol-gate.test.js`, run by `infra nginx check`). It resolves the crc-sync image to a **digest** (`sha-<short>` of the
  commit when a crc-sync build triggered the deploy, otherwise the current `:latest`), reads that image's `org.sourcedcs.wire-protocol`
  label (stamped by `crc-sync-docker.yml`, digest also in that run's summary) and compares it with the protocol in the **newest**
  published release (`https://sourcedcs.page/api/releases/latest`, newest of the win and linux versions, then
  `git show crc-desktop-v<version>:...`). The SSH step then deploys that same digest (`CRC_SYNC_IMAGE`), never a moving tag. When they differ
  the step reports an error: **"crc-sync speaks protocol N, the published CRC vX speaks M: publish a crc-desktop release first (tag
  crc-desktop-vX.Y.Z from main) or revert the wire change."** It holds only crc-sync: the `git pull`, the other images and the rest of the stack
  still deploy, and the running crc-sync is left alone. **It fails closed**: an unreadable releases API, a newest published version with no tag
  in the repo, a tag whose `wire-protocol.js` has no readable number, or an image with no label (built before the label existed) all hold
  crc-sync, with the reason in the error. Fix the cause and re-run Deploy; `skip_protocol_gate` is the override.
- **Never recreate crc-sync by hand.** A bare `docker compose up -d` on the server (without `CRC_SYNC_IMAGE`) resolves crc-sync back to `:latest`
  and recreates it from that, past the gate. Re-run the Deploy workflow instead. If you must, run the gate first and export its image:
  `IMAGE_REPO=ghcr.io/niknam3/sourcedcs/crc-sync IMAGE_REF=latest bash .github/scripts/protocol-gate.sh` (from a checkout with all tags),
  continue only if it prints `hold=false`, then `CRC_SYNC_IMAGE=<the image= line> docker compose pull crc-sync && CRC_SYNC_IMAGE=<same> docker compose up -d crc-sync`.
- **A half-published release.** `crc-desktop-release.yml` fails a leg that builds no installer and has a `verify-published` job that turns the run red
  when the releases API does not list the tagged version for both win and linux. Re-run the failed leg (uploads are idempotent), or delete the tag.
  The gate judges by the newest published version, so a one-leg release does not hold crc-sync on the older one.
- **`skip_protocol_gate`.** A `workflow_dispatch` input on `deploy.yml`, for the human only, that recreates crc-sync despite a mismatch (every old
  client then sees "Update required" until it updates). Use it only knowingly.
- `crc-sync-docker.yml` runs both unit suites first; no image is built when one fails.
- Optional `CRCSYNC_DOWNLOAD_URL` (compose default `https://sourcedcs.page/download.html`) is the link the refusal frame carries.
- Clients installed before the handshake send no protocol: they are refused and keep reconnecting every 2 s with the topbar showing
  disconnected, until electron-updater installs the new release on their next launch. This is a one-time, accepted cost.

## Sim time from the SOT (ADR 0168): before the deploy

crc-sync now gets the mission time, the theater and the mission identity from the SOT only. This is wire protocol 9
(the last release shipped 8).

- **The sot service needs `SOT_DCS_GRPC_HOST`.** Compose sets it from the root `CRCSYNC_DCS_GRPC_HOST`, so there is
  nothing to add to `infra/.env`. Unset, sot stops at start-up with one line naming it. Compose also gives crc-sync
  `CRCSYNC_SOT_URL=http://sot:3100` and `SOT_KEY_CRC_SYNC`.
- **Release order.**
  1. Phases 0-2 of SSOT are pushed and deployed first (`docs/wip/SSOT-HANDOFF.md`, "Push order"), and the `sot`
     package is public ("sot: first deploy" above).
  2. Merge phase 3 to `main`. The Deploy runs; the wire protocol gate holds crc-sync (protocol 9 against the
     release's 8). The rest deploys, the new sot included.
  3. Tag `crc-desktop-vX.Y.Z` from `main`. The release dispatches the crc-sync image, and the gate lets it through.
     With phase 4 ready, merge and deploy it first and tag once, after it (the next section).
- **Prod's `state/mission-session.json` is version 1.** The new crc-sync keeps its `seq`, adopts the SOT's first
  answer with no roll and no Board reset, and rewrites the file as version 2. Nothing to delete.
- **Check after the deploy:** `docker logs --tail 200 sot` shows no start-up error, and the topbar clock in crc-desktop
  is not `WALL`. If crc-sync came up before the SOT's first `OK`, it has no theater until that answer, with no
  fallback: no indicated altitude on any contact, airspace entry alerts quiet, every ICAO `null` (so the LTAG field and
  approach radars, selected by ICAO, give their Positions no coverage), no terrain masking, no theater-scoped airspace.
  It all fills in when the SOT answers; `docker logs crc-sync | grep "mission init"` shows the theater it got. Once a
  theater is known, an SOT outage keeps it in memory (a crc-sync restart during the outage does not).
- **The `WALL` reasons** (the topbar clock's title):
  - "source of truth not configured" (`NOT_CONFIGURED`): crc-sync has no `CRCSYNC_SOT_URL` or key;
  - "source of truth unreachable" (`UNREACHABLE`): sot is down;
  - "source of truth refused the key" (`UNAUTHORIZED`): `SOT_KEY_CRC_SYNC` differs between crc-sync and sot;
  - "not allowed by the source of truth" (`FORBIDDEN`): sot refused crc-sync this item;
  - "source of truth has no sim time" (`UNKNOWN_ITEM`): the sot image has no `sim` domain (an older image);
  - "bad answer from the source of truth" (`BAD_RESPONSE`): sot's answer did not parse or had the wrong shape;
  - "DCS not connected" (`NO_DCS`): sot cannot reach DCS;
  - "no mission time from DCS yet" (`NO_SAMPLE`), "no theater data in the source of truth" (`UNKNOWN_THEATER`: since ADR 0170 the
    SOT's `theaters` domain has no record for the theater, usually because the import has not run).

## Flight plans and bookings in the SOT (ADR 0169): before the deploy

DD1801 plans and airspace bookings now live in the SOT. sourcedcs-web reads and writes them there, and crc-sync
follows them. The `efsp-airspace-calendar` frame changed, but `WIRE_PROTOCOL` stays 9: phase 3 already moved it past
the released 8, so **one crc-desktop release covers phases 3 and 4**.

- **Nothing to add to `infra/.env`.** Compose gives `main-website` `SOURCEDCS_SOT_URL=http://sot:3100` and
  `SOT_KEY_SOURCEDCS_WEB` (already set on the server). `FLIGHT_PLAN_SERVICE_TOKEN` is no longer read by anything; the
  human may delete it from `infra/.env`. `AIRSPACE_SERVICE_TOKEN` stays (the web's call to crc-sync's registry).
- **Release order.**
  1. Phases 0-3 are pushed and deployed first ("Sim time from the SOT" above, without its release step).
  2. Merge phase 4 to `main`. The new sot (two domains, empty) and sourcedcs-web deploy, and `sot-backup` starts.
     The gate still holds crc-sync (protocol 9 against the release's 8). The old crc-sync then finds no plans and no
     bookings: the web routes it called are gone. It fails closed (an empty list), and prod has nothing live anyway.
  3. Tag `crc-desktop-vX.Y.Z` from `main`. The release dispatches the crc-sync image, and the gate lets it through.
- **The old files can be deleted.** Nothing reads `data/fpl1801.json` (prod: 0 plans) or the `airspace` entries of
  `data/bookings.json` (prod: 2, both ended) any more; no data was moved. Leaving them is harmless. To delete them,
  stop the web first, since it keeps `bookings.json` in memory and writes it back:
  ```bash
  cd /opt/sourcedcs/infra
  docker compose stop main-website
  docker compose run --rm --no-deps main-website node -e "const fs=require('fs'),f='/app/data/bookings.json';
    const b=JSON.parse(fs.readFileSync(f,'utf8'));
    fs.writeFileSync(f,JSON.stringify(b.filter((x)=>x.resourceType!=='airspace'),null,2));
    fs.rmSync('/app/data/fpl1801.json',{force:true});"
  docker compose start main-website
  ```
  The 7 legacy ranges and their 11 bookings stay: they are read-only history.
- **Check after the deploy:**
  - `docker logs --tail 50 main-website` has no `[sot] no source of truth configured` line;
  - the booking page lists the controller and range bookings with no "source of truth unreachable" note, and a new
    airspace booking stays on it after a reload (it is in the SOT);
  - the DD1801 page shows no plans and no "unavailable" error;
  - after the release, a booking appears on the airspace card in crc-desktop with no "as of" and no
    "BOOKINGS UNAVAILABLE".
- **`/opt/sourcedcs/backups/`** is created by Docker on `sot-backup`'s first start, owned by root. It is in
  `.gitignore`, so `git pull` ignores it; never run `git clean -x` there ("sot: backup and restore" above).

## Shared data in the SOT (ADR 0170): before the deploy

Theaters, airfields, weapons and units (SAM systems) now live only in the SOT. The sim reads its UTC offsets there,
crc-sync reads theaters and airfields at start and at every mission load, and atobrief answers `/refdata/v1/...` from
the SOT. `refdata/` stays in the repo, read by nothing but the one-shot import below, until the human deletes it in a
later step. No wire change: `WIRE_PROTOCOL` stays 9.

- **Two new keys in `infra/.env`** (the human sets them, e.g. `openssl rand -hex 32` each):
  - `SOT_KEY_ADMIN`: app `admin`, the human. Compose passes it to `sot` only. The import and every hand change use it.
  - `SOT_KEY_ATOBRIEF`: atobrief's key, passed to `sot` and `atobrief`. Unset, atobrief starts and its `/refdata/v1`
    paths answer 503.
  Set them before the deploy. If they are set after it, recreate only those two: `docker compose up -d sot atobrief`
  (never a bare `docker compose up -d`: it recreates crc-sync past the gate).
- **Release order.**
  1. Phases 0-4 are pushed and deployed first ("Flight plans and bookings in the SOT" above, without its release step).
  2. The two keys are set.
  3. Merge phase 5 step 1 to `main` and push. sot (four empty domains) and atobrief deploy; the gate still holds
     crc-sync if the release is not out yet. Until the import, `sim.time` answers `UNKNOWN_THEATER` and atobrief's
     SAM table and loadout codes answer 503 (the SOT answers OK with no records, and atobrief treats an empty SAM or
     loadout-code table as unavailable).
  4. Run the import and check `theaters/all` (next two items).
  5. Then tag `crc-desktop-vX.Y.Z` from `main` (one release for phases 3 to 5). crc-sync deploys and reads the
     theaters at start.
  If crc-sync is already running the new image when the import runs (the release went out first), restart the
  mission or `docker compose restart crc-sync` afterwards: it reads at start and at mission load only.
- **The import** (once, on the server):
  ```bash
  cd /opt/sourcedcs/infra
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-reference.ts /refdata
  ```
  It prints one count per item: `theaters.all 14`, `airfields.all 794`, `weapons.codes 47`, `weapons.dcs-names 44`,
  `weapons.all 1265`, `units.all 9`. It sends one record at a time. Exit 2 means an item
  already held records and nothing was sent: the import runs only into empty domains, so fix a value with `send.ts`
  instead. Exit 1 names the first refused record (`<item> <key>: <status> <error>`); the records before it stay. Fix
  the cause, then finish with `--resume`:
  ```bash
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-reference.ts --resume /refdata
  ```
  `--resume` keeps every stored record that equals the file's record for its key and puts the rest. A stored record
  that differs from the file (or is not in it) is exit 2, naming the key, and nothing is sent: delete or correct it
  with `send.ts` first.
- **Check `theaters/all` before the readers deploy:**
  ```bash
  docker compose exec sot node -e "fetch('http://127.0.0.1:3100/v1/theaters/all',{headers:{authorization:'Bearer '+process.env.SOT_KEY_ADMIN}}).then(r=>r.json()).then(a=>console.log(a.state,a.value.length,JSON.stringify(a.value.find(t=>t.key==='Syria'))))"
  ```
  Expect `OK 14` and Syria's record with `"transitionAltFt":10000`. `OK 0` means the import has not run.
- **Sending a change by hand.** One record at a time, as app `admin`; your name goes into the audit row:
  ```bash
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts <domain> <item> '<json body>'
  # the body is {"op":"put","key":"<key>","record":{...}} (the whole record) or {"op":"delete","key":"<key>"}
  ```
  It prints `seq <n>`, or the refusal: `400 invalid body: <field>` (a bad record), `404 <Thing> not found` (no such
  key), `409 <reason>` (a cross-record rule, e.g. deleting a theater that airfields still name). A put replaces the
  whole record, so read the item first (the `fetch` above, or `wget -qO- --header "Authorization: Bearer
  $SOT_KEY_ADMIN" ...` inside `sh -c`). Keys: theaters `Syria`; airfields `<theater>/<dcsId>`; weapons `all` by
  CLSID, `codes` by loadout code, `dcs-names` by DCS weapon name; units `SAM/<shortName>`.
  - Where a change lands: the sim at once; atobrief within 30 s (it keeps a fresh table that long); crc-sync at the
    next mission load or restart.
- **Check after the deploy:**
  - `docker logs crc-sync 2>&1 | grep -E "no theater data|no airfield data"` finds nothing after the import. `no
    theater data for <theater>` means the SOT answered but holds no record for the loaded map (one line per map name):
    send that theater's record with `send.ts`;
  - the APRT panel in crc-desktop shows LTAG with a TA of 10000;
  - `docker logs atobrief 2>&1 | grep "reference table"` says `available` twice, and
    `docker exec atobrief node -e "fetch('http://127.0.0.1:4000/refdata/v1/sam-systems.json').then(r=>r.json()).then(j=>console.log(j.systems.length))"`
    prints `9`. An old answer (the SOT unreachable since) carries an `X-SOT-As-Of` header.
- **Moved to crc-sync's config:** `config/aircraft-types.json` and `config/naval-types.json` (renamed from carrier
  types). Nothing to do. A `state/theaters.json` is no longer refused at start; prod has none.

## Moving the frequencies (ADR 0171): before the release

The station frequencies (every FREQUENCIES panel row, the SFA pool and the ATIS frequencies) now live only in the
SOT's `frequencies.all`, keyed `<owner>/<service>` (`LTAG/TWR`, `CVN-72/MRSHL`, `LTAG/SFA-1`, `LTAG/ATIS`). The new
crc-sync keeps none: it follows the SOT, and **it stops at start while `state/efsp-frequencies.json` exists**. The
facility files in the new image hold no `mhz` values. No new key: crc-sync sends with `SOT_KEY_CRC_SYNC`, the import
with `SOT_KEY_ADMIN`. `WIRE_PROTOCOL` stays 9.

Do this after the merge to `main` has deployed sot (the new domain, empty) and **before** the `crc-desktop-v*` tag:
the gate still holds the old crc-sync, which is the one whose files are copied. Ask the controllers not to change a
frequency from the first step until the release: the old crc-sync writes its state file on every change.

1. **Copy prod's three files out of the running (old) crc-sync** into a folder under `/opt/sourcedcs/backups`, which
   survives a reboot (`/tmp` does not). The facility file must be the old container's: the new image's has no SFA
   values.
   ```bash
   cd /opt/sourcedcs/infra
   MOVE=/opt/sourcedcs/backups/freq-move-$(date -u +%Y%m%dT%H%M%SZ)   # in a new shell, set it again to the folder this made (ls /opt/sourcedcs/backups)
   sudo install -d -o "$(id -u)" -g "$(id -g)" "$MOVE"
   docker compose cp crc-sync:/app/state/efsp-frequencies.json "$MOVE"/
   docker compose cp crc-sync:/app/state/apt-config.json "$MOVE"/
   docker compose cp crc-sync:/app/config/efsp-facility-incirlik.json "$MOVE"/
   ```
   **Keep `$MOVE`; never delete it.** It is the only copy of the old values, and of who set them when, outside the
   SOT: the import stamps every record as set now by `frequency-move` (the SOT's own `setAt`/`setBy`, ADR 0171), and
   the old setters are only here and in crc-sync's Mutation log (`state/efsp-mutations*.jsonl`).
2. **Copy them into the sot container and run the import:**
   ```bash
   docker compose exec sot mkdir -p /tmp/freq-move
   for f in efsp-frequencies.json apt-config.json efsp-facility-incirlik.json; do docker compose cp "$MOVE/$f" sot:/tmp/freq-move/; done
   docker compose exec -e SOT_ACTOR_NAME=frequency-move sot node tools/import-frequencies.ts \
     --efsp /tmp/freq-move/efsp-frequencies.json --apt /tmp/freq-move/apt-config.json \
     --facility /tmp/freq-move/efsp-facility-incirlik.json
   ```
   It prints `frequencies.all <n>` (19 with today's prod rows). Exit 2 sent nothing: a row the tool's mapping does not
   name (it lists every one; a new prod row needs a line in `PROD_ROWS` of `sot/tools/import-frequencies.ts`), or the
   item already holds records. Exit 1 names the first refused record (`frequencies.all <key>: <status> <error>`); the
   records before it stay. Fix the cause and finish with the same command plus `--resume`, which keeps every stored
   record whose `mhz` equals the files' and refuses (exit 2, naming the key) any other.
3. **Check `frequencies/all`:**
   ```bash
   docker compose exec sot node -e "fetch('http://127.0.0.1:3100/v1/frequencies/all',{headers:{authorization:'Bearer '+process.env.SOT_KEY_ADMIN}}).then(r=>r.json()).then(a=>{console.log(a.state,a.value.length);for(const f of a.value)console.log(f.key,f.record.mhz)})"
   ```
   Expect `OK` and one line per record, among them `LTAG/TWR`, `LTAG/GND`, `LTAG/SFA-1` to `LTAG/SFA-5`, `LTAG/ATIS`,
   `LTAA/CTR` (prod's `CENTER CTR LTFA`, a typo) and the five `CVN-72/...` rows, with the values the copied files
   hold.
4. **Compare, then delete the old state file.** First check that nobody changed a frequency or an ATIS frequency since
   step 1: both live files must equal the copies.
   ```bash
   docker compose exec -T crc-sync cat /app/state/efsp-frequencies.json | diff - "$MOVE"/efsp-frequencies.json && echo SAME
   docker compose exec -T crc-sync cat /app/state/apt-config.json | diff - "$MOVE"/apt-config.json && echo SAME
   ```
   Both must print `SAME`. On a difference the SOT holds the old value, and `--resume` refuses a record that differs
   from the files, so either:
   - send each changed record by hand (`send.ts`, "A change by hand" below: the row's `<owner>/<service>` and the new
     `mhz`; an ATIS change is `LTAG/ATIS` or `LTAG/ATIS-VHF`), then compare again after copying the live files to
     a new `$MOVE` folder (keep the first); or
   - empty the item (`send.ts frequencies all '{"op":"delete","key":"<key>"}'` for every key `frequencies/all`
     lists), copy the live files again (step 1, a new `$MOVE` folder; keep the first) and run the import again (steps
     2 and 3).
   An apt-config difference in the runway, info letter or weather only is harmless: those stay in `apt-config.json`.
   Then delete the file from the `crc-sync-state` volume:
   ```bash
   docker compose exec crc-sync rm /app/state/efsp-frequencies.json
   ```
   `state/apt-config.json` stays: its `freq` and `vhfFreq` are ignored by the new crc-sync with one warning per load,
   which is harmless.
5. **Then the release:** tag `crc-desktop-vX.Y.Z` from `main` ("Wire protocol and the deploy gate"). The new crc-sync
   reads the frequencies from the SOT at start.

- **If the new crc-sync stops at start** with `state file efsp-frequencies.json is no longer read`, the file came
  back (a controller changed a frequency on the old crc-sync after step 4) or step 4 was missed. Stop crc-sync first
  (it is `restart: unless-stopped`, so it keeps restarting otherwise) and compare the file with the step-1 copy:
  ```bash
  docker compose stop crc-sync
  VOL="$(docker volume ls -q | grep crc-sync-state)"
  docker run --rm -v "$VOL":/s alpine cat /s/efsp-frequencies.json | diff - "$MOVE"/efsp-frequencies.json && echo SAME
  ```
  A changed value goes to the SOT with `send.ts` (below). Then delete the file and start crc-sync again:
  ```bash
  docker run --rm -v "$VOL":/s alpine rm /s/efsp-frequencies.json
  docker compose start crc-sync
  ```
- **Never recreate crc-sync while the SOT is down.** crc-sync keeps the SOT's last answer in its own memory only, so
  one started during an SOT or Postgres outage comes up with no frequencies at all: every Position has no radio, the
  FREQUENCIES panel shows one grey FREQUENCIES UNAVAILABLE and the SFA Bay is closed (its Racks take no Strip) until
  the SOT answers. A running crc-sync rides an outage out on the kept answer (every row `OLD`). Wait for the SOT
  first ("sot: health, logs, restart").
- **Check after the release:** the FREQUENCIES panel shows each Facility's rows with the moved values and no grey
  FREQUENCIES UNAVAILABLE; AP's SFA Bay shows 232.1 to 236.1 (or prod's values); the APRT panel shows LTAG's two ATIS
  frequencies. `docker logs crc-sync 2>&1 | grep apt-config.json` shows the one ignored-ATIS warning.
- **A change by hand** (as app `admin`, skipping crc-sync's SFA rules: crc-sync logs a warning if a flight is on a
  changed SFA frequency):
  ```bash
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"LTAG/TWR","record":{"mhz":233.95}}'
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"delete","key":"LTAG/OPS"}'
  ```
  A record is `{ mhz }` only; the SOT adds who and when (`setAt` is always wall time). `400` names a value off the
  channel grid (ADR 0131 §4). crc-sync follows the change at once. A key whose owner no facility file lists
  (`frequencyOwners`) shows read-only under OTHER.
- **What only a hand change can do** (ADR 0171 §5, by design): delete a Position's own service (a key a facility
  file's `positionServices` names; the panel shows no REMOVE on it and crc-sync refuses the op, "change its frequency instead"). To retire one, take
  it out of the facility file first and release, then delete the record: a deleted service that a Position still
  names leaves that Position with no frequency for it. The ATIS records (`<ICAO>/ATIS`, `<ICAO>/ATIS-VHF`) are set in
  the APRT panel, which checks the VHF band; the FREQUENCIES panel only shows them. A hand put on `ATIS-VHF` skips that
  check (the ATIS loop then skips an out-of-band value with a warning).

## Moving the airspaces (ADR 0182): with the v2.6.0 release

The airspace definitions leave crc-sync's Board for the SOT's `airspaces.all`, and an airspace booking becomes a block with
a floor, a ceiling and callsigns. **The SOT, the website, crc-sync and crc-desktop go out together:** the old crc-sync
shows the new bookings without their block and keeps using its own copy of the areas. So do the steps below in one go, and tag the release right after them. No new key: the
import sends with `SOT_KEY_ADMIN`. The website no longer reads `AIRSPACE_SERVICE_TOKEN`.

Before the day, do steps 2 to 4 once as a rehearsal, against a test SOT and a copy of the Board file.

**Before the merge to `main` is deployed:**

1. **Write down the bookings still to come.** They do not move and are made again by hand in step 6.
   ```bash
   docker exec sot-postgres psql -U sot -d sot -c "select id, theater, airspace_id, altitude_ft, start_utc, end_utc, record->'bookedBy'->>'name' as booked_by from sot_bookings.airspace where end_utc > now() order by start_utc"
   ```
   After the deploy the same rows are in `sot_bookings.airspace_before_blocks`, which nothing reads or deletes.
2. **Copy the Board file out of the running (old) crc-sync.** Ask for no airspace edits from here on.
   ```bash
   cd /opt/sourcedcs/infra
   MOVE=/opt/sourcedcs/backups/airspace-move-$(date -u +%Y%m%dT%H%M%SZ)   # in a new shell, set it again to the folder this made
   sudo install -d -o "$(id -u)" -g "$(id -g)" "$MOVE"
   docker compose cp crc-sync:/app/state/efsp-board.json "$MOVE"/
   ```
   Keep `$MOVE`: it is the only copy of the old definitions.

**After the deploy** (sot and the website are new; the gate still holds the old crc-sync):

3. **Make the codes file and check it.**
   ```bash
   docker compose cp "$MOVE"/efsp-board.json sot:/tmp/efsp-board.json
   docker compose exec -T sot node tools/import-airspaces.ts --list --board /tmp/efsp-board.json > "$MOVE"/codes.json
   ```
   The file holds a code for every area. Edit it: a `"?"` needs one (2 to 16 characters, letters first, a dash before any
   digit: `MOAE`, `R-21`), and `null` leaves the area out. A code cannot be changed later. The screen shows what changes on the
   way: every limit that becomes a flight level, every using Facility or range that is dropped, every mission drawing.
   A value no record can hold is there too. It stops the import, so correct it in the copied Board file.
4. **Import.**
   ```bash
   docker compose cp "$MOVE"/codes.json sot:/tmp/codes.json
   docker compose exec -e SOT_ACTOR_NAME=airspace-move sot node tools/import-airspaces.ts --board /tmp/efsp-board.json --codes /tmp/codes.json
   ```
   It prints `airspaces.all <n>`. Exit 2 sent nothing and names everything to settle. Exit 1 names the first record the SOT
   refused; the ones before it stay. Fix the cause and run the same command with `--resume`.
5. **Check `airspaces/all`:**
   ```bash
   docker compose exec sot node -e "fetch('http://127.0.0.1:3100/v1/airspaces/all',{headers:{authorization:'Bearer '+process.env.SOT_KEY_ADMIN}}).then(r=>r.json()).then(a=>{console.log(a.state,a.value.length);for(const x of a.value)console.log(x.key,x.record.kind,JSON.stringify(x.record.floor),JSON.stringify(x.record.ceiling))})"
   ```
   Expect `OK` and one line per area of the codes file that is not `null`. Look at them on the website's airspace page too.
6. **Make the bookings of step 1 again** on the booking page. Each is then booked by whoever makes it.
7. **Then the release:** tag `crc-desktop-vX.Y.Z` from `main` ("Wire protocol and the deploy gate").

A change by hand, as app `admin` and through the same rules as the page (`expect` may name the version it was made on):
```bash
docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts airspaces all '{"op":"delete","key":"Syria/R-21"}'
```
`409 ... {"id":…}` names the booking in the way: while one runs, the area's type, limits and outline are fixed.

## Adding or removing a Facility, such as an airfield (crc-sync ADR 0172)

A Facility is one `efsp-facility-<name>.json` file. No client release is needed: crc-desktop reads the Facilities,
their Positions, roles and topology from the snapshot.

- **Adding.** Put the file in the facility directory (`CRCSYNC_EFSP_FACILITY_DIR`, default `state/`, the
  `crc-sync-state` volume) and run `docker compose restart crc-sync` (it keeps the container, so it is not the
  recreate the Deploy workflow owns). Its id is the file's `facility` key: upper-case letters, digits and
  underscores, a letter first (`KONYA`, `CARRIER2`); an empty or other id stops start-up, with the file and the
  reason in the log (`FACILITY_ID`, `crc-sync/src/efsp/facility-schema.js`). Every Position needs a
  `positionRoles` entry. A Facility that exists only on the server uses a `displayOrder` of 100 or more, so a later
  shipped file cannot take its number (two files with one `displayOrder` stop start-up).
- **The topology keys**, Position ids of another Facility, each keyed by one of the file's own Positions:
  - `departureHandoff`: where a departure goes when it leaves (`{ "AP": "CTR" }`). A field with no AP names its LC
    (`{ "XX_LC": "CTR" }`): LC's DEPARTED press then hands the departure straight to CTR, and is inhibited while CTR is
    not staffed or covered. With a degraded track the press is inhibited too (the HANDOFF needs a note, which the press
    has none of): hand the departure verbally and drop the Strip (a known limit).
  - `arrivalFrom`: who may hand this Position an arrival (`{ "AP": ["CTR"] }`). Without it, CTR cannot hand the field
    an arrival (`NOT_IN_TOPOLOGY`). A handoff goes to whose airspace the aircraft enters next, either way (FAA 7110.65
    ¶5-4-5): CENTER's own `arrivalFrom.CTR` lists the APs that hand arrivals back to CTR (shipped `["AP"]`).
  - `tofiPartners`: TOFI counterparts, of a role TOFI pairs with.
  - `consolidation` (existing) may now name another Facility's Position: it is offered the hat.
  The other Facility's file needs no change for a departure, or for an arrival from CTR. A Position that receives an
  arrival names its senders in its own `arrivalFrom`, though: a new AP handing arrivals to CV_MARSHAL needs CARRIER's
  `arrivalFrom` to name it, and every new approach Position that hands arrivals back to CTR is added to CENTER's
  `arrivalFrom.CTR` list. CARRIER and CENTER are shipped files, so that means a shipped change, or a `state/` copy, and
  a copy replaces the shipped file whole: it no longer follows the shipped file's updates, and each release's changes
  to it are yours to carry over. A name no loaded file has stops start-up, with the file and the reason in the log.
  So does an entry that would offer a Strip to a Position that takes no HANDOFF (a tower: LC, GC, CD) while it has a
  Bay the Strip would settle in, such as `arrivalFrom` naming CTR for a field's LC (`src/efsp/topology-grants.js`).
- **Ids in a new file.** Prefix its Position ids, its Bay ids and pick its scope letters for it (`KY_LC`, `ky-lc-queue`):
  a Position id or a Bay id in two files stops start-up naming both files, and a Bay id may not end `-search` or `-with`
  (the client's own pseudo-Bays end so). Scope letters may repeat across Facilities (a known limit), so pick ones the
  other Facilities do not use.
- **Racks.** The Racks of a Bay a controller creates a Strip in must be named `main` for now: the client sends
  `rackId: 'main'` (deferred).
- **The jurisdiction fallback.** `efsp-airspaces.json` names, at its top level, the Facility whose airspace is everything
  no jurisdiction area covers: `"fallbackFacility": "CENTER"` (shipped). Its Positions of role `CTR` own it; `null` makes
  it nobody's (control then waits at the boundary). The key is required: a missing or malformed value, a Facility no file
  has, `RANGES`, or a Facility with no `CTR` Position stops start-up, with the file and the key in the log. A
  `state/efsp-airspaces.json` copy replaces the shipped list whole, so it needs the key too (prod has no copy).
- **Removing.** crc-sync reads the shipped files in `config/` and the facility directory together. A directory copy
  replaces only the shipped file of the same name.
  - A Facility whose file is only in the facility directory: delete the file and run `docker compose restart
    crc-sync`. The Facility is gone.
  - Deleting a directory copy of a shipped file does not remove that Facility: the shipped file comes back.
  - A shipped Facility (TACTICAL, for example) goes only with a release that removes its file from `config/`. The
    names in other files that point at it go in the same release or earlier, since a name with no Position stops
    start-up. For TACTICAL that is CENTER's `tofiPartners` (TAC_C2 and GCI).
- A facility-directory copy of a shipped file replaces it whole (ADR 0048). A copy made before slice 4 has none of the
  three keys: it starts, but loses the shipped topology (for INCIRLIK, AP's departures and arrivals with CTR). Add the
  keys to it or delete it.

## Adding a carrier, or a second tactical Facility (DES-ROLES §4.3a)

Any number of carriers work beside each other, each its own Facility with its own Marshal stack, Case, approach lanes
and ship. No client release is needed. A carrier is two files on the `crc-sync-state` volume, then `docker compose
restart crc-sync`:

1. **The facility file**, `state/efsp-facility-<name>.json`: a copy of the shipped `config/efsp-facility-carrier.json`
   with a new `facility` id (`CARRIER2`), new Position ids (`C2_CV_MARSHAL`, `C2_CV_APP1`, ...; ids are unique across
   every Facility) and new Bay ids, the same `positionRoles` values, a `displayOrder` of 100 or more. Inside it:
   - `receivers` names its own approach lanes in the order the stack feeds them (`{ "C2_CV_MARSHAL": { "CV_APP":
     { "alternate": ["C2_CV_APP1", "C2_CV_APP2"] } } }`); one lane or three is fine.
   - `approachButtons` gives each lane its radio button on the Marshal header (`{ "C2_CV_APP1": 15 }`, 1-99; a lane
     without one shows a dash). A key that is not one of the file's CV_APP Positions stops start-up.
   - `positionRadars` names the new hull on its carrier radars (`"hull": "CVN-73"`), and `frequencyOwners` /
     `positionServices` name it as the frequency owner (`CVN-73/MRSHL`, ...).
   - `arrivalFrom` for its Marshal (`{ "C2_CV_MARSHAL": ["CTR"] }`) so CTR can hand it arrivals.
2. **The hull**, in `state/efsp-carriers.json`: a copy of the shipped file with the new hull added beside CVN-72,
   `{ "hullId": "CVN-73", "label": "CVN-73", "facility": "CARRIER2", "match": { "unitName": "<DCS unit name>",
   "type": "CVN_73", "coalition": "own" }, "angledDeckDeg": 9 }`. The copy replaces the shipped file whole, so it
   keeps CVN-72's entry. Every hull names its Facility (`facility`, required); a Facility with carrier Positions and no
   hull, a hull naming a Facility no file has, or two hulls on one Facility stop start-up with the reason in the log.

Then, as with any new frequency owner, send its station frequencies to the SOT (`frequencies.all`, keyed
`CVN-73/<service>`, "Shared data in the SOT"), and add its carrier control area to `state/efsp-airspaces.json` if it
should have one (a copy of `CVN-72-CCA` with `centre.hullId` the new hull and `controllingFacilityId` the new
Facility; that copy also replaces the shipped list whole).

What a controller sees: each carrier Strip reads its own ship. A controller signed on at one carrier sees that one in
the MARSHAL, CARRIER and carrier map panels; signed on at two (or at none), the panels show a grey "pick a carrier" list
and nothing else until one is picked. A carrier op from one carrier's Position naming another carrier's hull is refused
`FACILITY_MISMATCH`.

**A second tactical Facility** is one facility file: a copy of `config/efsp-facility-tactical.json` with new ids. Its
TAC_C2 imports an ATO into its own Facility's Bay that implies TASKED (it needs exactly one, with one Rack). A
controller holding two TAC_C2 Positions is offered no ATO import until they hold one (no silent pick). A launch binds to
an ATO line naming its own carrier, or naming none.

## Departure releases (crc-sync ADR 0174): before the deploy

The new crc-sync refuses a `state/` it would misread (strict `state/`, ADR 0095). Before the release, read the
running server's `state/` (read only):

```bash
cd /opt/sourcedcs/infra
docker compose exec -T crc-sync ls /app/state                       # any efsp-facility-*.json copies?
docker compose exec -T crc-sync node -e '
  const b = require("/app/state/efsp-board.json"); const c = {};
  const walk = (o) => { if (Array.isArray(o)) return o.forEach(walk); if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) {
    if ((k === "state" || k === "departureRelease") && typeof v === "string") c[k + "=" + v] = (c[k + "=" + v] || 0) + 1; walk(v); } };
  walk(b); console.log(c)'
```

Start-up stops on each of these, naming it (the Board's two go with the deleted file, below):
- a Strip in `HELD` or `PUSHBACK` (`state=HELD`, `state=PUSHBACK`): READY replaces PUSHBACK, HELD is gone;
- a flight with `departureRelease=CLEARANCE_VOID_TIME` (the void time is now part of a release);
- a facility copy in `state/` with `standingReleases`, or a Bay implying `HELD` or `PUSHBACK` (`cd-held`,
  `gc-pushback`): delete the copy, or remove the key and the `cd-held` Bay and set `gc-pushback` to `READY`.

**The deploy clears the Board (decision H189 (1b)): delete `state/efsp-board.json` before the new crc-sync starts.**
Prod's Board is not repaired (VIPER11's `CLEARANCE_VOID_TIME` with no void time included). The running crc-sync
writes the file on every change, so stop it first; the release's deploy then starts the new one on an empty Board:

1. Right before the tag, stop crc-sync and delete the file from the `crc-sync-state` volume:
   ```bash
   cd /opt/sourcedcs/infra
   docker compose stop crc-sync
   VOL="$(docker volume ls -q | grep crc-sync-state)"
   docker run --rm -v "$VOL":/s alpine rm -f /s/efsp-board.json
   ```
   crc-sync is down from here until the deploy (a few minutes: tell the controllers).
2. Tag `crc-desktop-vX.Y.Z` from `main` ("Wire protocol and the deploy gate"). Its deploy recreates crc-sync from the
   new image, which starts on the empty Board. Never `docker compose up -d` by hand.
3. If the release fails and the gate holds crc-sync, it stays stopped: `docker compose start crc-sync` brings the old
   one back on an empty Board, and it writes the file again, so repeat step 1 before the next try.

The `state/` facility copies above are still checked and fixed by hand. Every runway starts AUTO: nothing changes for
controllers until departure sets ON REQ, and a field goes back to AUTO by itself when its last release Position leaves
(H189 (3c)).

## crc-desktop 2.2.0 — the built-in radio (ADRs 0157–0159): before the deploy

- **SRS server: `RETRANSMISSION_NODE_LIMIT` must be ≥ 1** (set to 1 on 2026-11-10), or linked-frequency relay is
  silently dropped: the server discards every packet with a retransmission count above the limit, and nothing on the
  client shows it.
- Wire protocol 6: crc-sync and crc-desktop 2.2.0 go out together (the deploy gate above holds crc-sync otherwise).
- Before the tag, boot the new crc-sync against a copy of prod's `state/` (read-only copy, `CRCSYNC_STATE_DIR`, a
  spare `PORT`) and check it reaches "server listening" with no shape error; ADR 0157 renamed the PriFly Bay to
  `cv-prifly-charlie` and added the `SIGNAL_CHARLIE` state.
- After the release, controllers add their Positions' VHF frequencies in the FREQUENCIES panel (H183); a Position
  with none gets UHF only.

## 2026-10 — crc-sync / crc-desktop vocabulary and structure release: before the deploy

Every EFSP wire name changed, so **ship the client (a crc-desktop release) and the crc-sync image together**; an old
client against the new server (or the reverse) does not work. Decisions S-M-W7, S-M-BACKCOMPAT, S-M-DATA1.

1. `infra/.env`: rename `ASACS_DOMAIN` / `ASACS_URL` to `CRCSYNC_DOMAIN` / `CRCSYNC_URL` (the old names are no longer read; `.env.example`).
2. In the `crc-sync-state` volume (`/app/state`), delete: `efsp-board.json`, `efsp-mutations.jsonl`, every `efsp-facility-*.json`, and `alerting.json` if it has an `stca` key (the key is `conflictAlert` now). A state file is not migrated: an unknown key or an old shape stops start-up, with the file and the reason in the log (`checkPersistedShape`, `crc-sync/src/efsp/stores.js`). That includes a top-level `board`, a Board for a Facility that is not configured, a Strip in TRANSITING, and a facility file that is missing or invalid (`crc-sync/config/efsp-facility-*.json` are complete files; there is no merge with a copy in `state/`). The fix is always to correct or delete the named file; deleting gives a clean start.
3. Then deploy by re-running the Deploy workflow (it does the `git pull --ff-only`, `docker compose pull main-website atobrief crc-sync`, `docker compose up -d`; root `CLAUDE.md`, "How the docker-image services deploy").

## Consolidation as offers (crc-sync ADR 0110): before the deploy

`consolidation` in the facility config is now a list of Positions offered the hat (`"CD": ["GC", "LC", "AP"]`), and there is a new required key `handBack` (`{}` where empty). Strict state refuses the old shape. Check the `crc-sync-state` volume (`/app/state`) for any `efsp-facility-*.json`: no code writes these files, so one exists only if someone placed it. If there is one, delete it (the shipped file applies) or convert its `consolidation` values to lists and add `"handBack": {}`; a copy with a string value stops start-up with the file and the reason in the log. The same release changes the wire (protocol 2): release crc-desktop after the merge to `main`, as in "Wire protocol and the deploy gate" above.

## v2 launch (round 2, crc-sync ADRs 0121-0144): before the deploy

Ship crc-desktop and the crc-sync image together, as always. Strict state again refuses older files, so in the
`crc-sync-state` volume (`/app/state`):

1. **`efsp-board.json` and `efsp-mutations*.jsonl`:** a Board holding any HANDOFF Strip from before ADR 0122 (the old
   `coordination.release` key) or RSU PATTERN Strips stops start-up. Delete both for a clean start (open Strips are lost).
   If you keep the Board instead:
   - **A `RANGE` or `DANGER` airspace** in the Board's airspace registry stops start-up (ADR 0144: the area types are
     MOA, RESTRICTED, PROHIBITED, WARNING, no migration); crc-sync names the airspace. None is known to exist. Delete it
     or retype it (restricted over land, warning offshore, MOA if non-hazardous), or reset the Board. A `PROHIBITED`
     record that is not `RETURNED`, has a schedule window or a pending request is refused the same way (none known).
   - **`LTAG-RAPCON` stays "Class C"**: the standing areas are imported once, so the deployed registry keeps the old
     class (ADR 0143 makes the MTMA unclassified). It still behaves right (Class C gives "IFR separated"), but its card
     says Class C. After the deploy `AP` opens it in the AIRSPACE panel, **Edit…**, CLASS *none (unclassified)*, VFR
     SERVICE *IFR separated*; or reset the Board. `LTAG-CZ` needs nothing (it stays Class D).
   - **`CVN-72-CCA` stays "Class E"** the same way (ADR 0145 lane, H173 VQ-B: unclassified, ADVISORY). A carrier Position
     edits it: CLASS *none (unclassified)*, VFR SERVICE *advisory*; or reset the Board. CENTER's fallback is code: nothing to do
     (since roles slice 6 it is `fallbackFacility` in `efsp-airspaces.json`).
   - **Correlation `confidence`** (ADR 0142 removed it) is still accepted on restore and dropped, so the deployed Board
     survives. That allowance goes at the next Board reset (v3 backlog); nothing to do now.
2. **`efsp-facility-incirlik.json`**, if one exists: a copy naming `RSU` or the `rsu-pattern` Bay stops start-up (there is
   no RSU, ADR 0126). Delete it, or remove every RSU entry and add the `lc-pattern` Bay. A kept copy also keeps the old
   runway headings and PAR courses (056/236 true, 3.3° off the DCS runway; the shipped file has 052.7/232.7, S-ARCH-93) and
   lacks `airportSurfacePositions` (no airport surface for anyone, H162): deleting it is the simple fix.
   - **`alerting.json`**, if one exists: `headingGraceSec` is gone (the grace now scales with the turn: `headingTurnRateDegPerSec`,
     `headingTurnMaxBankDeg`, `headingGraceMarginSec`, H163). A copy that still has it stops start-up (unknown key): delete the key.
   - **`server-resources.json`** is new (crc-sync ADR 0141, the METRICS panel's Server section); a `state/` copy is optional and
     strict. The same numbers outside the client:
     `curl -H "Authorization: Bearer <token>" https://<CRCSYNC_DOMAIN>/api/server/resources`.
   - Any other `state/efsp-facility-*.json` copy may name `airportSurfacePositions` (optional, strict: an unknown Position
     stops start-up).
3. **`efsp-airspaces.json`**, if one exists: it replaces the shipped standing list whole, so it must carry the jurisdiction
   areas `LTAG-CZ`, `LTAG-RAPCON` and `CVN-72-CCA` (copy them from `crc-sync/config/efsp-airspaces.json`) or every point
   is CENTER's and a not-released handoff never moves control. Delete it to take the shipped list. A copy with a `RANGE`
   or `DANGER` entry, or an unclassified area with no `vfrService`, stops start-up (ADR 0143, 0144); a copy of the old
   shipped `LTAG-RAPCON` (Class C) is valid but out of date.
4. **`efsp-frequencies.json`** is new and written by crc-sync (the FREQUENCIES panel). It is strict: an unknown key, row or
   bad value stops start-up naming the file. Delete it to go back to the facility files' frequencies. (Since ADR 0171
   the file is no longer read and stops start-up while it exists: "Moving the frequencies" above.)
5. **The terrain cache:** build it after the deploy ("Building the terrain cache" above), and delete the old
   `terrain-cache/10/` MapTiler tiles.
6. Release in the order of "Wire protocol and the deploy gate" above (this tree carries protocol 2; the last release shipped 1),
   then deploy by re-running the Deploy workflow.

## Being told when something breaks (DES-NIXOS §12)

Everything posts to the private admin channel on the squadron Discord, through **one webhook** (channel settings,
Integrations, Webhooks). The webhook URL is a password: never in the repo, a chat or a ticket. It goes to three places:

| Where | How | What sends |
|---|---|---|
| GitHub repository secret `DISCORD_WEBHOOK_URL` | `gh secret set DISCORD_WEBHOOK_URL` (asks for the value) | `uptime.yml`, every 15 min from outside |
| `/var/lib/sourcedcs-notify/webhook` on the server, root only, one line | `sudo install -m 600 /dev/stdin /var/lib/sourcedcs-notify/webhook` then paste, Ctrl-D | the host: failed units, `sourcedcs-health` |
| healthchecks.io, its Discord integration | in its web UI | a day without a backup ping |

Check from the server: `sudo sourcedcs-notify "test"` posts one message; without the file it says so and exits 1.

**What is told.**
Every message is one line per finding; the sender is the webhook's name (`sdcs-prod`): 🔴 something is wrong,
🟢 it is fixed, 🟠 a crash Docker already recovered from.
- From outside (`.github/workflows/uptime.yml`, `infra/uptime/check.js`): `🔴 seen from outside: <url> answered <status>` when a URL
  in `infra/uptime/targets.json` answers 400 or more (or not within 10 s) twice, 30 s apart; `🟢 … answers again` when it answers
  again; the same for a RIPE Atlas ping measurement in global alert (more than 2 of its probes failing). Run it by
  hand: Actions, uptime, Run workflow; locally `node infra/uptime/check.js --dry-run`.
- From the host, `sourcedcs-health` every 5 min: 🔴 after two runs in a row (10 min) for a container with a
  restart policy that is not running or is unhealthy, the disk above 85 %, a certificate within 14 days of expiry;
  🟢 when it is gone; 🟠 at once when a container crashed and Docker restarted it. Its state is
  `/var/lib/sourcedcs-health/state` (deleting it re-tells what is still wrong after two runs).
- `🔴 <unit> failed: <why>` with the failed run's own log lines, for `sourcedcs-backup`, `sourcedcs-docker-prune`,
  `sourcedcs-health` and `docker.service`.
- healthchecks.io: the backup pings `HEALTHCHECK_URL` (a line in `/var/lib/sourcedcs-backup/env`) after each good run;
  give the check the cron schedule `0 22 * * *`, time zone `Europe/Berlin`, grace 2 hours (the timer runs at 22:00
  Berlin time, inside the backup server's 20:10-01:00 window, DES-NIXOS §7).

**RIPE Atlas.** `ATLAS_API_KEY=<key> node infra/uptime/atlas-create.js --af 4` makes the ping measurement (10 probes,
every 5 min, about 8,600 credits a day) and prints its id; add the id to `targets.json` `"atlas"` and commit. Make
the `--af 6` one when `sourcedcs.page` gets its AAAA record (the move, plan task 8). Stopping one: the Atlas web UI.

**GitHub's schedule.** It runs only on the default branch, can start several minutes late when GitHub is busy, and
GitHub turns it off after 60 days without a commit to the repository (Actions shows a banner; re-enable there).

## The MariaDB backup user (DES-NIXOS §7)

The nightly backup dumps MariaDB as a read-only user `backup`, not root. Make it once, on the droplet before the move
(it moves with the data), with the real root password (on 2026-12-03 `.env`'s `MYSQL_ROOT_PASSWORD` was not it):

```
docker exec -it mariadb mariadb -uroot -p
CREATE USER 'backup'@'localhost' IDENTIFIED BY '<new password: letters and digits>';
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES ON *.* TO 'backup'@'localhost';
```

`localhost` only: the dump runs inside the container (`docker exec`). Its password goes only into
`/var/lib/sourcedcs-backup/env` on the NixOS server, as `BACKUP_DB_PASSWORD=<it>`. Check:
`docker exec -it mariadb mariadb-dump -ubackup -p --all-databases --single-transaction --routines --events | tail -n 1`
ends `-- Dump completed`. Correcting `.env`'s `MYSQL_ROOT_PASSWORD` to the real one is worth doing too: whoever reads
it next will think it works.

## Wiki secrets in .env (DES-NIXOS R2): before the deploy

`infra/mediawiki/LocalSettings.php` is now in git and reads every secret from the environment through
`sdcs_secret()` (a missing one stops the wiki with its name). Compose passes four keys from `infra/.env` to
`mediawiki` and `mediawiki-jobs`: `WIKI_DB_PASSWORD` (already there), and three new ones whose values are the
old file's:

| `.env` key | was in LocalSettings.php |
|---|---|
| `WIKI_SECRET_KEY` | `$wgSecretKey` |
| `WIKI_UPGRADE_KEY` | `$wgUpgradeKey` |
| `WIKI_OIDC_CLIENT_SECRET` | the OpenID Connect `clientSecret` and `$wgCasdoorSyncClientSecret` (one Casdoor application, the same value) |

A merge of this change deploys nothing by itself: `deploy.yml` runs after an app image build, and this change
touches no app. Its first deploy also recreates nginx, certbot, mariadb, casdoor, sot-postgres and sot-backup (their
images are now pinned, DES-NIXOS R1). So, in a window when nobody is flying:
1. Add the three keys to `infra/.env` with the values from the server's current `LocalSettings.php`, **and set
   `WIKI_DB_PASSWORD` to its `$wgDBpassword`**: on 2026-12-03 prod's `.env` held a different, stale value (the
   rehearsal found it), and R2 makes the wiki read `.env`.
2. Check, then merge: `bash infra/scripts/check-wiki-env.sh /opt/sourcedcs/infra/mediawiki/LocalSettings.php` (on the
   server, from a checkout of this branch, or `ssh <server> bash -s -- <file> < infra/scripts/check-wiki-env.sh` from
   the laptop) must end "safe to deploy R2" and exit 0. It prints key names and ok/DIFFERENT only.
3. Move the file out of the checkout: `mv /opt/sourcedcs/infra/mediawiki/LocalSettings.php
   /root/LocalSettings.pre-r2.php`. Otherwise the deploy's `git pull` refuses to overwrite an untracked file and
   the whole deploy stops.
4. **At once** run the Deploy workflow by hand (Actions, Deploy, Run workflow, on `main`). Between steps 3 and 4 the
   wiki must not restart: Docker would make a directory where the file's bind mount was, the wiki would be down,
   and the `git pull` would refuse again (then `rmdir` it and run Deploy once more).
5. Check: sign in on the wiki ("Log in with Discord"), make one edit, and `docker logs mediawiki-jobs --since 5m`
   shows jobs running.

Going back: `git checkout <previous commit> -- infra/mediawiki/LocalSettings.php` is not enough (the old file had
the secrets); move `/root/LocalSettings.pre-r2.php` back over the tracked file and `docker compose up -d
mediawiki mediawiki-jobs`. Delete `/root/LocalSettings.pre-r2.php` once the wiki has run a week on the new file.

## 2026-10-29 — wiki: PHP2Shell attempt, and the job queue nobody ran

**PHP2Shell (CVE-2026-109618/-109619, unauthenticated RCE, CISA KEV).** The wiki ran PHP 8.3.30
(`mod_php`, `session.upload_progress.enabled` on); fixed is 8.3.36. On 2026-10-29 06:14–07:48 UTC
`2.59.133.151` (no user agent) probed `/nope.php` and `/wp-includes/version.php`, then sent POST bursts:
44 empty `/tmp/sess_*` files appeared in that window and 10 Apache children died with `Abort (6)`.
No dropped files, extra processes or outbound connections were found. The fix is a rebuild:
`mediawiki:1.43` carries PHP 8.3.36 and MediaWiki 1.43.11 since 2026-10-28. The image is built
here (`build: ./mediawiki`), so it never updates by itself: rebuild with `--pull` after every PHP or
MediaWiki security release.

**The job queue.** `LocalSettings.php` sets `$wgJobRunRate = 0` (no jobs on page views), and nothing
ran `runJobs`, so from 2026-08-28 no CasdoorSync role sync ran (a login only queues one). The
`mediawiki-jobs` service now runs the queue every 30 s and queues a full sync
(`CasdoorSync/maintenance/QueueFullSync.php`) at start and daily. The full sync fetches each linked
account with Casdoor's `get-user`: the old code read roles from `get-users`, which returns none, and
would have removed every wiki group. Casdoor is the truth: an account with no role there loses its
wiki group, and one deleted there is blocked.

On the server, from `/opt/sourcedcs/infra` (after `git pull --ff-only`):

```bash
docker compose build --pull mediawiki mediawiki-jobs
docker compose up -d --no-deps mediawiki mediawiki-jobs
docker exec mediawiki php maintenance/run.php update --quick
docker exec mediawiki php -r 'echo PHP_VERSION, "\n";'          # 8.3.36 or later
docker logs -f mediawiki-jobs                                     # casdoorSync jobs: "good"
```

Rollback: `infra-mediawiki:pre-20261029` is the old image. Backup of pages, user tables and
`LocalSettings.php`: `/root/backups/wiki-20261029/` on the droplet.

## 2026-08-29 — wiki scraper incident: what's blocked and why

The droplet hit a load average of ~145 (1 vCPU) with 811 MB swap in use. Root cause,
from ~300k nginx access log lines:

1. A distributed residential-proxy scraper swarm (~66% of requests) hitting
   `Special:RecentChanges` with `tagfilter=visualeditor` (or its URL-encoded form
   inside `returntoquery`) and a randomized `from=` timestamp — each URL unique, so
   nothing caches, and each is a full MediaWiki parse + DB scan.
2. GPTBot (96,636 requests from `74.7.227.48` and `74.7.243.248`) and Amazonbot
   (26,342 requests).
3. A PluggableAuth failure loop: bots hit `Special:PluggableAuthLogin`, PluggableAuth
   redirects to Casdoor, Casdoor fails, MediaWiki renders a fatal-error login page
   containing another login link, repeat.
4. Apache's `mpm_prefork` default `MaxRequestWorkers 150` (~45MB RSS/child) demands
   ~6.75GB on a 2GB box.

### What's now blocking traffic at nginx (wiki vhost only — `infra/docker-compose.yml`, `nginx` service `command:`)

If someone reports a 403 on `wiki.sourcedcs.page`, check these in order:

| Symptom | Cause | Where |
|---|---|---|
| 403 on any URL, any UA | `deny 74.7.227.48;` / `deny 74.7.243.248;` — GPTBot's IPs at incident time | nginx wiki `server{}` block |
| 403, UA contains GPTBot/Amazonbot/MJ12bot/DotBot/Bytespider/l9scan/RootEvidence/crusader-worker/Dataprovider | `map $http_user_agent $bad_bot` + `if ($bad_bot) return 403;` | nginx http-level `map` + wiki `server{}` |
| 403 on RecentChanges/feedrecentchanges-style URLs | `map $args $scraper_sig` matching `tagfilter=visualeditor` (incl. URL-encoded) or `action=feedrecentchanges` | nginx http-level `map` + wiki `server{}` |
| 503 under rapid requests to the wiki | `limit_req_zone` — 5r/s, burst 30 on `location /`, 1r/s burst 3 on `Special:PluggableAuthLogin` | nginx wiki `server{}` |

The two `deny` IPs are a stopgap (GPTBot's IPs rotate) — the UA rule is the durable
control. The scraper-signature rule has no IP/UA fingerprint to key off (residential
proxy swarm), so it can only be stopped by the URL pattern itself; if the swarm
changes its query parameters, this rule will stop matching and needs updating.

**`$binary_remote_addr` caveat:** the bot-UA blocking and rate limiting above key off
the client's real IP. This is only correct while nginx is the public edge. If
Cloudflare or any other reverse proxy is ever placed in front of this box, every
request will appear to come from the proxy's IP, and rate limiting will then either
block everyone or no one — switch to a `real_ip`-resolved variable before that
happens.

**Fast-follow (same day):** the original `1r/s, burst 5 nodelay` on `location /`
was too tight for real browsing — `location /` catches every request from a page
load, not just the abusive endpoint, and a single page render (Citizen skin CSS/JS
bundles, icon assets, etc.) easily fires more than 5 near-simultaneous requests from
one client IP. With `nodelay`, anything past the burst gets an immediate `503`
instead of queuing, which silently broke skin icons for real users while the main
page still loaded fine (the first request within the burst succeeded). Since the
actual attack (bot UAs, scraper signature) is blocked upstream of this limiter
already, its remaining job is just a generic abuse backstop, so it was safe to
relax to `5r/s, burst 30`. `Special:PluggableAuthLogin`'s own tighter `1r/s, burst 3`
was left alone — a real user hits that endpoint at most once per login, so there's
no equivalent legitimate-burst concern there.

### robots.txt

Served directly by nginx (`location = /robots.txt` in the wiki `server{}` block, not
by MediaWiki) so it still works when the wiki container is down. Disallows GPTBot and
Amazonbot outright (they do honor robots.txt — this is what actually stops them,
versus the 403 wall above which they'll still keep hitting). Has no effect on the
residential-proxy swarm, which doesn't fetch or honor robots.txt.

### Apache worker cap

Confirmed via `docker run --rm mediawiki:1.43 apache2ctl -V`: the image runs
`mpm_prefork` (mod_php, not php-fpm), so the `mpm_prefork_module` tuning applies
directly. `infra/mediawiki/apache/zz-mpm.conf` is mounted to
`/etc/apache2/conf-enabled/zz-mpm.conf` — confirmed via
`apache2ctl -t -D DUMP_INCLUDES` to load after every other `conf-enabled` file
(alphabetical `zz-` prefix), so its values win. `ServerLimit` is set alongside
`MaxRequestWorkers` (both 8) since prefork silently clamps `MaxRequestWorkers` to
`ServerLimit`'s default otherwise.

### MediaWiki caching

`infra/mediawiki/LocalSettings.perf.php` (tracked in git — contains no secrets) sets
`$wgMiserMode = true` (disables expensive dynamic special pages — the single
highest-value MediaWiki-side change for this incident) and
`$wgMainCacheType`/`$wgParserCacheType = CACHE_ACCEL`.

**APCu is already present** in the `mediawiki:1.43` base image (verified: `php -m`
lists `apcu`, default `apc.shm_size=32M`) — no Dockerfile or php.ini change was
needed. OPcache is also already enabled by default.

**Important — `LocalSettings.perf.php` is not auto-loaded.** `LocalSettings.php`
itself is intentionally gitignored (it holds DB credentials and the Casdoor OAuth
secret — see "Secrets" below) and is not part of this repo checkout. One-time manual
step on the host, required for these settings to take effect:

```bash
echo "require_once '/var/www/html/LocalSettings.perf.php';" >> infra/mediawiki/LocalSettings.php
docker compose restart mediawiki
```

Do this once per host. `docker-compose.yml` mounts `LocalSettings.perf.php`
read-only into the container at that exact path, so nothing else needs to change on
future recreates. (An `auto_prepend_file` php.ini approach was considered instead —
rejected because MediaWiki assigns `$wgMiserMode` etc. from its own defaults
*between* php.ini auto_prepend and the point `LocalSettings.php` is required, which
would silently clobber values set any earlier. `require_once` from the end of
`LocalSettings.php` is the only load-order-safe place.)

### Stale upstream resolution (nginx → mediawiki)

Already handled in the existing config before this change — `resolver 127.0.0.11`
plus `set $upstream mediawiki; proxy_pass http://$upstream:80;` in every vhost
already forces per-request DNS re-resolution (Docker's embedded DNS), so a
`mediawiki` (or any other backend) container recreate doesn't require an nginx
restart. This PR only tightens `resolver ... valid=30s` to `valid=10s ipv6=off` for
faster pickup. No `proxy_pass` here carries a URI suffix, so the
variable-in-proxy_pass caveat (losing automatic `$request_uri` passthrough) doesn't
apply — verified by testing every vhost's config end to end (see "How this was
tested" below).

### Log rotation

`x-logging` anchor added in `docker-compose.yml`, applied to every service
(`json-file`, `max-size: 50m`, `max-file: 3`). Takes effect on next recreate of each
container — pure compose config, no host file (`/etc/docker/daemon.json`) touched.

## Secrets incident (found during this work, unrelated to the scraper issue)

`infra/mediawiki_backup_20260623_110448.tar.gz`, `infra/mediawiki-backup-20260710-1726.sql`,
and `infra/mediawiki_backup_20260623_110351/all_databases.sql` were committed to git
(commit `9c5adf2`, on `origin/main`). The `.tar.gz` bundled `.env.backup` in full —
i.e. `MYSQL_ROOT_PASSWORD`, `WIKI_DB_PASSWORD`, `CASDOOR_DB_PASSWORD`,
`CASDOOR_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `RELEASE_UPLOAD_TOKEN` — plus
`LocalSettings.php` and a full DB dump. Per the repo owner: these specific
credentials were already rotated a while ago, so the live exposure is stale, but the
values still sit in git history.

This PR removes the three files from the working tree/repo going forward and adds
gitignore patterns (`infra/mediawiki_backup_*/`, `infra/mediawiki-backup-*.sql`,
`infra/mediawiki_backup_*.tar.gz`, `infra/*.sql`) so `infra/backup_mediawiki.sh`
output can't land in the repo again. It does **not** rewrite git history — that's a
separate, more disruptive decision (force-push implications for anyone with a local
clone) left to the repo owner if/when they want it. `infra/backup_mediawiki.sh` still
bundles `.env` and `LocalSettings.php` into its output archive by design (it's meant
as a disaster-recovery bundle) — the fix here is only "don't commit the output
directory," not "stop the script from including secrets in a backup file that's
supposed to be a full restore point." Keep backup archives out of the repo and off
of anywhere with broader read access than the restore operation needs.

The `.gitignore` also had an unresolved git merge-conflict marker
(`<<<<<<< HEAD` / `=======` / `>>>>>>> aeace0d`) committed in it, and three duplicate
`infra/mediawiki/LocalSettings.php` lines. Cleaned up as part of the same touch.

## Discovery findings (from this task)

1. Compose files: everything lives in the single `infra/docker-compose.yml` — no
   separate compose files per service.
2. nginx config is generated entirely inline in `docker-compose.yml`'s `nginx`
   service `command:` (a shell heredoc writing `/etc/nginx/conf.d/default.conf`) —
   there is no standalone `nginx.conf` and no `conf.d/` include pattern beyond that
   one generated file. Both the `http{}`-level directives (`resolver`,
   `client_max_body_size`, the new `map`/`limit_req_zone` blocks) and every
   `server{}` block (including the `wiki.sourcedcs.page` one, matched via
   `server_name '$WIKI_DOMAIN'`) live in that same generated file/command block.
3. `infra/mediawiki/Dockerfile` builds `FROM mediawiki:1.43` (official image, Debian
   + Apache + mod_php) plus PluggableAuth, OpenIDConnect, and the Citizen skin.
4. `LocalSettings.php` is not in this repo checkout — it's gitignored on purpose
   (see "Secrets incident" above) and lives only on the host, volume-mounted in. (Since DES-NIXOS R2,
   2026-12, it is tracked and holds no secret: see "Wiki secrets in .env" below.)
5. APCu and OPcache are both already installed and enabled in the base image (see
   "MediaWiki caching" above) — this ruled out the Dockerfile changes the spec
   anticipated as a fallback.

## How this was tested

No access to the live droplet from this environment (it's a separate host). Instead,
validated locally with real `docker compose` / `docker` / the actual
`infra/mediawiki` Dockerfile build:

- Built an isolated copy of the full compose stack (`docker compose -p wikitest`)
  with the real `nginx` service and stub backends (self-signed certs, `alpine sleep
  infinity` containers standing in for mediawiki/casdoor/main-website/atobrief/
  crc-sync/mariadb) to get the *actual* generated `/etc/nginx/conf.d/default.conf`
  and run the real `nginx -t` — this config is built via a fragile hand-escaped
  shell heredoc (`\$$`/`$$` doubling for compose variable interpolation), so
  hand-verifying the escaping by inspection was not trustworthy; every change here
  was validated against the real generated file.
- Confirmed via that harness: `nginx -t` passes; `curl -A 'GPTBot/1.4'` → 403 on the
  wiki vhost only (502, not 403, on other vhosts — confirming the bot/scraper rules
  are correctly scoped to `wiki.sourcedcs.page` and don't affect
  auth/main/atobrief/asacs); the `tagfilter=visualeditor` scraper signature → 403;
  `robots.txt` served with real newlines (the escaping needed `\\n`, not `\n`, to
  survive the heredoc — plain `\n` collapsed to a bare `n`, caught by testing);
  rapid requests to `/` and to `Special:PluggableAuthLogin` return 503 once their
  respective burst allowances are exhausted.
- Built the actual `infra/mediawiki` image locally and confirmed: `apache2ctl -V`
  reports `mpm_prefork`; `apache2ctl -t` passes with `zz-mpm.conf` mounted;
  `apache2ctl -t -D DUMP_INCLUDES` confirms it loads last among `conf-enabled`
  files; `php -l` passes on `LocalSettings.perf.php`; the container starts cleanly
  (Apache reaches "resuming normal operations") with all three new mounts
  (`LocalSettings.perf.php`, `zz-mpm.conf`, plus the existing `LocalSettings.php`
  mount) in place; confirmed `CACHE_ACCEL` is defined by MediaWiki core
  (`includes/Defines.php`) before `LocalSettings.php` is required, so the perf
  file's use of that constant resolves correctly in the real boot sequence (it
  cannot be tested via a bare `php -r` one-liner outside MediaWiki's own bootstrap,
  which is what a first attempt at this check hit and which is a test-harness
  artifact, not a real issue).
- Did not stand up a full DB-backed MediaWiki instance, so no live page load or
  `$wgMiserMode`/cache-hit behavior was exercised end-to-end — only config
  correctness and container startup.

## Deploying this on the actual droplet

```bash
git pull --ff-only
cd infra
docker exec nginx nginx -t          # confirm current config is still fine before touching anything
# apply the one-time LocalSettings.php hookup (see "MediaWiki caching" above) if not already done
docker compose up -d mediawiki      # recreate to pick up zz-mpm.conf + LocalSettings.perf.php mounts
sleep 5
docker exec nginx nginx -s reload   # or: docker compose up -d nginx to recreate with the new generated config
```

Then verify per the spec's section 5 (scraper-signature 403, bot-UA 403, normal
traffic 200, robots.txt served, worker count ≤ 9), and watch `vmstat 1` for ~10
minutes — success is `r` in single digits, `si`/`so` near zero, load average
trending back toward 1.

## Out of scope — reported, not fixed

- **PluggableAuth fatal-error loop.** The rate limit on
  `Special:PluggableAuthLogin` damps it but doesn't fix the underlying Casdoor auth
  failure. No access to the live host's logs from this environment to pull
  `docker logs mediawiki | grep -i pluggableauth` — do this on the droplet directly
  when investigating that failure.
- **Public read access** (`$wgGroupPermissions['*']['read'] = false;`) would end
  this entire problem class — scrapers would hit a login wall on every URL. This is
  a product decision (is the wiki publicly readable for recruitment purposes?), not
  a technical one — not implemented here, flagged for the repo owner to decide.
- **Host uptime / pending kernel updates.** 178 days up at incident time; a reboot
  was explicitly out of scope for this task.
- **Git history rewrite for the leaked secrets.** See "Secrets incident" above —
  credentials already rotated, so treated as a lower-urgency cleanup left to the
  repo owner rather than done unilaterally in this PR.
