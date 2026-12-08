#!/usr/bin/env bash
# sourcedcs-health (docs/wip/DES-NIXOS.md §12), every 5 minutes. Finds the problems and tells Discord, through
# sourcedcs-notify, only what changed, one line each (the webhook's name, sdcs-prod, is the sender):
#   🔴  a problem seen on two runs in a row (a deploy recreating a container lasts seconds, not two runs), told once;
#   🟢  a told problem that is gone;
#   🟠  a container's restart count went up since the last run (a crash Docker recovered from), told at once.
# Problems: a container with restart policy unless-stopped/always that is not running or is unhealthy; the disk
# above 85 %; a certificate in the certbot-certs volume expiring within 14 days.
# State: one line per problem ("p<TAB>id<TAB>runs seen<TAB>told 0|1<TAB>text") and per container
# ("r<TAB>name<TAB>restart count"), written only after a message was sent, so an unsent one goes out next run.
set -euo pipefail
umask 077

STATE="${SOURCEDCS_HEALTH_STATE:-/var/lib/sourcedcs-health/state}"
DISK="${SOURCEDCS_HEALTH_DISK:-/}"
if [ -n "${SOURCEDCS_HEALTH_CERTS+set}" ]; then
  CERTS="$SOURCEDCS_HEALTH_CERTS"
else
  CERTS="$(docker volume inspect -f '{{.Mountpoint}}' infra_certbot-certs 2>/dev/null || true)"
fi
DISK_LIMIT=85
CERT_DAYS=14

declare -A prev_count=() prev_told=() prev_text=() prev_restarts=() now=() restarts=()
if [ -r "$STATE" ]; then
  while IFS=$'\t' read -r kind a b c d; do
    case "$kind" in
      p) prev_count[$a]=$b; prev_told[$a]=$c; prev_text[$a]=$d ;;
      r) prev_restarts[$a]=$b ;;
    esac
  done < "$STATE"
fi

# Containers.
ids="$(docker ps -aq)"
if [ -n "$ids" ]; then
  # shellcheck disable=SC2086  # one argument per id
  while read -r name status health policy count; do
    name="${name#/}"
    restarts[$name]=$count
    case "$policy" in unless-stopped|always) ;; *) continue ;; esac
    if [ "$status" = restarting ]; then
      now[container:$name]="$name keeps restarting"
    elif [ "$status" != running ]; then
      now[container:$name]="$name is down ($status)"
    elif [ "$health" = unhealthy ]; then
      now[container:$name]="$name is unhealthy"
    fi
  done < <(docker inspect -f '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.HostConfig.RestartPolicy.Name}} {{.RestartCount}}' $ids)
fi

# Disk.
use="$(df -P "$DISK" | awk 'NR == 2 { gsub("%", "", $5); print $5 }')"
if [ -n "$use" ] && [ "$use" -gt "$DISK_LIMIT" ]; then
  now[disk:$DISK]="disk $DISK is $use % full"
fi

# Certificates.
if [ -n "$CERTS" ]; then
  for f in "$CERTS"/live/*/cert.pem; do
    [ -e "$f" ] || continue
    domain="$(basename "$(dirname "$f")")"
    end="$(openssl x509 -enddate -noout -in "$f" | cut -d= -f2)"
    days=$(( ($(date -d "$end" +%s) - $(date +%s)) / 86400 ))
    if [ "$days" -lt "$CERT_DAYS" ]; then
      now[cert:$domain]="certificate $domain expires in $days days"
    fi
  done
fi

problems=() resolved=() events=() lines=()
for id in "${!now[@]}"; do
  seen=$(( ${prev_count[$id]:-0} + 1 ))
  told="${prev_told[$id]:-0}"
  text="${prev_text[$id]:-${now[$id]}}"
  [ "$told" = 1 ] || text="${now[$id]}"
  if [ "$seen" -ge 2 ] && [ "$told" = 0 ]; then
    problems+=("🔴 ${now[$id]}")
    told=1
  fi
  lines+=("$(printf 'p\t%s\t%s\t%s\t%s' "$id" "$seen" "$told" "$text")")
done
for id in "${!prev_count[@]}"; do
  [ -z "${now[$id]+set}" ] && [ "${prev_told[$id]}" = 1 ] || continue
  case "$id" in
    container:*) resolved+=("🟢 ${id#container:} is back") ;;
    disk:*) resolved+=("🟢 disk ${id#disk:} is below $DISK_LIMIT % again") ;;
    cert:*) resolved+=("🟢 certificate ${id#cert:} was renewed") ;;
    *) resolved+=("🟢 fixed: ${prev_text[$id]}") ;;
  esac
done
for name in "${!restarts[@]}"; do
  before="${prev_restarts[$name]:-}"
  if [ -n "$before" ] && [ "${restarts[$name]}" -gt "$before" ]; then
    n=$(( ${restarts[$name]} - before ))
    if [ "$n" = 1 ]; then times=once; else times="$n times"; fi
    events+=("🟠 $name crashed and Docker restarted it ($times since the last check)")
  fi
  lines+=("$(printf 'r\t%s\t%s' "$name" "${restarts[$name]}")")
done

if [ $(( ${#problems[@]} + ${#resolved[@]} + ${#events[@]} )) -gt 0 ]; then
  msg="$(printf '%s\n' "${problems[@]}" "${events[@]}" "${resolved[@]}" | sed '/^$/d')"
  sourcedcs-notify "$msg" || { echo "sourcedcs-health: could not send; told on the next run" >&2; exit 1; }
fi

mkdir -p "$(dirname "$STATE")"
printf '%s\n' "${lines[@]}" > "$STATE.new"
mv "$STATE.new" "$STATE"
