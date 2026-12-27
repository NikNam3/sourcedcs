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

## weather: first deploy

The weather service (`weather/`, ADR 0192) runs inside the stack only (no port, no vhost, no volume). As with `sot`, its image
must exist and its GHCR package must be public before a deploy pulls it. Order:

1. In the server's `infra/.env`: `SOT_KEY_WEATHER` and `DCS_HOST_TOKEN`, each `openssl rand -hex 32`. The second goes into the
   DCS machine's token file too (`tools/dcs-host/README.md`), never into a chat or the repo.
2. Merge, and wait for `weather-docker.yml` to push `ghcr.io/niknam3/sourcedcs/weather`. Do not approve a deploy yet.
3. On GitHub, Packages, `sourcedcs/weather`, **Package settings**, **Change visibility**, Public. Check as for `sot` above.
4. Approve the newest Deploy. Then `docker logs weather` shows `sent weather.package`, `weather.plan` and `weather.forecast`, and
   `https://sourcedcs.page/weather.html` shows the forecast within a minute while a mission runs.
5. Only then install the scripts on the DCS machine (`tools/dcs-host/README.md`): before, they have nothing to fetch.

**Afterwards:** the weather service down means the same weather goes on; restart it with `docker compose restart weather`. What the
last DCS start used is on the admin page (`Last start`): `PACKAGE` fetched, `SAVED` the copy on the DCS machine, `FALLBACK` the
mission as it was built, with the reason in `weather.start`.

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
- **Only the newest waits.** A new Deploy first cancels the older ones that have not started
  (`.github/scripts/supersede-deploys.sh`); a running one is never interrupted. A Deploy pulls the newest published
  images whichever commit started it, so the newest run carries every merge before it. A cancelled Deploy in the list is
  therefore normal. A run started by hand with `skip_protocol_gate` is replaced like any other: approve it before the
  next one comes, or start it again.
- **Deploy and the NixOS switch share one lock**, and neither cancels the other's waiting approval. GitHub keeps one
  pending run behind the lock and cancels an older pending one, so after a burst check that the run you want is still
  there, and start Deploy by hand (`gh workflow run deploy.yml --ref main`) if not.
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

## DCS-gRPC: the firewall and the login token

DCS-gRPC is for our own services only. Two protections, both kept on:

1. **The Windows firewall** on the DCS machine lets only the web server reach TCP 50051 (rule `DCS-gRPC: web server
   only`). The connection is not encrypted, so the token does not replace it. From a development machine, tunnel through
   the web server: `ssh -L 50051:server.sourcedcs.page:50051 sdcs-prod`, then use `localhost:50051`.
2. **The token.** Services first, DCS second (a server with the login off ignores the token):
   - put `CRCSYNC_DCS_GRPC_TOKEN=<token>` in `infra/.env` and re-run the Deploy workflow;
   - then, in `Saved Games\<DCS folder>\Config\dcs-grpc.lua`, set `auth.enabled = true` and
     `auth.tokens = { { client = "sourcedcs", token = "<token>" } }`, and restart DCS.
   - Check: `Logs\gRPC.log` says `Authentication enabled: true`, and the topbar clock in crc-desktop is not `WALL`. To go
     back, set `auth.enabled = false` and restart DCS.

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
  human may delete it from `infra/.env`.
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
  the FREQUENCIES panel as the others; crc-sync checks the VHF band. A hand put on `ATIS-VHF` skips that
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

## The Centers' airspace (openAIP round, ADR 0185): after the airspace move

The hand-drawn Center (`ANKARA-FIR` after "Moving the airspaces") gives way to one Center per FIR on the Syria map, ten
Facilities in crc-sync's shipped files. The areas are a file built on the maintainer's machine
(`/home/nklx/dev/personal/openaip-cache/fir-outlines-Syria.json`, from `tools/fir_outlines/`; openAIP's data is not
committed). Do it right after "Moving the airspaces" step 5, before the release, when nobody is controlling: between the
delete and the last put the Center has no air.

1. **Copy the file to the server and into the sot container:**
   ```bash
   scp /home/nklx/dev/personal/openaip-cache/fir-outlines-Syria.json sdcs-prod:/tmp/   # on your machine
   cd /opt/sourcedcs/infra && docker compose cp /tmp/fir-outlines-Syria.json sot:/tmp/fir-outlines-Syria.json
   ```
2. **Dry run** (sends nothing; runs the SOT's own checks over the file and the stored areas):
   ```bash
   docker compose exec -T sot node tools/import-outlines.ts --file /tmp/fir-outlines-Syria.json --replace ANKARA-FIR
   ```
   Expect `delete Syria/ANKARA-FIR`, 17 `put` lines and `nothing sent`. Exit 2 names everything that stops it: an
   exclude that names no area means the airspace move gave Incirlik's areas other codes than `ADANA-MTMA` and
   `INCIRLIK-CTR` (fix `EXCLUDES` in `tools/fir_outlines/spec.py` and rebuild the file).
3. **Keep the old Center's record**, the way back:
   ```bash
   docker compose exec -T sot node -e "fetch('http://127.0.0.1:3100/v1/airspaces/all',{headers:{authorization:'Bearer '+process.env.SOT_KEY_ADMIN}}).then(r=>r.json()).then(a=>console.log(JSON.stringify(a.value.find(x=>x.key==='Syria/ANKARA-FIR').record)))" > "$MOVE"/ankara-fir.json
   ```
4. **Import:**
   ```bash
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-outlines.ts --file /tmp/fir-outlines-Syria.json --replace ANKARA-FIR --go
   ```
   It prints `airspaces.all 17 put, 1 deleted`. Exit 1 names the first change the SOT refused; the ones before it stay.
   Fix the cause and run the same command with `--resume`.
5. **Check** with "Moving the airspaces" step 5's command: 19 areas, Incirlik's two and the 17 Center areas.
6. **The new Centers' frequencies**, the real ACC frequencies (human, 2026-12-18; sources in `docs/wip/DES-OPENAIP.md`
   §10). A Center without one shows its controller no frequency.
   ```bash
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"OSTT/CTR","record":{"mhz":121.300},"expect":"absent"}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"LLLL/CTR","record":{"mhz":132.050},"expect":"absent"}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"LTBB/CTR","record":{"mhz":119.575},"expect":"absent"}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"OLBB/CTR","record":{"mhz":119.300},"expect":"absent"}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"OJAC/CTR","record":{"mhz":128.500},"expect":"absent"}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"LCCC/CTR","record":{"mhz":126.305},"expect":"absent"}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"LGGG/CTR","record":{"mhz":126.125},"expect":"absent"}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"ERCAN/CTR","record":{"mhz":126.700},"expect":"absent"}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"ORBB/CTR","record":{"mhz":129.100},"expect":"absent"}'
   ```

