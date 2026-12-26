---
'@skillsaw/cli': minor
---

`polish-stack` reviews only the pull requests that a round changed. Before, a fix in the lowest pull request gave each pull request above it a new head, so each one got a full review again. Now `polish stack status` compares the own diff of each branch before and after the restack. A branch with the same diff reviews again only when a file of its diff, or a contract entry that it uses, changed below it. `polish stack save` prints which loops review in the round.
