---
'@skillsaw/cli': patch
---

The tests of a Q/A check or a walkthrough step: a Gherkin scenario gets the Background of the feature and of its own rule, not of a different rule. The harness table reads `import base, { AHarness, type BHarness }`. A report or a `run.json` that is not JSON gives a clear error, where the command stopped with a crash.
