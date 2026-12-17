---
'@skillsaw/cli': minor
---

`skillsaw e2e verify` fails when the branch changes a screen and no test compared a screen with a design. Before, a run with no design passed as backend work. `tests.visual.ui` of the config gives the globs of the screen files, and the default is the common UI file types. `--base` gives the branch below in a stack. `--no-design "<reason>"` accepts a change that needs no design, and the output shows the reason. The `pr` skill also runs the check when only `tests.report` is set.
