#!/bin/sh
# Runs Claude's own command as the user the app runs as, so the app can read the sign-in afterwards.
uid=$(stat -c %u /state) gid=$(stat -c %g /state)
export HOME=/state
exec setpriv --reuid=$uid --regid=$gid --clear-groups --inh-caps=-all --bounding-set=-all claude auth "${1:-login}"
