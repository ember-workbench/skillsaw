---
'@skillsaw/cli': patch
---

The error of `skillsaw walkthrough capture` hides each secret in full, also when one secret starts with a different one. The capture with `--start` also stops an app that ignores the first signal. Before, it did not end.