**A new build of the outlines** (2026-12-23: the FIRs in full, no longer cut at the DCS map) replaces the areas under their own
codes. Outside a mission or with nobody controlling, for the same reason. The build is
`openaip-cache/full-2026-12-23/fir-outlines-Syria.json`; keep the one before it, the way back. Copy it as in step 1, then name every
code of the file:
```bash
R=$(docker compose exec -T sot node -p "JSON.parse(require('fs').readFileSync('/tmp/fir-outlines-Syria.json','utf8')).areas.map(a=>'--replace '+a.record.airspaceId).join(' ')")
docker compose exec -T sot node tools/import-outlines.ts --file /tmp/fir-outlines-Syria.json $R        # 17 deletes, 17 puts, sends nothing
docker compose exec -T -e SOT_ACTOR_NAME=<your name> sot node tools/import-outlines.ts --file /tmp/fir-outlines-Syria.json $R --go
```
After a stop, the same command with `--resume` finishes it; an area already as the file gives it stays. To go back, the same with the old file.

To go back: delete the 17 areas (`tools/send.ts`, one `delete` each), then put the saved record again without its
`origin` and `handSet` (`{"op":"put","key":"Syria/ANKARA-FIR","record":<the file's record>}`).

### Ankara's sectors (ADR 0198)

The Center `CTR` becomes 48 sector Positions and Istanbul's Center goes. Do it with nobody controlling and no open strip: a strip held by `CTR` or `IST`
would be held by a Position that no longer exists. Between the deploy and step 3 Ankara has no airspace. The wire protocol changes, so the order is
the usual one: merge, tag, approve the Deploy ("Wire protocol and the deploy gate"). Then, on the server in `/opt/sourcedcs/infra`:

