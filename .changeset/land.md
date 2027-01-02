---
'@skillsaw/cli': minor
---

The new skill `land` merges a pull request or a stack of pull requests, one at a time from the bottom up. A verifier that did not write the code runs each change as a user does. A pull request merges only with its pass verdict and with green checks on the same head. After each merge, the next branch moves to the trunk.

The new command `land` gives the next action. `land start` opens the landing, `land status` prints the state of each pull request and the command to run, and `land verdict` keeps the verdict of a verifier. The command never merges and never pushes. The key `land.method` selects squash, merge or rebase.

`next` gives `land` as the skill of the Rollout step while the stack has an open pull request and the release one-pager is there.
