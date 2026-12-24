# PROTOTYPE. Version 3 fails to convert, then the Learner goes back to version 2 with an older Convex.
cd "$(dirname "$0")/.."
OLD=$(cat ../stack-trial/old-tag)
state() {
  for i in $(seq 1 60); do
    s=$(curl -s localhost:3000/health)
    case "$s" in "$1"*|failed*) echo "state: $s"; return;; esac
    sleep 0.4
  done
  echo "timeout, last: $s"
}
printf 'PASSWORD=trial\nLISTEN=127.0.0.1\nAPP_VERSION=3\nDATA_FORMAT=2\n' > .env
timeout 40 podman-compose up -d > /dev/null 2>&1
echo "## version 3"; state failed
printf 'PASSWORD=trial\nLISTEN=127.0.0.1\nAPP_VERSION=2\nDATA_FORMAT=1\nCONVEX_TAG=%s\n' "$OLD" > .env
timeout 40 podman-compose up -d > /dev/null 2>&1
echo "## back to version 2, older Convex"; state older
curl -s -d 'p=trial&restore=1' localhost:3000/ > /dev/null
state app
podman exec -i deploy-trial_app_1 sh < tests/state.sh
podman logs deploy-trial_app_1 2>&1 | grep '^\[start'
podman logs deploy-trial_convex_1 2>&1 | grep -E 'aside|ahead'
podman exec deploy-trial_convex_1 ls /convex/data
echo "would start at boot:"; podman ps -a --filter should-start-on-boot=true --format '{{.Names}}'
