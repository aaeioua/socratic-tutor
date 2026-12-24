# PROTOTYPE. The same compose.yaml under real Docker, itself inside a throwaway Podman container.
cd "$(dirname "$0")/.."
D="podman exec -i dt-dind"
podman run -d --privileged --name dt-dind -e DOCKER_TLS_CERTDIR= docker.io/library/docker:dind > /dev/null 2>&1
for i in $(seq 1 40); do $D docker info > /dev/null 2>&1 && break; sleep 0.5; done
$D docker version --format 'Docker {{.Server.Version}}'; $D docker compose version
podman save -q -m ghcr.io/convex/convex-backend:26984c6a3edad03fda0d181642f0eb25b1107ed2 localhost/deploy-trial-app:2 | $D docker load | tail -2
$D docker tag localhost/deploy-trial-app:2 deploy-trial-app:2
$D sh -c 'mkdir -p /srv/tutor/backups && chown -R 1000:1000 /srv/tutor'
$D sh -c 'cat > /srv/tutor/compose.yaml' < compose.yaml
$D sh -c 'printf "APP_VERSION=2\nPASSWORD=trial\n" > /srv/tutor/.env; cd /srv/tutor && docker compose up -d 2>&1 | tail -4'
for i in $(seq 1 60); do s=$($D wget -qO- http://127.0.0.1:3000/health 2>/dev/null); [ -n "$s" ] && break; sleep 0.5; done
echo "health: $s"; $D sh -c 'cd /srv/tutor && docker compose logs app | grep -E "enter|start" | cut -c1-120'
$D sh -c 'cd /srv/tutor && docker compose exec -T app sh -c "export CONVEX_SELF_HOSTED_URL=http://convex:3210 CONVEX_SELF_HOSTED_ADMIN_KEY=\$(cat /keys/admin_key); node_modules/.bin/convex export --path /backups/t.zip 2>&1 | tail -1; ls /.dockerenv"; ls -ln backups'
