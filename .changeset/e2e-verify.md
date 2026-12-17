---
'@skillsaw/cli': minor
---

`skillsaw e2e verify` proves a feature end to end. It reads a Playwright JSON report and the Switchyard design page of each machine. It fails for a failed test, or a screen that differs from its design by more than 1% of a region. It also fails for a test that loosens the threshold, and for a state, a transition or a guard branch that no test ran. With no design, it checks the tests only. `tests.visual.designs` and `tests.visual.threshold` of the config give the design pages and the threshold. The `implement` skill runs it before the gate, and the `pr` skill does not open a pull request while it fails.
