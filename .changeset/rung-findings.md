---
'@skillsaw/cli': minor
---

`polish ladder add` copies the findings of the round record into the rung. Each item has `pass`, `severity`, `id`, `file`, `line`, `state` and `finding`. The finding text is cut at 160 characters, so 20 findings add 10 KB or less to `tree.json`. The command prints one more line with the count, for example `findings: 3 (1 fixed, 1 accepted, 1 not-fixed)`. A rung from before this change has no findings list, and `tree build` accepts it.
