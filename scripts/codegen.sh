#!/bin/sh
# Remakes convex/_generated: npm run codegen
# Convex's own command needs a running Convex, so this starts an empty one on a
# free port and removes it afterwards. It never touches an install.
set -eu
cd "$(dirname "$0")/.."

engine=${CONTAINER_ENGINE:-podman}
# The version the app runs.
image=$(sed -n 's/^ *image: *\(ghcr\.io\/convex\/.*\)$/\1/p' compose.yaml)
name=socratic-tutor-codegen-$$

# Killed first, because a plain removal waits ten seconds for it to stop.
trap '"$engine" kill "$name" >/dev/null 2>&1 || true
  "$engine" rm -f -v "$name" >/dev/null 2>&1 || true' EXIT
trap 'exit 1' HUP INT TERM

"$engine" run -d --name "$name" -p 127.0.0.1::3210 -e DISABLE_BEACON=true "$image" >/dev/null
address=http://$("$engine" port "$name" 3210/tcp)

tries=0
until curl -sf -m 2 "$address/version" >/dev/null; do
  tries=$((tries + 1))
  if [ "$tries" -ge 60 ]; then
    "$engine" logs "$name" >&2
    echo "Convex didn't start within 30 seconds." >&2
    exit 1
  fi
  sleep 0.5
done

CONVEX_SELF_HOSTED_ADMIN_KEY=$("$engine" exec "$name" ./generate_admin_key.sh | tail -n 1)
# CI turns off the command's crash reports.
export CI=1 CONVEX_SELF_HOSTED_URL="$address" CONVEX_SELF_HOSTED_ADMIN_KEY

# Convex refuses the functions unless this is set. No key is needed here.
npx convex env set AUTH_JWKS 'data:text/plain,{"keys":[]}' >/dev/null
npx convex codegen
