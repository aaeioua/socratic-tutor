# PROTOTYPE. Missing data is noticed, a real failed conversion, then going back with an older Convex.
cd "$(dirname "$0")/.."
OLD=$(cat ../stack-trial/old-tag)
state() {
  for i in $(seq 1 45); do
    s=$(curl -s localhost:3000/health)
    case "$s" in "$1"*|failed*) echo "state: $s"; return;; esac
    sleep 0.3
  done
  echo "timeout, last: $s"
}
up() { printf 'PASSWORD=trial\nLISTEN=127.0.0.1\n%b' "$1" > .env; timeout 40 podman-compose up -d > /dev/null 2>&1; }
title() { curl -s -d p=trial localhost:3000/ | grep -o '<h1>[^<]*</h1><p>[^<]*' ; curl -s -d p=trial localhost:3000/ | grep -o '<pre.*' | cut -c1-200; }
up 'APP_VERSION=2\nDATA_FORMAT=2\n'; echo "## empty store, version 2"; state older; title
curl -s -d 'p=trial&restore=1' localhost:3000/ > /dev/null; state app; podman exec -i deploy-trial_app_1 sh < tests/state.sh
up 'APP_VERSION=3\nDATA_FORMAT=2\n'; echo "## version 3 fails to convert"; state failed; title
up "APP_VERSION=2\nDATA_FORMAT=1\nCONVEX_TAG=$OLD\n"; echo "## back to version 2, older Convex"; state older; title
curl -s -d 'p=trial&restore=1' localhost:3000/ > /dev/null; state app; podman exec -i deploy-trial_app_1 sh < tests/state.sh
podman logs deploy-trial_app_1 2>&1 | grep '^\[start'; ls -ln backups