1. **Copy the areas** (`openaip-cache/sectors-2026-12-23/fir-outlines-Syria.json` on the maintainer's machine, 82 areas; the file of the build before it is the way back):
   ```bash
   scp /home/nklx/dev/personal/openaip-cache/sectors-2026-12-23/fir-outlines-Syria.json sdcs-prod:/tmp/   # on your machine
   docker compose cp /tmp/fir-outlines-Syria.json sot:/tmp/fir-outlines-Syria.json
   ```
2. **Dry run.** The replaced areas are the 17 of the build before (every Center area now stored):
   ```bash
   R=$(docker compose exec -T sot node -e "fetch('http://127.0.0.1:3100/v1/airspaces/all',{headers:{authorization:'Bearer '+process.env.SOT_KEY_ADMIN}}).then(r=>r.json()).then(a=>console.log(a.value.filter(x=>x.record.kind==='JURISDICTION'&&!['ADANA-MTMA','INCIRLIK-CTR'].includes(x.record.airspaceId)).map(x=>'--replace '+x.record.airspaceId).join(' ')))")
   docker compose exec -T sot node tools/import-outlines.ts --file /tmp/fir-outlines-Syria.json $R        # 17 deletes, 82 puts, sends nothing
   ```
3. **Import**: the same command with `-e SOT_ACTOR_NAME=<your name>` after `exec -T` and `--go` at the end. `--resume` finishes a stopped one.
4. **The frequencies**: 57 records; one that is stored already is kept. `LTAA15L` keeps `LTAA/CTR` and `LTAA/CTR-VHF`.
   ```bash
   docker compose exec -T sot node tools/import-station-frequencies.ts tools/frequencies-ankara.json
   docker compose exec -T -e SOT_ACTOR_NAME=<your name> sot node tools/import-station-frequencies.ts tools/frequencies-ankara.json --go
   ```
   Istanbul's `LTBB/CTR` is read by nobody now: delete it (`tools/send.ts frequencies all '{"op":"delete","key":"LTBB/CTR"}'`).
5. **Check** in CRC: the sign-on map shows 21 numbered sectors, `LTAA1` to `LTAA21`; sign on at `LTAA15`, and the RADIO panel shows 119.425 and 380.250.

To go back: the older release of crc-sync and CRC, and step 2 and 3 with the file before (its 17 areas in, the 82 out).

### Ankara's sector names (ADR 0206, amended 2026-12-26)

`S15U` becomes `LTAA15U`, in crc-sync, CRC and the SOT's records. Do it with nobody controlling and right before DCS restarts: a flight held by an old
name is held by a Position that no longer exists until the mission reset ends it. Merge, tag, approve the Deploy. Until step 2 Ankara's sectors have
no airspace and no frequencies. Then, on the server in `/opt/sourcedcs/infra`:

1. **Dry run**: it lists the areas and frequencies it would change, and sends nothing.
   ```bash
   docker compose exec -T sot node tools/rename-sectors.ts
   ```
2. **Rename**: `docker compose exec -T -e SOT_ACTOR_NAME=<your name> sot node tools/rename-sectors.ts --go`. After a stop, the same again does the rest.
3. **Restart DCS**, so that the mission reset ends the old flights.
4. **Check** in CRC: sign on at `LTAA15`; the RADIO panel shows 119.425 and 380.250, and the scope says `15L`.

To go back: the older release of crc-sync and CRC, and step 2 with `--go --back`. The area files in `openaip-cache/` built before this day carry the old
names: rebuild one with `tools/fir_outlines/` before importing it again.

### Konya (ADR 0212)

After crc-sync with `KONYA` is up, with nobody controlling. Until step 3 its Positions have no airspace. In `/opt/sourcedcs/infra`:

1. **Copy the areas**: `openaip-cache/konya-2026-12-24/fir-outlines-Syria.json`, 84 areas, as in "Ankara's sectors" step 1. Against the build before it, only
   `LTAA-9L-E` changed (it leaves Konya's two out), and `KONYA-CTR` and `KONYA-MTMA` are new.
2. **Dry run**: it must name one delete and three puts. An area stored as the file has it stays, but only when it is named, so name every code but the new two:
   ```bash
   R=$(docker compose exec -T sot node -p "JSON.parse(require('fs').readFileSync('/tmp/fir-outlines-Syria.json','utf8')).areas.map(a=>a.record.airspaceId).filter(c=>!c.startsWith('KONYA-')).map(c=>'--replace '+c).join(' ')")
   docker compose exec -T sot node tools/import-outlines.ts --file /tmp/fir-outlines-Syria.json $R
   ```
3. **Import**: the same with `-e SOT_ACTOR_NAME=<your name>` after `exec -T` and `--go` at the end; `--resume` finishes a stopped one.
4. **The frequencies**, eight records; approach's 362.3 is Incirlik approach's too, on purpose. The ATIS goes on the air on 233.4 and 124.325 as soon as they are in:
   ```bash
   docker compose exec -T -e SOT_ACTOR_NAME=<your name> sot node tools/import-station-frequencies.ts tools/frequencies-konya.json --go
   ```
5. **The drawn chart** has Konya's zone and MTMA too: read the charts again with `--owned "LTAN CTR" --owned "Konya MTMA"` ("The charts") and import them.
6. **Check** in CRC: Konya is on the sign-on map; sign on as `KY_AP` and `KY_LC`; an aircraft parked on 01L in DCS stands on the drawn runway.

## Stereo routes (ADR 0187): with the v2.6.0 release

The squadron's stereo routes are SOT records (`routes.stereo`); crc-sync no longer reads a file. Do it before crc-sync's
recreate: a `state/efsp-stereo-routes.json` in the `crc-sync-state` volume stops its start-up.

1. **Put the four routes** (as admin; the values are the ones `sot/tests/fixtures/routes/stereo-routes.json` holds,
   which also carries each route's description, optional, never shown or filed):
   ```bash
   cd /opt/sourcedcs/infra
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts routes stereo '{"op":"put","key":"KEMER1","record":{"route":"DCT KEMER DCT ERGEP/D1+00 ERGEP DCT KEMER DCT DAN LTAG","departure":"LTAG","destination":"LTAG","altitude":{"unit":"F","value":"220"},"active":true}}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts routes stereo '{"op":"put","key":"MANAZ2","record":{"route":"DCT MANAZ DCT ERGEP/D1+00 ERGEP DCT MANAZ DCT DAN LTAG","departure":"LTAG","destination":"LTAG","altitude":{"unit":"F","value":"220"},"active":true}}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts routes stereo '{"op":"put","key":"MANAZ3","record":{"route":"DCT MANAZ DCT MUT/D1+00 MUT DCT MANAZ DCT DAN LTAG","departure":"LTAG","destination":"LTAG","altitude":{"unit":"F","value":"220"},"active":true}}'
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts routes stereo '{"op":"put","key":"TARSU4","record":{"route":"DCT TARSU DCT MUT/D1+00 MUT DCT TARSU DCT DAN LTAG","departure":"LTAG","destination":"LTAG","altitude":{"unit":"F","value":"220"},"active":true}}'
   ```
   Each prints `seq <n>`. A change later is the same `put` with the new record; `"active": false` keeps a route and stops
   offering it; `{"op":"delete","key":"KEMER1"}` removes it.
2. **Delete crc-sync's old file**, if the volume has one:
   ```bash
   docker compose run --rm --no-deps --entrypoint sh crc-sync -c 'rm -f /app/state/efsp-stereo-routes.json'
   ```
   Unset `CRCSYNC_EFSP_STEREO_ROUTES_PATH` in `infra/.env` if it is there: set, it too stops the start-up.
3. **Every Incirlik facility copy in `state/` needs the `file` key** (the Positions that may file a plan, beside `create`; shipped: every one): a copy
   without it stops start-up, naming the file. The shipped file has it.
4. **Check**: in CRC, signed on at OPS, FILE in the STRIPS head offers the four; a filing shows in the website's
   flight plan list, and at CD 45 minutes before its time.

## The mission's weather and the automatic ATIS (ADR 0188, 0189): with the v2.6.0 release

The SOT reads the mission's weather at every load (`sim.weather`); crc-sync works out each field's observation, picks the
runway into the wind at the mission's start and runs the ATIS itself on the SOT's `<ICAO>/ATIS` and `<ICAO>/ATIS-VHF`
records. No client loop, no `POST /api/atis-transmit`, no `apt-config`.

- **Nothing to migrate.** The new SOT migrations (`sim/0002_weather.sql`, `weather/0001_weather.sql`) run at start.
- **A leftover `state/apt-config.json`** is not read; crc-sync logs one warning naming it
  (`docker logs crc-sync 2>&1 | grep apt-config.json`). Its frequencies were moved to the SOT (ADR 0171); delete the file
  when convenient.
- **Cloud presets** (once, after the first deploy of v2.6.0). A mission with a DCS cloud preset (`Preset7`,
  `RainyPreset1`, …) has its sky unknown until the preset has a record, and its ATIS stays off the air with
  `no preset record`. The 34 presets DCS offers are shipped, converted from DCS's own `Config/Effects/clouds.lua`
  (H314); put them all:
  ```bash
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-cloud-presets.ts
  ```
  It prints `weather.cloud-presets 34`. It runs only into an empty item (exit 2 otherwise, nothing sent); `--resume`
  finishes a run that stopped part way. One preset changed later by hand (layers relative to the mission's cloud base,
  cover `FEW`/`SCT`/`BKN`/`OVC`, metres; precipitation `NONE`, `RAIN`, `THUNDERSTORM`, `SNOW` or `SNOWSTORM`):
  ```bash
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts weather cloud-presets \
    '{"op":"put","key":"Preset7","record":{"layers":[{"cover":"SCT","baseOffsetM":0,"thicknessM":300},{"cover":"BKN","baseOffsetM":1200,"thicknessM":600}],"precipitation":"NONE"}}'
  ```
  **Presets stored before 2026-12-22** lack the rain's visibility and the allowed cloud base (ADR 0188); until they are
  renewed, the ATIS says the mission's own visibility in rain. Before the deploy, check that none was changed by hand
  (it prints `weather.cloud-presets 34`; it names a changed one, which must be decided on first):
  ```bash
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-cloud-presets.ts --resume
  ```
  After the deploy, delete them and import again. Meanwhile a preset mission's ATIS is off the air (`no preset record`):
  ```bash
  for p in $(docker compose exec -T sot node -p \
      "Object.keys(JSON.parse(fs.readFileSync('tools/cloud-presets/shipped.json'))).join(' ')"); do
    docker compose exec -T -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts weather cloud-presets \
      "{\"op\":\"delete\",\"key\":\"$p\"}" || break
  done
  docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-cloud-presets.ts
  ```
  When DCS changes its presets, a developer converts the new file
  (`node tools/cloud-presets/from-clouds-lua.ts <clouds.lua> > tools/cloud-presets/shipped.json` in `sot/`) and ships it.
  Missions with the older (non-preset) clouds need none.
- **Hand checks, done 2026-12-21 on the server** (ADR 0188): the wind's direction is read right, the manual fog follows
  its timeline. Still to refine: the visible cloud bottom sits about 1,000 ft above what the ATIS reports (`Preset9`).
- **A field's ATIS off the air** says why in the airport panel: `no frequency`, `no preset record`,
  `no mission time`, `no variation`, `no runway in use`, `not in mission`, or the weather's reason (`no weather`, `weather unreadable`:
  `docker logs sot 2>&1 | grep weather` names the field).

## The published points (ADR 0193): once after the first deploy, then at a new AIRAC cycle

The waypoints of AIP Türkiye are SOT records (`points.published`). Until the first import there are none, and routes know only
the mission's points, as before. The data never goes into the repo: keep the PDF and the JSON file outside it. Send a cycle when
nobody is controlling.

1. **Download ENR 4.4** (the English PDF) of the cycle in force from the AIP Türkiye website.
2. **Read it**, on your machine, in the repo root:
   ```bash
   nix develop -c python3 -I tools/airac_points/read.py ~/aip/LT_ENR_4_4_en.pdf ~/aip/points-tr.json
   ```
   It prints the number of points, how many are on a boundary, and the cycle: check the cycle against the PDF. A row it cannot
   read stops it, naming the row (exit 1, no file written): the document has a form the reader does not know yet, and
   `rows.py` must learn it.
3. **Copy the file into the sot container**:
   ```bash
   scp ~/aip/points-tr.json sdcs-prod:/tmp/points-tr.json
   ssh sdcs-prod
   cd /opt/sourcedcs/infra
   docker compose cp /tmp/points-tr.json sot:/tmp/points-tr.json
   ```
4. **Compare.** This sends nothing:
   ```bash
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-points.ts /tmp/points-tr.json
   ```
   It lists every point added, moved (with the distance), changed and removed, then the totals. `<name> held by <source>` is a
   point another source has already: it stays as it is. A file that removes more than a fifth of the points stops with exit 2:
   look for a broken read first; `--allow-removals` lets it through.
5. **Send it**: the same command with `--go`. It ends with `sent <n> changes`. At the SOT's first refusal it stops (exit 1); run
   it again for the rest.
6. **Check**: in CRC, Airspaces, tick Points: the points are on the map.
   `docker compose logs crc-sync | grep "published point"` names the mission's points that are more than 1 NM from the
   published ones; the mission's place is used.
7. **Remove the copies**: `rm /tmp/points-tr.json` and `docker compose exec -u root sot rm -f /tmp/points-tr.json`.

## The charts (ADR 0202): once after the first deploy, then at a new AIRAC cycle

The TMAs, control zones, airways, navaids and special areas of AIP Türkiye. Until the first import the maps have none. The data never goes into the
repo. Send it when nobody is controlling.

1. **Download** ENR 2.1, 3.1, 3.2, 4.1, 5.1, 5.5 and AD 2 of each airfield from the AIP Türkiye website, and turn each into text:
   `pdftotext -layout <pdf> ~/aip/text/enr2_1.txt` (`enr3_1`, … and `ad/<ICAO>.txt`).
2. **Read them**, in the repo root:
   ```bash
   python3 -I tools/aip_charts/read.py ~/aip/text ~/aip/out --theater Syria --box 29.5,34.3,41.5,40.6 --cycle <AIRAC date> \
     --owned "LTAG CTR" --owned "Adana MTMA" --owned "LTAN CTR" --owned "Konya MTMA" --controller LTAF=AP --controller LTDB=AP --controller LTD-13=AP \
     --controller LTAITA=LTAA7L --controller LTD-8=LTAA9L --controller LTD-30=LTAA9L --controller LTD-33=LTAA16L
   ```
   `--owned` is what a Position's airspace in the SOT draws already; `--controller` names who makes the areas of that code hot: Incirlik's approach round Adana, elsewhere the
   low Center sector the area lies in (human, 2026-12-23). It prints every
   entry it left out with the reason. Compare a few outlines with the PDF.
3. **Copy** `charts.json`, `navaids.json` and `areas.json` into the sot container, as in "The published points".
4. **Compare**, then the same commands with `--go`:
   ```bash
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-charts.ts /tmp/charts.json
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-points.ts /tmp/navaids.json
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-outlines.ts --file /tmp/areas.json
   ```
   An area that is stored already stops the last one: `--replace <code>` for each that changed.
5. **Check**: sign on in CRC again; a Center map has the TMAs and navaids, and the airways with SETTINGS, MAPS, Airways.
6. **Remove the copies** from the server and the container.

### Minimum altitudes (ADR 0209)

An approach's minimum vectoring altitudes are a picture in the AIP (`AD 2 <ICAO> MRVC`), so they are typed in by hand, once per new chart. The SOT must know the kind
`MINIMUM_ALTITUDES` first: deploy, then import.

1. **Type the chart** into a file outside the repo; `tools/aip_charts/mva.py` says how. Radials as printed, with the variation printed on the chart.
2. **Make it**: `python3 -I tools/aip_charts/mva.py ~/aip/ltag.json ~/aip/mva.json`. It stops at an overlap, a hole or a number outside its sector, and prints what each
   altitude leaves over DCS's ground. A published chart may leave less than 1,000 ft beside a sector's edge: that is marked, not refused.
3. **Import** `mva.json` as `charts.json` in steps 3 and 4 above.
4. **Check** in CRC: an Approach map shows the sectors with their numbers in hundreds of feet. Compare them with the PDF.

### The approaches (ADR 0216)

What a simulated aircraft flies an instrument approach by. The figures are published data: the file stays out of the repo.

1. **Type each chart** into one file `{ "source", "cycle", "approaches": { "LTAG/23/TAC": { ... } } }`; `sot/src/domains/approaches/validate.ts` says what a chart
   holds, `sot/tests/helpers/invented-approach.ts` is an example. An ILS chart with `or LOC` in its title is one record, `ILS`.
2. **Look at it**: `node crc-sync/tools/approach-map.js <file> <out.html>` draws every procedure as it would be flown, beside the runway. Compare with the chart.
3. **Copy** the file into the sot container, as in "The published points", then compare and send:
   ```bash
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-approaches.ts /tmp/approaches.json
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-approaches.ts /tmp/approaches.json --go
   ```
4. **Check** crc-sync's log: a chart that does not lead to its runway end, or that the facility file's `approaches` does not list, is named there and not used.
5. **Remove the copies** from the server and the container.

## The traffic (crc-sync ADR 0194): switching the overflights on

Simulated airliners and military transports cross the Centers. As shipped there are none. As shipped they are
on the scope only; to have them in DCS too, see the end of this section.

1. **The points.** The published points must be in the SOT (above). Then add the made-up ones for the neighbours' airspace; the
   file is in the image. Look first, then send:
   ```bash
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-points.ts tools/points/made-up.json
   docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/import-points.ts tools/points/made-up.json --go
   ```
   They have the source `MADE-UP`, so a new AIRAC cycle never touches them. A real list of a neighbour's points replaces them one
   day: delete them then, with `tools/send.ts`.
2. **Facility copies.** The Centers see at cruise through the `radarSites` of the shipped facility files and the selector
   `{ "kind": "enroute" }` in `positionRadars`. A copy `state/efsp-facility-<name>.json` replaces the shipped file whole: add
   both to it, or delete the copy.
   **Ankara's VHF.** Airliners call on VHF, and Ankara's own (`LTAA/CTR-VHF`) is a record of its own beside the UHF one. Put it once:
   `docker compose exec -e SOT_ACTOR_NAME=<your name> sot node tools/send.ts frequencies all '{"op":"put","key":"LTAA/CTR-VHF","record":{"mhz":119.425},"expect":"absent"}'`
3. **The setting.** Write `/app/state/traffic.json` in the `crc-sync-state` volume with what differs from `config/traffic.json`,
   for example `{ "flights": 6 }`, and `docker compose restart crc-sync`. `flights` is about how many are inside the Facility
   `inside` at once. An unknown key, a value that cannot be flown or an `inside` that is no Facility stops start-up, naming it.
4. **Check.** The first flight comes after about a minute, the number after about half an hour. `docker compose logs crc-sync | grep "no traffic"`
   says why there is none: no mission, no airspace, no transition altitude, or no route from the points.
   `automatic controller refused` is a word the automatic Center typed that was refused: once per flight and reason.

**Off again**: `"flights": 0` (or delete the file) and restart. Flights in the air go on to the edge and end there. To have them
gone at once, stop crc-sync, delete `state/traffic-flights.json` too, start it, and drop the strips that are left by hand.

`state/traffic-flights.json` is where the aircraft are and what they have flown over. It is strict like the other state files: a broken one stops start-up,
naming it. Delete it then; the strips left without an aircraft are dropped by hand.

### The overflights as aircraft in DCS (ADR 0197)

Inside the map (`terrainExtent` of the theater's SOT record) DCS can fly them, so that players see them.

1. **The mod.** The DCS server needs the Civil Aircraft Mod. A player without it can join and sees another aircraft in its place.
2. **The setting.** Add `"dcsGroups": "CRC"` to `state/traffic.json` and restart crc-sync. The groups are then named `CRC-<id>`.
   **Every crc-sync on the same DCS server needs a name of its own**: one removes groups of its name it does not know. A local
   test stack never takes the production name.
3. **Check.** `docker compose logs crc-sync | grep "traffic flight"`: `is in DCS`, `left DCS`, `was lost in DCS` (shot down: its
   controller drops the strip, the automatic Center after 5 minutes). `did not appear in DCS` means the spawn failed; `DCS did not do it` before it says
   why. Usually the type is unknown there: the mod is missing or was renamed (`dcsType` in `config/traffic.json`). The flight goes
   on simulated and is tried again.

**Simulated only again**: first set `flights` to 0 and leave `dcsGroups` until the last flight has left, then set `dcsGroups` to
null. With the name gone, crc-sync no longer knows aircraft left in DCS: they stay until the mission restarts.

### Arrivals: switching a field on (ADR 0218)

Aircraft that come to land by themselves. As shipped none do.

1. **The charts** of the field are in the SOT ("The approaches" above), and the points ("switching the overflights on", 1).
2. **The setting.** `arrivals` in `state/traffic.json` replaces the shipped list whole, so write every field that is to have any:
   `{ "arrivals": [{ "field": "LTAG", "perHour": 2, "most": 3, "types": ["C17", "K35R", "C130", "E3TF"] }] }`, then restart crc-sync.
   `most` is how many are on their way at once. `dcsGroups` must be set too: only DCS can land an aircraft.
3. **Check.** `docker compose logs crc-sync | grep "no arrivals"` names the field and why it gets none: no runway in use with a published approach, a start fix
   nobody knows, no way from the points. It is logged once, until one came.

**Off again**: `"perHour": 0` and restart. Those on their way still land.

### Ground traffic and departures: switching a field on (ADR 0221)

Arrivals taxi where the strip says, and aircraft leave by themselves. As shipped nothing of it happens.

1. **The DCS side.** Install `tools/dcs-ground` on the DCS machine (its README). `docker compose logs crc-sync | grep "on the ground"`: `aircraft are moved on the ground`, or why not.
   `DCS has other parking places than the field's file`: a DCS update numbered them anew. Nobody is moved there until the file is made again (below).
   **Once, before the deploy that brings this version:** the flights' state files get a new shape that an older crc-sync does not read. Keep a copy, or going back means losing the strips:
   `docker run --rm -v "$(docker volume ls -q | grep crc-sync-state)":/s:ro -v "$PWD":/b alpine tar czf /b/crc-sync-state-before-ground.tgz -C /s .`
2. **Arrivals** taxi over our taxiways from then on, at every field with a `config/ground/<field>.json` (shipped: LTAG), for every type with a `size` in `config/traffic.json`.
3. **Departures.** In `state/traffic.json`: `{ "departures": [{ "field": "LTAG", "perHour": 2, "most": 2, "types": ["C17", "C130"], "to": ["ETAR", "LICZ"] }] }`, then restart crc-sync. The list replaces the shipped one whole. crc-sync
   must reach the SOT: it files the plans there.
4. **Check.** `grep "no departures"` says why a field gets none: a player on the ground, not one runway end in use for departures, no free parking place, nobody is moved. `DCS does not take off from that runway end`: DCS uses the other one until
   the mission is loaded again; pilots refuse the end. `no way over the taxiways` names a place the file does not reach.

**Off again**: `"perHour": 0` and restart; those on the ground still leave. Without the hook (`install.ps1 -Remove`) DCS taxis the arrivals again.

**A field's taxiways**: `crc-sync/tools/taxiways/build.js` puts them together from two files (options in its head). `--osm`: on overpass-turbo.eu, `[out:json];way["aeroway"~"runway|taxiway|taxilane"](around:4000,<lat>,<lon>);out geom;`, exported as raw
data. `--spots`: DCS's list of stands (`terrain.getStandList` in the hook environment: number, place, width, length, shelter), each with the `Term_Index` of the nearest place of `Airbase:getParking()`. That list names no shelter at Incirlik: mark each place with a `HANGAR…` scenery object
within 12 m (`world.searchObjects`) `"shelter": true` in the finished file.
`--shift`: how far DCS's runway thresholds lie from the real ones. Watch one aircraft on each taxiway: DCS's scenery is not always where the map has it.

**A new field** needs, and nothing in the code: an entry with its runway ends in a facility file, each end's `approaches`; its charts in the SOT; the
theater's `terrainExtent` around it; parking places in DCS for the types sent there, on a field of the side the aircraft are on or a neutral one; one
runway, or parallel ones DCS does not mix up. A type needs an `approach` in `config/traffic.json`. Watch the first landings.

## The pilots' voices (crc-sync ADR 0196): before the first deploy

The simulated pilots talk on SRS where a human works a Position. `piper/` makes the speech; without traffic nobody talks.

1. **The image first.** As with `sot`, it must exist and its GHCR package must be public before a deploy pulls it, or the whole
   deploy fails. Merge, wait for `piper-docker.yml` to push `ghcr.io/niknam3/sourcedcs/piper`, do not approve the deploy yet. On
   GitHub: Packages, `sourcedcs/piper`, **Package settings**, **Change visibility**, Public. Then approve the newest Deploy.
2. **Room.** The image is about 790 MB on the disk; the container is held to 512 MB of memory and uses about 300. `free -m` and
   `df -h` first.
3. **Frequencies.** Civil pilots talk on the Position's VHF frequency, military ones on UHF, both on the only one there is. Each
   Center needs its VHF frequency in the FREQUENCIES panel, or airliners talk on UHF. A Position with none has silent pilots
   (`no frequency for the pilots`).
4. **Check.** `docker inspect --format '{{.State.Health.Status}}' piper` is `healthy`. Sign on at a Center with traffic: `CRC PILOTS`
   is in the SRS client list, a flight sent to you calls, and a typed altitude is read back a few seconds later. With two
   linked frequencies the call is on both, once.

**Off:** `CRCSYNC_PIPER_URL=` (empty) in `infra/.env`, then re-run the Deploy workflow; that silences the ATIS too (ADR 0189). **Settings:** `/app/state/voices.json` in the
`crc-sync-state` volume with what differs from `config/voices.json` (for example `{ "military": { "speed": 1.4 } }`), then
`docker compose restart crc-sync`. An unknown key or a value that cannot be used stops start-up, naming it. A new airline in
`traffic.json` needs its spoken name under `telephony`, or its letters are spelled.

**Silent?** `docker compose logs crc-sync | grep voices`: `no text to speech` (piper down), `no gap on the frequency, or no SRS`,
`no frequency for the pilots`, `no words for an instruction`. Each is logged once, until it works again.

## The PAR (crc-sync ADR 0190): with the v2.6.0 release

`config/par.json` lost `defaultGlideslopeDeg` (the glidepath angle is each runway end's `par` in the facility file), and
an unknown key in a tuning layer stops start-up: a `state/par.json` that still carries it must be corrected or deleted.
A `state/efsp-facility-incirlik.json` copy needs the ends' `par` and the routes `PAR → GC`, `PAR → LC`, `PAR → AP`, or
Incirlik has no PAR. Checked 2026-12-21 (read only): prod's `state/` has neither file, so nothing to do.

## State-model switch-over (crc-sync ADR 0177): before the release

The state-model crc-sync (ADR 0177, v2.6.0, protocol 11) runs a new flight store and refuses the old model's files.
Strict `state/` (ADR 0095) has no migration, so read the running server's `state/` first (read only):

```bash
cd /opt/sourcedcs/infra
docker compose exec -T crc-sync ls /app/state                                   # efsp-board.json? facility copies?
```

Start-up stops, naming the file, on each of these:
- **`state/efsp-board.json`** (the old Board): "run tools/split-board.js, then delete it". The steps below.
- **an old-format facility copy** (`state/efsp-facility-*.json` with `bays`, `departureHandoff`, `arrivalFrom`,
  `handBack`, `runwayStatus`, `receivers`, `standingReleases`, … : "old facility format (ADR 0177): rewrite the file"):
  delete it (the shipped file applies) or rewrite it ("Adding or removing a Facility" below). The carrier and tactical
  files are gone (H204): a copy of either stops start-up too.
- **a `state/alerting.json` layer** with a `conformance`, `airspaceEntry`, `tofiRegime` or `handoff` section (gone
  since the stage 4 alerts) stops start-up naming the key: delete the section, or the file if nothing else is in it.
  Check before the deploy: `docker compose exec crc-sync cat /app/state/alerting.json` (no file: nothing to do).

The switch-over: the running crc-sync writes `efsp-board.json` on every change, so it is stopped and split only
once the release's Deploy run is waiting for approval ("Approving a deploy"). **crc-sync is down from step 3 until you
approve that run** and its deploy recreates crc-sync: a few minutes if you approve right after the split. Do it when
nobody is controlling.

`split-board` loads the facility files the new crc-sync would load, `state/` copies included: an old-format
`state/efsp-facility-*.json` makes it refuse ("old facility format") before anything is split, so correct or delete
the facility copies (list above) first.

1. Merge to `main` and approve its Deploy run: the new sot and website must be there for "Moving the airspaces" above, so
   do that section's steps 1 and 2 before the approval and 3 to 6 after it. The gate holds crc-sync (protocol 11 against
   the published 10): the old one keeps running.
2. Tag `crc-desktop-vX.Y.Z` from `main` ("Wire protocol and the deploy gate"). Wait until the release run is green
   (both installers published, `verify-published`) and the `crc-sync-docker.yml` run it dispatches has built: its
   Deploy run is now "Waiting". That build is from the same `main` commit, so its image is the same `sha-<7>`.
3. Stop crc-sync and split the Board's non-flight parts (the beacon codes, each ON_REQ runway end as a REQUIRED release switch) into `efsp-stores.json` and a fresh `flight-world.json`.
   Flights, Strips, requests and old release requests are not carried (H201's fresh start), and the airspaces are in the SOT by now:
   ```bash
   cd /opt/sourcedcs/infra
   docker compose stop crc-sync
   VOL="$(docker volume ls -q | grep crc-sync-state)"
   NEW=ghcr.io/niknam3/sourcedcs/crc-sync:sha-<short commit of the tagged release>   # the image the Deploy run will start
   docker pull "$NEW"
   docker run --rm -v "$VOL":/app/state "$NEW" node tools/split-board.js /app/state
   ```
   It must be the new image (its `tools/split-board.js` and its shipped facility files). It also carries each old
   runway status (CLOSED, works, inspection) onto its runway place, keeping only the state (who closed it and why, the
   last inspection and the PAR values are not carried); and copies the old audit log (`efsp-mutations.jsonl` and its day segments) unchanged to
   `flight-archive/efsp-mutations-pre-0177/` (the live log stays where it is; nothing writes it any more). It prints the REQUIRED
   ends, the runway statuses carried and the audit files copied; read that output before step 4.
   It refuses, writing nothing and never touching the old file:
   - when a target exists (`efsp-stores.json`, `flight-world.json`, `flight-archive/efsp-mutations-pre-0177/`) or
     `efsp-board.json` is missing;
   - "release mode at <id>, which is no runway end of the facility files": remove that key from `releases.modes` in
     `efsp-board.json` and run it again;
   - a runway status for a runway the facility files cannot place, or one several fields have, or an unknown status
     (the runway is named): remove that runway's entry from `runwayStatuses` in `efsp-board.json` and run it again
     (set the status again by hand after the release).
4. Keep the old Board for reference, then delete it:
   ```bash
   docker run --rm -v "$VOL":/s alpine sh -c 'cp /s/efsp-board.json /s/efsp-board.json.pre-0177 && rm /s/efsp-board.json'
   ```
   (`efsp-board.json.pre-0177` is not read by anything.)
5. Approve the waiting Deploy run ("Approving a deploy"). Its deploy starts the new crc-sync on the split files. Never
   `docker compose up -d` by hand. If the gate holds crc-sync, it stays stopped: the old image cannot read the split
   files, so restore `efsp-board.json.pre-0177` as `efsp-board.json` and delete the two new files before
   `docker compose start crc-sync`. The rollback leaves `flight-archive/efsp-mutations-pre-0177/`: the old model does
   not read it, but a later `split-board` refuses while it exists, so delete it before splitting again.
- **Check after the release:** on the map, **Airspaces ▾ → KIND → JURISDICTION** shows the Incirlik control zone, its RAPCON area and the
  Center's, under the codes given in "Moving the airspaces"; without the Center's nothing is handed to it. The log names no
  area with a Position that no facility file has;
  a runway that was closed (or under works or inspection) still is;
  `state/flight-world.json` exists and its `places` hold `REQUIRED` for each end that was ON REQ; the log shows no
  start-up refusal. No area can go hot until one is made on the website as a MOA, restricted, warning or ATCAA area.

## Adding or removing a Facility, such as an airfield (crc-sync ADR 0172, format ADR 0177)

A Facility is one `efsp-facility-<name>.json` file in the state-model format (`crc-sync/src/facility/schema*.js`;
DES-STATE-MODEL §6.4). No client release is needed: crc-desktop reads the Facilities, their Positions and roles from
the snapshot. Start from a shipped file (`config/efsp-facility-incirlik.json` for an airfield,
`…-center.json` for a Center).

- **Adding.** Put the file in the facility directory (`CRCSYNC_EFSP_FACILITY_DIR`, default `state/`, the
  `crc-sync-state` volume) and run `docker compose restart crc-sync` (it keeps the container, so it is not the
  recreate the Deploy workflow owns). A file that is not valid stops start-up, with the file and `<key>: <reason>` in
  the log.
- **The keys** (all required unless marked optional):
  - `facility`: the id, upper-case letters, digits and underscores, a letter first (`KONYA`).
    `displayOrder`: a positive integer, unique; a server-only file uses 100 or more.
  - `positions` (ids unique across every file: prefix them, `KY_LC`; a Center's numbered sectors are its four-letter
    code, the number and the layer, `LTAA15L`, with `positionLetters` the same without the code, `15L`; no two Centers
    have the same code, Ankara has `LTAA`), `positionRoles` (every Position, roles of
    `authority/roles.js`), `sections` (every Position: `outbound`, `inbound`, `transit`, or `{ "outbound": { "groupBy":
    "runwayEnd" } }`), `create` (who may make a flight by hand; may be `[]`).
  - `fields` (`{}` for a Center): per ICAO `towered`, `positions` (the Positions working it: every surface owner, and
    every Position of the file works at least one field), `surface: { movementArea, runways }` (towered only: GC's and
    LC's halves), `runways: [{ id: "05/23", ends: { "05": End, "23": End } }]`, End = `threshold { lat, lon }`,
    `headingTrue`, `fafNm` (the FAF's distance from the threshold, or null), `luaw { nightIntersections, notVisible,
    departurePointVisible }` (towered only; 3-9-4 e-g). The two ends of a runway must face each other (headings within
    10° of reciprocal, thresholds at least 300 m apart). A field is named by one file only.
  - `transfers`: the routes inside the Facility, `{ from, to | outside, flow, controlAt?, frequency?, release?, when?,
    separation? }` (every route is an offer the receiver accepts, H205). At most one `release: true` route per runway
    owner (its `to` owns the release of that field's ends).
  - `outbound` / `inbound`: the halves a route **between** Facilities is made of: `{ "<pos>": { released, frequency } }`
    for a sender, `{ "<pos>": { controlAt } }` for a receiver. No file names another Facility: the receiver is the owner
    (with an `inbound` half) of the next jurisdiction area along the track (the areas are in the SOT, ADR 0182).
  - `consolidation`: who is offered an unstaffed Position's hat, in order, **this file's Positions only**.
  - `positionClasses`, `positionLetters`, `positionRadars`; optional `radarSites` (the Center's long-range radars, `{ id, name, lat, lon, elevM }`), `airportSurfacePositions` (must equal the union of
    the fields' surface owners), `frequencyOwners`, `positionServices`, `singleFrequencyApproach`, `modeCIntruder`,
    `planFields` (absent: every towered field), `planPostLeadMin`, `planPurgeMin`.
  - `ships` (optional, ADR 0219, 0223): per ship `dcsType` (her DCS unit type, `CVN_72`; the mission may hold only one of it, else none is
    measured and the log says so), `positions` (the Positions working her) and `deck: { landingAreaDeg, shape, catapults: { "1":
    { clearOfLandingArea }, … } }`. `shape` is metres ahead and right of her middle, as in the test ship
    (`crc-sync/tests/fixtures/facility-s2/efsp-facility-carrier.json`). A ship is named by one file only and never spelled like a field.
    `CARRIER` ships one, CVN72: "The carrier and FACSFAC" below. Removing a ship is as removing a field, below.
- **Across files** start-up refuses: one id, `displayOrder` or Position id in two files; one field or frequency owner
  in two files; an `outside` agency spelled like a Position; a plan field received by two files, or no `"*"` catch-all
  (shipped: the Center) when any file receives a field; a towered plan field with no posting target or two (the one CD
  working it).
- **Its airspace.** A Position that should receive handoffs from another Facility needs a JURISDICTION area it owns and an
  `inbound` half. An admin makes the area on the website's airspace page; the SOT refuses one that overlaps another (ADR 0182).
- **Removing.** crc-sync reads the shipped files in `config/` and the facility directory together; a directory copy
  replaces only the shipped file of the same name.
  - A Facility whose file is only in the facility directory: delete the file and run `docker compose restart
    crc-sync`. If it had fields, start-up then stops ("place <id> is not in any facility file"): the places of
    `state/flight-world.json` keep its fields, runways and ends. There is no tool to drop a place yet: with crc-sync
    stopped, remove those places from the file's `places` by hand, then start it (named in the stage-3 handoff).
  - Deleting a directory copy of a shipped file does not remove that Facility: the shipped file comes back.
  - A shipped Facility goes only with a release that removes its file from `config/`.

## The carrier and FACSFAC (crc-sync ADR 0219 to 0230)

The shipped Facility `CARRIER` holds the ship CVN72 and her Positions, the Facility `FACSFAC` the Center round her. Tactical is still off (H204). `efsp-carriers.json` is no longer read; a state copy of an
old `efsp-facility-carrier.json` stops start-up (delete it). As shipped nothing is ordered in DCS. Before controllers use it:

1. **Airspace.** FACSFAC has air only when the SOT has its three areas (`FACSFAC-E`, `FACSFAC-LOW-C`, `FACSFAC-C`), and the ship has hers only inside them. They come from the build with
   `--nicosia` (`tools/fir_outlines/`), whose output stays outside git (ADR 0222 point 5), through `sot/tools/import-outlines.ts`: first without `--go`, read what it says, then with it. Nicosia's new
   sectors come in the same import and need their facility file `efsp-facility-nicosia.json` in the state directory at the same time.
2. **Frequencies** in the SOT: `FACSFAC/CTR`, `FACSFAC/CTR-VHF` and `CVN-72/STRK`, `/MRSHL`, `/APP1`, `/APP2`, `/DEP`, `/PFLY`. Send the missing ones with `tools/send.ts`.
3. **The mission.** One carrier of type `CVN_72`. To be steered, she and each escort need a DCS group of their own, and the escorts the unit names of the file (`CVN-72 CG1`, `CG2`, `DDG1` to `DDG5`,
   `SSN1`, `SSN2`). A ship with others in her group is shown but not steered. A script of the mission that starts a recovery tanker or moves the ship has to go. So have people and carts
   on a place of the deck plan (`flight/ship/deck/plans/nimitz.js`), if the deck is worked.
4. **Steering and the tanker.** Copy the shipped file to the state directory and set `ships.CVN72.steering.orders` and `ships.CVN72.tanker.orders` to `true`, then restart crc-sync. Two crc-syncs with
   `orders` on one DCS would order the same ships and tankers: never. Back: delete the copy, restart; the ships keep the route they have.

5. **The deck** (ADR 0227). `ships.CVN72.deckPlan.orders` set to `true` in the same copy shows the air wing's cold jets on deck and moves them. First take every static aircraft out of the mission that
   stands on her deck: crc-sync does not know of them, and a player's spot would be shown free with a jet on it. Vehicles and people may stay beside the island. The elevators move only with the mod BAC on
   the server. `airWing` holds the jets, three-digit side numbers, in the order they stand on deck. Back: set `false` and restart crc-sync; the jets shown last stay until the mission restarts.

6. **The rescue helicopter** (ADR 0230). First take the mission's own out, both parts: the trigger "INITIATE RESCUE HELO" (mission start, MOOSE `RESCUEHELO`) and the late activated group "Rescue Helo". Then set
   `ships.CVN72.rescueHelicopter.orders` to `true` in the same copy (a copy made before has no such block: take the shipped file's) and restart crc-sync. It needs `deckPlan`; no static object may stand on elevator 4. Not tried in DCS yet: watch the first
   window, and the log for `WRONG_SPOT`, `NOT_SEEN` and `DID_NOT_LEAVE`. Back: set `false` and restart; one that is there then flies on without orders until the mission restarts.

To see it without DCS: `npm run try-out -- --ship` in `crc-desktop/`.

## Departure releases (crc-sync ADR 0174, on the state model)

The release switch is a place fact of each runway end (`releaseSwitch`: AUTO or REQUIRED), kept in
`state/flight-world.json`, typed `RQD` / `AUTO` on the end by its release owner (the `to` of the field's
`release: true` route, H202). At the switch-over `tools/split-board.js` carries every ON_REQ end as REQUIRED ("State-model
switch-over" above); nothing else is needed. An end goes back to AUTO by itself when its release owner is unstaffed
past the 15 s sign-on grace (H189, H190). The old checks of this section (Strips in HELD or PUSHBACK,
`CLEARANCE_VOID_TIME`, `standingReleases` in a facility copy) went with the Board: a facility copy with
`standingReleases` is an old-format file and stops start-up.

## Filed plans post by adaptation (crc-sync ADR 0175, on the state model)

Filed DD1801 plans post as flight records (`src/flight-runtime/plans/`, H263): an I or Y plan (never Z, never V) for a
Facility's own towered field becomes, inside its window (45 min before the proposed time, real-world UTC, until
`planPurgeMin` past it), a flight HELD by the field's CD, with a minted beacon code. The plan's status
goes back to the SOT (`active`, `closed`, `cancelled`, `purged`) from the outbox in `state/flight-world.json` (ADR 0169,
amendment 2026-12-08). Every field a Facility receives plans for (its `planFields`, else every towered field) needs
exactly one file naming `"*"` (shipped: the Center), checked at start-up. Plans from any other field are pickups
(ADR 0191): HELD by the receiving file's one AP, else its one CTR; a field no file names goes to the owner of the
airspace over it (from the loaded mission and the areas, so nothing posts before both are known), else the `"*"` file;
a ship's plan (`ZZZZ`, `DEP/` a ship) posts nowhere and is logged once. A `state/` facility file that receives a field
it does not tower, or `"*"`, without exactly one AP (or, with none, exactly one CTR) stops start-up. The OPS card queue (`filed-plans` view, `ops-filed` Bay) went with
the old format: a copy that still has a Bay is an old-format file and stops start-up. After a restart nothing posts or
purges until the SOT answers.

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

## More than eleven radios (ADR 0195): before the release

- **Deploy crc-sync first, then tag crc-desktop.** The protocol number does not change, so the deploy gate does not see it: an
  older crc-sync refuses the link groups of a controller with more than eleven linked channels, and nobody is relayed for them.
- One controller can now be several clients in the SRS list: `CRC LC+GC`, `CRC LC+GC 2`. That is no stuck connection.
- Check on the SRS server, with a crc-desktop of 14 radios and a stock SRS client tuned to one frequency of each connection:
  it hears the controller once, on both; it reads the name; the intercom works both ways; going from 14 radios to 9 while it
  talks loses no word; linked frequencies are relayed as before; staffing a Position during a call does not cut it.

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
