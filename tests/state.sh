export CONVEX_SELF_HOSTED_URL=http://convex:3210
export CONVEX_SELF_HOSTED_ADMIN_KEY=$(cat /keys/admin_key)
node_modules/.bin/convex run convert:state | tr -d '\n '
echo
