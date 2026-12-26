#!/bin/sh
# Starts the skillsaw CLI for a hook, with the arguments and the input that it gets. The agent waits
# for a hook, and npx needs more than half a second to find a package that it already has. So this
# script starts the CLI directly when it can:
#
# 1. The copy of the repo: node_modules/.bin/skillsaw, in this folder or in a folder above it.
# 2. The copy of npx. CLAUDE_PLUGIN_DATA keeps its path for one day, then npx looks again.
# 3. Else `npx @skillsaw/cli`.
dir=$PWD
while :; do
  [ -x "$dir/node_modules/.bin/skillsaw" ] && exec "$dir/node_modules/.bin/skillsaw" "$@"
  parent=$(dirname "$dir")
  [ "$parent" = "$dir" ] && break
  dir=$parent
done

if [ -n "$CLAUDE_PLUGIN_DATA" ]; then
  saved=$CLAUDE_PLUGIN_DATA/cli-path
  bin=
  [ -n "$(find "$saved" -mtime -1 2>/dev/null)" ] && bin=$(cat "$saved")
  if [ ! -x "$bin" ]; then
    # The input is for the CLI, so npx must not read it.
    bin=$(npx --yes --package=@skillsaw/cli -c 'command -v skillsaw' </dev/null 2>/dev/null)
    [ -x "$bin" ] && mkdir -p "$CLAUDE_PLUGIN_DATA" && printf '%s\n' "$bin" >"$saved"
  fi
  [ -x "$bin" ] && exec "$bin" "$@"
fi

exec npx @skillsaw/cli "$@"
