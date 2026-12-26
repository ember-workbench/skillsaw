---
'@skillsaw/cli': patch
---

The `implement` skill also finds the test and gate commands in `AGENTS.md`. Before, it looked only in `CLAUDE.md`, so in a repo with only `AGENTS.md` it used `polish.gates` or the CI workflow.
