#!/bin/sh
# Signs in to Claude: podman compose exec app claude-login
# Runs Claude Code's own command as the user the app runs as, so that Claude Code
# can read the sign-in later. `claude-login status` says who is signed in.
set -e
uid=$(stat -c %u /claude)
gid=$(stat -c %g /claude)
# The same folder as in server/claude.ts.
export HOME=/claude CLAUDE_CONFIG_DIR=/claude CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
exec setpriv --reuid="$uid" --regid="$gid" --clear-groups --inh-caps=-all --bounding-set=-all \
  /app/node_modules/@anthropic-ai/claude-agent-sdk-linux-*/claude auth "${1:-login}"
