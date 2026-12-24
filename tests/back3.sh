# PROTOTYPE. With real rows: version 3 fails to convert, then back to version 2 on an older Convex.
cd "$(dirname "$0")/.."
OLD=$(cat ../stack-trial/old-tag)
state() { for i in $(seq 1 45); do s=$(curl -s localhost:3000/health); case "$s" in "$1"*|failed*) echo "state: $s"; return;; esac; sleep 0.3; done; echo "timeout, last: $s"; }
up() { printf 'PASSWORD=trial\nLISTEN=127.0.0.1\n%b' "$1" > .env; timeout 40 podman-compose up -d > /dev/null 2>&1; }
up 'APP_VERSION=2\nDATA_FORMAT=2\n'; state app
podman exec -i deploy-trial_app_1 sh -c 'export CONVEX_SELF_HOSTED_URL=http://convex:3210 CONVEX_SELF_HOSTED_ADMIN_KEY=$(cat /keys/admin_key); node_modules/.bin/convex import --replace-all -y /backups/before-3.zip 2>&1 | tail -1'
echo "rows: $(podman exec -i deploy-trial_app_1 sh < tests/state.sh)"
up 'APP_VERSION=3\nDATA_FORMAT=2\n'; echo "## version 3 fails to convert"; state failed
up "APP_VERSION=2\nDATA_FORMAT=1\nCONVEX_TAG=$OLD\n"; echo "## back to version 2, older Convex"; state older
curl -s -d 'p=trial&restore=1' localhost:3000/ > /dev/null; state app
echo "rows: $(podman exec -i deploy-trial_app_1 sh < tests/state.sh)"
podman logs deploy-trial_app_1 2>&1 | grep '^\[start'
