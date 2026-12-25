#!/bin/sh
# PreToolUse of the skill gate (skills.require in .skillsaw/config.json). It starts the CLI only for
# a new file below a config with a "skills" key, so a repo with no rule does not wait for npx.
input=$(cat)
file=$(printf '%s' "$input" | sed -n 's/.*"file_path" *: *"\([^"]*\)".*/\1/p' | head -n 1 | tr -s '\\' '/')
[ -f "$file" ] && exit 0

found=
dir=$file
while [ "$dir" != "$(dirname "$dir")" ]; do
  dir=$(dirname "$dir")
  grep -qs '"skills"' "$dir/.skillsaw/config.json" && found=1 && break
done
[ -n "$found" ] || exit 0

# A failure of the CLI (an old version, no network) permits the write, and tells the user.
printf '%s' "$input" | npx @skillsaw/cli skills hook 2>/dev/null ||
  printf '{"systemMessage":"skillsaw: the skill gate did not run, so this new file had no check. Update @skillsaw/cli to 0.26.0 or later, and make sure that npx works."}'
exit 0
