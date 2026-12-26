---
'@skillsaw/cli': patch
---

`skillsaw e2e verify` reads `--design=PATH`, as it reads `--design PATH`. `skillsaw deploy` takes a target with a name such as `constructor`, and refuses it when the config does not have it.
