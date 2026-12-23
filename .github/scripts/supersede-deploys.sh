#!/usr/bin/env bash
# One deploy waits for approval at a time, the newest: cancels every older Deploy run for the same server (TARGET, main or
# dev) that has not started to deploy. Any Deploy installs the newest images, so an older waiting one has nothing to add.
# A deploy that runs, or is approved and waits for a runner (job "queued"), is left alone. Never fails: what GitHub
# refuses is a warning, and the older run then only stays in the list.
# Env: GH_TOKEN (actions: write), GITHUB_REPOSITORY, GITHUB_RUN_NUMBER, TARGET. The job names are deploy.yml's.
set -uo pipefail
api="repos/$GITHUB_REPOSITORY/actions"

if ! runs=$(gh api "$api/workflows/deploy.yml/runs?per_page=100"); then
  echo "::warning::could not list the Deploy runs; an older one may still wait for approval"
  exit 0
fi

older=$(jq -r --argjson me "$GITHUB_RUN_NUMBER" '.workflow_runs[] | select(.run_number < $me and .status != "completed") | .id' <<<"$runs")
for id in $older; do
  if ! jobs=$(gh api "$api/runs/$id/jobs"); then
    echo "::warning::could not read Deploy run $id; left as it is"
    continue
  fi
  # Its deploy job waits (for approval: waiting, for its turn: pending), or is not there yet though its first job is done.
  idle=$(jq -r --arg t "$TARGET" '
    [.jobs[] | select(.name == "deploy (\($t))") | .status] as $deploy
    | any(.jobs[]; .name == "supersede (\($t))" and .status == "completed")
      and ($deploy | all(. == "waiting" or . == "pending"))' <<<"$jobs")
  [ "$idle" = true ] || continue
  if gh api -X POST "$api/runs/$id/cancel" >/dev/null; then
    echo "cancelled the older Deploy run $id"
  else
    echo "::warning::could not cancel the older Deploy run $id; reject it by hand"
  fi
done
exit 0
