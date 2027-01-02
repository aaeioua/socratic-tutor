#!/bin/sh
# Updates the install on this computer to the code in this folder: npm run app:update
# Fails unless the new build is the one that runs and answers.
set -eu
cd "$(dirname "$0")/.."

# Every checkout has the same install, but only the main one has its Backups.
if [ "$(git rev-parse --absolute-git-dir)" != "$(git rev-parse --path-format=absolute --git-common-dir)" ]; then
  echo "Run this in the main checkout, not in a worktree." >&2
  exit 1
fi

engine=${CONTAINER_ENGINE:-podman}
# Without the last part, Podman keeps the old build running.
"$engine" compose up -d --build --force-recreate

image=$(sed -n 's/^ *image: *\(localhost\/.*\)$/\1/p' compose.override.yaml)
built=$("$engine" image inspect --format '{{.Id}}' "$image")
# Not with `compose ps`: Podman's can't give one service.
label=com.docker.compose
name=$(sed -n 's/^name: *//p' compose.yaml)
app=$("$engine" ps -q --filter "label=$label.project=$name" --filter "label=$label.service=app")
if [ -z "$app" ]; then
  "$engine" compose logs app >&2
  echo "The app isn't running." >&2
  exit 1
fi
running=$("$engine" inspect --format '{{.Image}}' "$app")
if [ "$running" != "$built" ]; then
  echo "The old build is still running: $running, not $built." >&2
  exit 1
fi

address=http://$("$engine" port "$app" 3000/tcp | head -n 1)
tries=0
# With a password, 401 is the page that asks for it. While the app isn't open, it's a 503.
until curl -s -m 5 -o /dev/null -w '%{http_code}' "$address" | grep -qE '^(200|401)$'; do
  tries=$((tries + 1))
  if [ "$tries" -ge 180 ]; then
    "$engine" compose logs app >&2
    echo "The new build runs, but the app didn't open within three minutes." >&2
    exit 1
  fi
  sleep 1
done
echo "Updated: the new build answers at $address"

# Old builds of this app, over 1 GB each. The last hour's may be another checkout's, still in use.
"$engine" image prune -f --filter label=app=socratic-tutor --filter until=1h >/dev/null ||
  echo "Old builds could not be removed." >&2
