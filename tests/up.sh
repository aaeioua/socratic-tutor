S=$(mktemp -d); F="$(ls ~/socratic-tutor-materials/textbooks/Thomas*.pdf)"; H=${1:-localhost:3000}
curl -s -c $S/jar -X POST -d '{"password":"trial"}' $H/auth/login >/dev/null; tok=$(curl -s -b $S/jar $H/auth/token)
url(){ curl -s -H "Authorization: Bearer $tok" -H 'Content-Type: application/json' -d '{"path":"sources:uploadUrl","args":{},"format":"json"}' $H/convex/api/mutation | python3 -c 'import json,sys,urllib.parse as u;p=u.urlparse(json.load(sys.stdin)["value"]);print(p.path+"?"+p.query)'; }
mem(){ podman exec tutor-stack_app_1 sh -c 'cat /proc/[0-9]*/status 2>/dev/null | awk "/^Name/{n=\$2}/^VmRSS/{r=\$2}/^VmHWM/{if(\$2>m)m=\$2}END{print int(m/1024)}"'; }
echo "peak memory of the largest app process, MB: $(mem)"
u=$(url); echo "route:  $(curl -s -m 15 -w ' %{http_code} %{time_total}s' -b $S/jar -H 'Content-Type: application/pdf' --data-binary @"$F" "$H/upload?${u#*\?}")"; echo "peak now $(mem)"
u=$(url); echo "proxy:  $(curl -s -m 15 -w ' %{http_code} %{time_total}s' -H 'Content-Type: application/pdf' --data-binary @"$F" "$H/convex$u")"; echo "peak now $(mem)"
rm -r $S
