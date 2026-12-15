---
'@skillsaw/cli': minor
---

A repo has one doc target and one task target. `docs set --target claude|lumberyard|notion|linear`
sets where the team reads the pages, and `tracker set --kind` accepts `kiln`. The new `publish`
skill sends a page to Notion or Linear with its section emoji, grids and folds.

The idea page and the bug report show the steps of their process as a row at the top. The CLI
finds each step from the pages, the tickets and the pull requests. `skillsaw next [<page>]`
prints the steps and the next step, and the new `next` skill starts the skill of that step.
