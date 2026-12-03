#!/usr/bin/env bash
# sourcedcs-unit-failed <unit>: tells the admin channel that <unit> failed (docs/wip/DES-NIXOS.md §12), run by
# sourcedcs-notify@<unit>. One line with why, in plain words, then the failed run's own log lines (from when the
# unit last started, the last 8), without systemd's routine ones ("Starting …", "Failed with result …").
set -euo pipefail

unit="${1:?usage: sourcedcs-unit-failed <unit>}"
name="${unit%.service}"
result="$(systemctl show -p Result --value "$unit")"

case "$result" in
  exit-code) why="it stopped with an error" ;;
  timeout) why="it ran too long and was stopped" ;;
  signal|core-dump) why="it crashed" ;;
  oom-kill) why="it ran out of memory" ;;
  start-limit-hit) why="it was started too often in a row" ;;
  *) why="result $result" ;;
esac
msg="🔴 $name failed: $why"

# A unit refused for starting too often never ran: the last run's lines belong to a run that went fine.
if [ "$result" != start-limit-hit ]; then
  since="$(systemctl show -p InactiveExitTimestamp --value --timestamp=unix "$unit")"
  lines="$(journalctl -u "$unit" --since "${since:-@0}" --no-pager -o cat \
    | grep -vE '^(Starting|Started|Stopping|Stopped|Finished) |^Failed to start |^See "systemctl status|\.service: (Deactivated successfully|Consumed |Triggering OnFailure|Failed with result|Control process exited|Main process exited|Start request repeated|Scheduled restart)' \
    | tail -n 8 || true)"
  [ -z "$lines" ] || msg+=$'\n```\n'"$lines"$'\n```'
fi

sourcedcs-notify "$msg"
