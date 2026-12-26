---
'@skillsaw/cli': patch
---

The `polish-loop` skill is faster after round 1. Round 1 reads the full diff. A later round reads only the files that the round before changed and the files of its open findings. It also reads each caller or consumer of a changed behaviour, in the full repo. The quality score and the gates are still for the full branch. After a merge, a rebase or a change of the base, the next round reads the full diff. Before, each round read the full diff again. For a second look at the full diff, run `polish-once` after the loop.
