---
'@skillsaw/cli': minor
---

The new skill `test-audit` finds tautological tests: tests that stay green when the product is broken. It reads the unit, integration and end-to-end tests of the scope, then breaks the product in a temporary worktree and runs each suspect.

The plugin has a sixth active review guide, `test-proof`. It matches the test files of each language, so `hints` names it to the agent that writes a test, and the area review checks each changed test. To switch it off, write a guide with the same `name` and `paths: []` in the repo.

The metric `CQ-COV` now asks for a test that fails without the change. The `e2e-tests` skill now sees each scenario fail one time.
