---
'@skillsaw/cli': minor
---

Each Critical or Important finding of a code review, a security review or an area review now has a proof in the round record. The new field `proof` has the command that shows the failure and the part of its output that shows it, or `unproven` with the reason. The pull request review and the quality report show it, with no secret value.

`polish review` refuses a round record with a serious finding and no `proof`. To post a record of an earlier version again, add the field to it. The new procedure `finding-proof` gives the steps.
