---
'@skillsaw/cli': minor
---

The new command `live verify` runs the scenarios of a command line program against the real program. It builds the program first, then runs each scenario in an empty folder with an empty home folder. It checks the exit code, the output and the files that changed, so a program that only says that it did the work does not pass. The steps are in the CLI, and a repo cannot add one. `live --help` prints them.

Put `"live": { "build": "…", "programs": { "<name>": "node {root}/…" } }` in `.skillsaw/config.json`, and the scenarios in `live/`. The check only warns at first. `"live": { "block": true }` makes it give the exit code 1. The `e2e-tests` skill has the procedure.
