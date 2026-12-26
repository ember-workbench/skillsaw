---
'@skillsaw/cli': patch
---

`quality measure`, `quality report` and `quality gate` are faster on a change with many files. They start lizard with one process for each core, to a maximum of 8, when there are 8 files or more. The results are the same, and in the same order. If the processes cannot start, for example in a sandbox, lizard runs again in one process.
