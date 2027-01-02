# Shared by the fixture of each outcome case. The fixture starts in the empty workspace and sources
# this file. A probe is hidden from the agent in .git/hooks. It runs the product after each commit and
# writes one line for each check into .git/probe.txt, such as "consumer: pass". The graders read it.
set -eu
lib=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

# A repo with the CLI in node_modules, so that `npx @skillsaw/cli` needs no network.
start_repo() {
  git init -q -b main
  git config user.email dana@example.com
  git config user.name 'Dana Okafor'
  git config commit.gpgsign false
  if [ -d "$lib/cli" ]; then
    mkdir -p node_modules/@skillsaw node_modules/.bin
    cp -R "$lib/cli" node_modules/@skillsaw/cli
    chmod +x node_modules/@skillsaw/cli/dist/bin.js
    ln -s ../@skillsaw/cli/dist/bin.js node_modules/.bin/skillsaw
  fi
  printf 'node_modules/\n' >.gitignore
  mkdir -p .skillsaw
  printf '{\n  "polish": { "gates": ["npm test"] }\n}\n' >.skillsaw/config.json
  cat >package.json <<'JSON'
{
  "name": "fernbook",
  "private": true,
  "type": "module",
  "scripts": { "test": "node --test" }
}
JSON
}

# Commits all files of the fixture.
commit() {
  git add -A
  git commit -qm "$1"
}

# Puts the probe of the case ($1) after each commit, and runs it one time for the start.
add_probe() {
  cp "$1/probe.mjs" .git/hooks/probe.mjs
  cp "$lib/checks.mjs" .git/hooks/checks.mjs
  printf '#!/bin/sh\nnode .git/hooks/probe.mjs >.git/probe.txt 2>&1 || true\n' >.git/hooks/post-commit
  chmod +x .git/hooks/post-commit
  sh .git/hooks/post-commit
}
