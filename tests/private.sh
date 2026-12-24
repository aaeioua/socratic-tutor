# PROTOTYPE. The private build, started and then updated with one command.
cd "$(dirname "$0")/../priv"
printf 'LISTEN=127.0.0.1\nPORT=3100\nAPP_VERSION=1p\n' > .env
sed -i 's/APP_VERSION: "\${APP_VERSION:-1}"/APP_VERSION: "1"/' compose.override.yaml
up() { timeout 90 podman-compose up -d $1 > up.log 2>&1; for i in $(seq 1 50); do [ "$(curl -s -o /dev/null -w '%{http_code}' localhost:3100/health)" = 200 ] && break; sleep 0.4; done; podman inspect deploy-priv_app_1 --format 'container {{slice .Id 0 8}} image {{slice .Image 0 8}}'; }
echo "first build"; up --build
echo "// changed" >> ../app/bridge.mjs
echo "after a change, same command"; up --build
podman-compose exec -T app claude-login status 2>&1 | head -3
podman exec deploy-priv_app_1 ls -ln /claude | head -5
podman stop -t 3 deploy-priv_app_1 deploy-priv_convex_1 > /dev/null 2>&1
