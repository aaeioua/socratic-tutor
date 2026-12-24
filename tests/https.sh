# PROTOTYPE. The private build on the home network over http, and the same app behind an https proxy.
cd "$(dirname "$0")/../priv"
sed 's/^name: .*/name: deploy-priv/' ../compose.yaml > compose.yaml
printf 'PASSWORD=trial\nLISTEN=0.0.0.0\nPORT=3100\nAPP_VERSION=1p\n' > .env
cat > Caddyfile <<'E'
https://localhost:8443 {
  tls internal
  reverse_proxy app:3000
}
E
timeout 40 podman-compose -f compose.yaml up -d --force-recreate > /dev/null 2>&1
for i in $(seq 1 60); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' localhost:3100/health)" = 200 ] && break
  sleep 0.4
done
podman run -d --name dt-caddy --network deploy-priv_default -p 127.0.0.1:8443:8443 -v ./Caddyfile:/etc/caddy/Caddyfile:ro,Z docker.io/library/caddy:2-alpine > /dev/null 2>&1
for i in $(seq 1 30); do
  [ "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost:8443/)" = 200 ] && break
  sleep 0.4
done
LAN=$(ip -4 -o addr show enp3s0 | awk '{print $4}' | cut -d/ -f1)
timeout 60 node ../tests/page.mjs "http://$LAN:3100" https://localhost:8443
echo "wrong passwords in a row:"
for i in 1 2 3 4 5 6 7; do curl -s -X POST -d '{"password":"no"}' -w ' %{http_code}; ' localhost:3100/auth/login; done; echo
echo "right one while waiting: $(curl -s -X POST -d '{"password":"trial"}' -w ' %{http_code}' localhost:3100/auth/login)"
