---
'@skillsaw/cli': minor
---

The new key `quality.product` of `.skillsaw/config.json` lists the folders of product code whose path has the name of a test folder, for example `["src/tests"]`. Before, the health score, the gate, the hints and `quality mutate` left out the code of such a folder. With no key, nothing changes.
