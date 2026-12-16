---
'@skillsaw/cli': patch
---

The code review of `polish-once` at `high` now lists each behaviour that the change gives to code outside the diff, and checks the consumers of each one. A review then finds a test or a rule that the change breaks in a file that the diff does not change.
