#!/bin/sh
# Gives up root and every special right, then starts the app as the owner of the
# backups folder, so that the person who installed it can open and delete what
# is in there.
set -e
uid=$(stat -c %u /backups)
gid=$(stat -c %g /backups)

# Under rootless Podman, root in here is the person outside, which is right. If
# it is also root outside, Docker has just created the folder: hand it over.
read -r _ outside _ < /proc/self/uid_map
if [ "$uid" = 0 ] && [ "$outside" = 0 ]; then
  uid=1000 gid=1000
  chown "$uid:$gid" /backups
fi

# What the app tells Convex's start-up lines in compose.yaml. The rest of /keys stays root's.
mkdir -p /keys/from-app
chown -R "$uid:$gid" /state /keys/from-app
# Only a private build has it.
[ ! -d /claude ] || chown -R "$uid:$gid" /claude

# Convex reads scans with it. It stays root's, as which Convex runs and adds other languages.
if ! cmp -s languages/eng.traineddata /languages/eng.traineddata; then
  cp languages/eng.traineddata /languages/eng.new
  mv -f /languages/eng.new /languages/eng.traineddata
fi
exec setpriv --reuid="$uid" --regid="$gid" --clear-groups \
  --inh-caps=-all --bounding-set=-all node server/start.ts
