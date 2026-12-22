---
'@skillsaw/cli': minor
---

An agent now loads less text in each session. The shared procedures of the skills (the interviews, the setup of a repo, the publish step, the mock-ups, the status, the tests, the cross-lab review and the changed behaviour) are in `procedures/`. `skillsaw install` copies them to `.claude/procedures/` and `.agents/procedures/`, and an agent reads one only when a skill names it. `install` also removes the copies that an older version put in the rules folders, and prints each path. A local install keeps a copy that git tracks. The rules `state-machines` and `enum-comparisons` have `paths`, so Claude Code loads them only for a code file.
