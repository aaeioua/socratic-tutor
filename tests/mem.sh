cx(){ podman exec tutor-stack_app_1 sh -c 'export CONVEX_SELF_HOSTED_URL=http://convex:3210 CONVEX_SELF_HOSTED_ADMIN_KEY=$(cat /keys/admin_key); node_modules/.bin/convex "$@"' sh "$@"; }
rss(){ podman exec tutor-stack_convex_1 sh -c 'grep -l "^Name:.*node" /proc/[0-9]*/status 2>/dev/null | xargs awk "/^VmRSS/{s+=\$2}END{print int(s/1024)}"'; }
A=$(cx data sources --limit 5 --format jsonLines | grep Hungerford | head -1 | python3 -c 'import json,sys;d=json.loads(sys.stdin.read());print(json.dumps({"id":d["_id"],"file":d["file"]}))')
note(){ cx data sources --limit 5 --format jsonLines | grep "$(echo $A | cut -c8-39)" | grep -o 'parsed.*node' ; }
echo "node process before: $(rss) MB"
for i in 1 2 3; do cx run parse:run "$A" >/dev/null 2>&1; echo "one after another, $i: $(rss) MB, $(note)"; done
t=$(date +%s%N); for i in 1 2 3; do cx run parse:run "$A" >/dev/null 2>&1 & done; wait; echo "three at once: $(( ($(date +%s%N)-t)/1000000 )) ms, $(rss) MB, $(note)"
