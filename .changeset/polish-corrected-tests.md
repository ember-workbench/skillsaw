---
'@skillsaw/cli': minor
---

A polish round now proves the correction of a test that proves nothing. `polish-once` and `polish-stack` break the product in a temporary worktree before they change the test, and again after. A test that fails for the break stays as it is. With no proof, the round does not change the test, and the record says "Not proven".
