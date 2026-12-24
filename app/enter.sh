#!/bin/sh
# Runs as the owner of the backups folder, so the Learner can open and delete what is in it.
read _ outside _ < /proc/self/uid_map
uid=$(stat -c %u /backups) gid=$(stat -c %g /backups)
if [ "$uid" = 0 ] && [ "$outside" = 0 ]; then uid=1000 gid=1000; chown 1000:1000 /backups; fi
mkdir -p /state /claude; chown -R $uid:$gid /state /claude
echo "[enter] running as $uid:$gid, container root is host uid $outside"
export HOME=/state
exec setpriv --reuid=$uid --regid=$gid --clear-groups --inh-caps=-all --bounding-set=-all node start.mjs
