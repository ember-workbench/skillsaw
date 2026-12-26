---
'@skillsaw/cli': patch
---

`skillsaw polish stack init` reads the base branches of the pull requests when `gh stack view` gives no open branch. `skillsaw polish stack restore` looks for all saved heads before it moves the first branch.
