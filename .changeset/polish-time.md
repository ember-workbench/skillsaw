---
'@skillsaw/cli': minor
---

A polish round shows how long each step took. `polish time <step>` starts the clock of a step: `simplify`, `quality`, `review`, `areas`, `security`, `gates` or `verify`. `polish time --record <file>` writes the seconds of each step into `times` of the round record. The review and the quality report show one line, for example "Time: 9 min 20 s. Simplify 1 min 5 s · Gates 3 min". The clock is in the git folder, one for each worktree. A record with no times is still correct.
