---
'@skillsaw/cli': minor
---

The new command `quality scan` runs the security scanners that a repo needs, and prints their findings with the highest severity first. The first check is `CQ-FLOW`: zizmor reads the GitHub workflows and the actions of the repo. Install it with `pipx install zizmor`.

The findings are advice, so the exit code is 0. A scanner that is absent, that fails or that gives no complete report is an error. `quality doctor` lists the scanner of each check, and `--json` has the new field `checks`.
